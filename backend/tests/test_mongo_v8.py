"""Comprehensive PyMongo V8.1 repository, internal API, security & 3000-session benchmark tests."""
from __future__ import annotations

import concurrent.futures
import os
import time

import mongomock
import pytest
from fastapi.testclient import TestClient

from app.admin_auth import compute_totp_code, hash_admin_password, verify_admin_password
from app.main import app
from app.mongo_client import ConflictError, RepositoryValidationError, inject_database_for_test
from app.mongo_repository import MongoV8Repository, derive_opaque_user_id
from app.mongo_schema import COLLECTIONS, INITIAL_FEATURE_FLAGS
from scripts.migrate_d1_to_mongodb import migrate_d1_export_dict, rollback_collections

TEST_SECRET = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
INTERNAL_SECRET = "internal-service-secret-for-tests-32chars"


@pytest.fixture()
def mongo_repo():
    client = mongomock.MongoClient()
    db = client["klattendly_staging_test"]
    inject_database_for_test(db)
    os.environ["ERP_SESSION_SECRET"] = TEST_SECRET
    os.environ["BACKEND_INTERNAL_SECRET"] = INTERNAL_SECRET
    repo = MongoV8Repository(db)
    repo.ensure_schema(apply_validators=False)
    try:
        yield repo, db
    finally:
        inject_database_for_test(None)
        client.close()


def test_collections_indexes_and_default_feature_flags(mongo_repo):
    repo, db = mongo_repo
    assert set(COLLECTIONS).issubset(set(db.list_collection_names()))

    flags_res = repo.get_feature_flags()
    assert flags_res["configured"] is True
    assert flags_res["flags"]["hostel_outpass"] is False
    assert flags_res["flags"]["advertisements"] is False
    assert flags_res["flags"]["internal_marks_beta"] is True
    assert flags_res["flags"]["admin_announcements"] is True
    assert flags_res["flags"]["cloud_settings_sync"] is True
    assert flags_res["flags"]["maintenance_mode"] is False
    assert len(flags_res["flags"]) == len(INITIAL_FEATURE_FLAGS)

    # Verify unique indexes exist cleanly
    assert db["users"].index_information()["uq_users_opaque"]["unique"] is True
    assert db["student_settings"].index_information()["uq_student_settings_user_id"]["unique"] is True
    assert db["notification_reads"].index_information()["uq_notification_reads_user_notif"]["unique"] is True
    assert db["daily_analytics"].index_information()["uq_analytics_date_platform"]["unique"] is True


def test_student_settings_sync_isolation_and_optimistic_conflict(mongo_repo):
    repo, db = mongo_repo
    opaque_a = derive_opaque_user_id("2400030199", TEST_SECRET)
    opaque_b = derive_opaque_user_id("2400030200", TEST_SECRET)
    assert opaque_a != opaque_b
    assert "2400030199" not in opaque_a

    # First save sets version=1
    saved1 = repo.patch_student_settings(
        opaque_a,
        {
            "nickname": "Alex",
            "theme": "dark",
            "attendanceTarget": 85,
            "programmePreference": "B.Tech Year III Regular",
            "selectedAcademicYear": "2026-2027",
            "selectedSemester": "Odd Sem",
            "showCgpa": False,
            "notificationPreferences": {
                "classReminderMinutes": 15,
                "dailyBriefingTime": "07:00",
                "quietHoursEnabled": True,
                "quietHoursStart": "23:00",
                "quietHoursEnd": "06:30",
            },
        },
    )
    assert saved1["settingsVersion"] == 1
    assert saved1["notificationPreferences"]["classReminderMinutes"] == 15
    assert saved1["notificationPreferences"]["quietHoursEnabled"] is True

    # Second save with baseVersion=1 -> version=2
    saved2 = repo.patch_student_settings(
        opaque_a,
        {"nickname": "Alex K.", "attendanceTarget": 90, "baseVersion": 1},
    )
    assert saved2["settingsVersion"] == 2
    assert saved2["nickname"] == "Alex K."

    # Stale device attempting write with baseVersion=1 triggers ConflictError
    with pytest.raises(ConflictError) as exc_info:
        repo.patch_student_settings(opaque_a, {"nickname": "Stale Name", "baseVersion": 1})
    assert exc_info.value.server_settings["settingsVersion"] == 2
    assert exc_info.value.server_settings["nickname"] == "Alex K."

    # Student B is completely isolated from Student A
    b_res = repo.get_student_settings(opaque_b)
    assert b_res["exists"] is False
    assert b_res["settings"]["nickname"] == ""

    # Delete removes settings cleanly without leaking PII in MongoDB
    assert repo.delete_student_settings(opaque_a)["deleted"] is True
    assert repo.get_student_settings(opaque_a)["exists"] is False
    assert "2400030199" not in str(list(db["users"].find()))


def test_ads_notifications_devices_audit_and_retention(mongo_repo):
    repo, db = mongo_repo
    opaque_a = derive_opaque_user_id("2400030199", TEST_SECRET)
    opaque_b = derive_opaque_user_id("2400030200", TEST_SECRET)
    now = int(time.time() * 1000)

    # Admin password + TOTP MFA helper check
    pw_hash = hash_admin_password("StrongAdminSecret!42")
    assert verify_admin_password("StrongAdminSecret!42", pw_hash) is True
    assert verify_admin_password("wrong", pw_hash) is False
    assert len(compute_totp_code("JBSWY3DPEHPK3PXP", now)) == 6

    # Reject insecure/XSS advertisement payloads
    with pytest.raises(RepositoryValidationError):
        repo.create_advertisement(
            {
                "title": "<script>alert(1)</script>",
                "description": "XSS",
                "destinationUrl": "https://example.com",
                "placement": "overview_banner",
            },
            "admin-1",
        )
    with pytest.raises(RepositoryValidationError):
        repo.create_advertisement(
            {
                "title": "Local SSRF",
                "description": "Bad",
                "destinationUrl": "https://127.0.0.1/admin",
                "placement": "overview_banner",
            },
            "admin-1",
        )

    ad = repo.create_advertisement(
        {
            "title": "KL Tech Symposium",
            "description": "Register for workshops.",
            "imageUrl": "/api/ads/media/ad-banner.png",
            "destinationUrl": "https://events.kluniversity.in/symposium",
            "placement": "overview_banner",
            "platform": "all",
            "priority": 75,
            "startAt": now - 60_000,
            "endAt": now + 3_600_000,
            "status": "active",
        },
        "admin-1",
    )
    assert repo.list_public_ads(platform="web")["enabled"] is False

    repo.update_feature_flag(key="advertisements", enabled=True, configuration=None, admin_id="admin-1")
    public_ads = repo.list_public_ads(platform="web", placement="overview_banner")
    assert public_ads["enabled"] is True
    assert len(public_ads["ads"]) == 1
    assert public_ads["ads"][0]["id"] == ad["id"]

    repo.update_advertisement(ad["id"], {"status": "paused"}, "admin-1")
    assert len(repo.list_public_ads(platform="web")["ads"]) == 0

    # Notifications + idempotent reads (prevent duplicate receipts)
    notif = repo.create_admin_notification(
        {
            "title": "System Upgrade",
            "message": "MongoDB Atlas sync active.",
            "category": "service_announcement",
            "priority": "high",
            "targetPlatform": "all",
            "status": "published",
            "scheduledAt": now - 1000,
            "expiresAt": now + 86_400_000,
        },
        "admin-1",
    )
    assert repo.mark_notification_read(opaque_a, notif["id"])["marked"] is True
    assert repo.mark_notification_read(opaque_a, notif["id"])["marked"] is False
    assert db["notification_reads"].count_documents({}) == 1

    b_notifs = repo.list_student_notifications_with_reads(opaque_b, "android")
    assert len(b_notifs["notifications"]) == 1
    assert b_notifs["notifications"][0]["read"] is False

    # Device push token claim transfers cleanly on account switch & cleans up on logout
    repo.register_device(
        opaque_a,
        {"deviceId": "dev_pixel_1", "platform": "android", "pushConsent": True, "pushToken": "fcm-tok-1"},
    )
    repo.register_device(
        opaque_b,
        {"deviceId": "dev_pixel_2", "platform": "android", "pushConsent": True, "pushToken": "fcm-tok-1"},
    )
    assert repo.list_android_push_tokens() == ["fcm-tok-1"]
    assert db["devices"].count_documents({"push_token": "fcm-tok-1"}) == 1
    assert repo.unregister_device(opaque_b, "dev_pixel_2")["removed"] is True

    # Audit logs pagination
    audits = repo.list_admin_audit_logs(page=1, limit=10)
    assert audits["total"] >= 4


def test_internal_router_requires_service_auth_and_handles_offline_recovery(mongo_repo):
    _, _ = mongo_repo
    client = TestClient(app)

    # Public/unauthenticated access to internal V8 DB service rejected
    unauth = client.get("/internal/v8/feature-flags")
    assert unauth.status_code == 401

    wrong = client.get("/internal/v8/feature-flags", headers={"X-Attendly-Service-Token": "wrong-token"})
    assert wrong.status_code == 401

    headers = {"X-Attendly-Service-Token": INTERNAL_SECRET}
    ok = client.get("/internal/v8/feature-flags", headers=headers)
    assert ok.status_code == 200
    assert ok.json()["flags"]["hostel_outpass"] is False

    # Analytics atomic batching
    batch_res = client.post(
        "/internal/v8/analytics/batch",
        headers=headers,
        json={"entries": [{"date": "2026-12-20", "platform": "web", "active": 5, "impressions": 20, "clicks": 3}]},
    )
    assert batch_res.status_code == 200

    # Health check reports MongoDB status cleanly
    health = client.get("/api/health")
    assert health.status_code == 200
    assert health.json()["status"] == "ok"
    assert health.json()["database"]["engine"] == "mongodb"
    assert health.json()["database"]["connected"] is True

    # Reconnection / temporary DB outage fallback preserves ERP availability without crash
    inject_database_for_test(None)
    saved_uri = os.environ.pop("MONGODB_URI", None)
    try:
        fallback_flags = client.get("/internal/v8/feature-flags", headers=headers)
        assert fallback_flags.status_code == 200
        assert fallback_flags.json()["configured"] is False
        assert fallback_flags.json()["flags"]["hostel_outpass"] is False

        opaque = derive_opaque_user_id("2400030199", TEST_SECRET)
        unavailable_pref = client.get(f"/internal/v8/users/{opaque}/preferences", headers=headers)
        assert unavailable_pref.status_code == 503
    finally:
        if saved_uri is not None:
            os.environ["MONGODB_URI"] = saved_uri


def test_d1_export_migration_and_rollback_procedure(mongo_repo):
    repo, db = mongo_repo
    d1_dump = {
        "users": [
            {
                "id": "usr_abc1234567890123",
                "opaque_account_identifier": "a" * 64,
                "created_at": 1700000000000,
                "last_active_at": 1700000001000,
                "account_status": "active",
            }
        ],
        "student_settings": [
            {
                "user_id": "usr_abc1234567890123",
                "nickname": "D1Migrated",
                "theme": "dark",
                "attendance_target": 82,
                "academic_session_mode": "auto",
                "selected_academic_year": "2026-2027",
                "selected_semester": "Odd Sem",
                "programme_preference": "B.Tech",
                "show_cgpa": 0,
                "notification_preferences": '{"classReminderMinutes": 15}',
                "settings_version": 3,
                "updated_at": 1700000002000,
            }
        ],
        "feature_flags": [
            {
                "feature_key": "hostel_outpass",
                "enabled": 0,
                "configuration": '{"reason":"Disabled"}',
                "updated_at": 1700000000000,
            }
        ],
    }

    backup = repo.export_all_collections_snapshot()
    migrated = migrate_d1_export_dict(db, d1_dump, dry_run=False)
    assert migrated["users"] == 1
    assert migrated["student_settings"] == 1

    res = repo.get_student_settings("a" * 64)
    assert res["exists"] is True
    assert res["settings"]["nickname"] == "D1Migrated"
    assert res["settings"]["settingsVersion"] == 3

    # Controlled rollback restores pre-migration snapshot cleanly
    rollback_collections(db, backup)
    assert db["users"].count_documents({"id": "usr_abc1234567890123"}) == 0


def test_3000_simulated_student_sessions_staging_benchmark(mongo_repo):
    repo, _ = mongo_repo
    # Create one public flag read + concurrent 3000 session settings reads/writes + batched analytics
    opaques = [derive_opaque_user_id(f"24000{10000 + i}", TEST_SECRET) for i in range(300)]

    t0 = time.perf_counter()

    def run_op(idx: int) -> None:
        opaque = opaques[idx % len(opaques)]
        if idx % 3 == 0:
            repo.get_feature_flags()
        elif idx % 3 == 1:
            repo.get_student_settings(opaque)
        else:
            repo.patch_student_settings(opaque, {"attendanceTarget": 75 + (idx % 10), "force": True})

    with concurrent.futures.ThreadPoolExecutor(max_workers=16) as pool:
        futures = [pool.submit(run_op, i) for i in range(3000)]
        for fut in concurrent.futures.as_completed(futures):
            fut.result()

    repo.flush_analytics_batch([{"date": "2026-12-20", "platform": "web", "active": 3000, "impressions": 600, "clicks": 45}])
    elapsed = time.perf_counter() - t0
    rps = 3000 / max(elapsed, 0.001)
    print(f"\n[v8.1-mongo-bench] ops=3000 elapsed_s={elapsed:.3f} rps={rps:.1f}")
    assert rps > 100
