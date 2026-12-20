"""Migrate exported Cloudflare D1 JSON snapshot into MongoDB Atlas (with backup & rollback)."""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.mongo_client import close_mongo_client, get_mongo_db
from app.mongo_repository import MongoV8Repository, sanitize_cloud_settings
from app.mongo_schema import COLLECTIONS


def migrate_d1_export_dict(
    db: Any,
    export_data: dict[str, list[dict[str, Any]]],
    *,
    dry_run: bool = False,
) -> dict[str, int]:
    """Idempotently transform and upsert rows from a Cloudflare D1 JSON dump into MongoDB."""
    counts: dict[str, int] = {col: 0 for col in COLLECTIONS}

    for u in export_data.get("users", []):
        counts["users"] += 1
        if not dry_run:
            db["users"].update_one(
                {"id": str(u["id"])},
                {
                    "$set": {
                        "id": str(u["id"]),
                        "opaque_account_identifier": str(u["opaque_account_identifier"]),
                        "created_at": int(u["created_at"]),
                        "last_active_at": int(u["last_active_at"]),
                        "account_status": str(u.get("account_status", "active")),
                    }
                },
                upsert=True,
            )

    for s in export_data.get("student_settings", []):
        counts["student_settings"] += 1
        if not dry_run:
            raw_notif = s.get("notification_preferences", "{}")
            notif = json.loads(raw_notif) if isinstance(raw_notif, str) else dict(raw_notif or {})
            cleaned = sanitize_cloud_settings(
                {
                    "nickname": s.get("nickname", ""),
                    "theme": s.get("theme", "system"),
                    "attendanceTarget": s.get("attendance_target", 75),
                    "academicSessionMode": s.get("academic_session_mode", "auto"),
                    "selectedAcademicYear": s.get("selected_academic_year", ""),
                    "selectedSemester": s.get("selected_semester", ""),
                    "programmePreference": s.get("programme_preference", ""),
                    "showCgpa": bool(int(s.get("show_cgpa", 0))),
                    "notificationPreferences": notif,
                    "settingsVersion": s.get("settings_version", 1),
                    "updatedAt": s.get("updated_at", 0),
                }
            )
            db["student_settings"].update_one(
                {"user_id": str(s["user_id"])},
                {
                    "$set": {
                        "user_id": str(s["user_id"]),
                        "nickname": cleaned["nickname"],
                        "theme": cleaned["theme"],
                        "attendance_target": cleaned["attendanceTarget"],
                        "academic_session_mode": cleaned["academicSessionMode"],
                        "selected_academic_year": cleaned["selectedAcademicYear"],
                        "selected_semester": cleaned["selectedSemester"],
                        "programme_preference": cleaned["programmePreference"],
                        "show_cgpa": cleaned["showCgpa"],
                        "notification_preferences": cleaned["notificationPreferences"],
                        "settings_version": cleaned["settingsVersion"],
                        "updated_at": cleaned["updatedAt"],
                    }
                },
                upsert=True,
            )

    for f in export_data.get("feature_flags", []):
        counts["feature_flags"] += 1
        if not dry_run:
            raw_cfg = f.get("configuration", "{}")
            cfg = json.loads(raw_cfg) if isinstance(raw_cfg, str) else dict(raw_cfg or {})
            db["feature_flags"].update_one(
                {"feature_key": str(f["feature_key"])},
                {
                    "$set": {
                        "feature_key": str(f["feature_key"]),
                        "enabled": bool(int(f.get("enabled", 0))),
                        "configuration": cfg,
                        "updated_at": int(f.get("updated_at", 0)),
                    }
                },
                upsert=True,
            )

    for a in export_data.get("advertisements", []):
        counts["advertisements"] += 1
        if not dry_run:
            db["advertisements"].update_one(
                {"id": str(a["id"])},
                {
                    "$set": {
                        "id": str(a["id"]),
                        "title": str(a["title"]),
                        "description": str(a["description"]),
                        "image_url": str(a.get("image_url", "")),
                        "destination_url": str(a["destination_url"]),
                        "placement": str(a["placement"]),
                        "platform": str(a["platform"]),
                        "priority": int(a.get("priority", 0)),
                        "start_at": int(a["start_at"]),
                        "end_at": int(a["end_at"]),
                        "status": str(a["status"]),
                        "created_at": int(a["created_at"]),
                        "updated_at": int(a["updated_at"]),
                    }
                },
                upsert=True,
            )

    for n in export_data.get("notifications", []):
        counts["notifications"] += 1
        if not dry_run:
            db["notifications"].update_one(
                {"id": str(n["id"])},
                {
                    "$set": {
                        "id": str(n["id"]),
                        "title": str(n["title"]),
                        "message": str(n["message"]),
                        "category": str(n["category"]),
                        "priority": str(n["priority"]),
                        "target_platform": str(n["target_platform"]),
                        "scheduled_at": int(n["scheduled_at"]),
                        "expires_at": int(n["expires_at"]),
                        "status": str(n["status"]),
                        "created_at": int(n["created_at"]),
                    }
                },
                upsert=True,
            )

    for nr in export_data.get("notification_reads", []):
        counts["notification_reads"] += 1
        if not dry_run:
            db["notification_reads"].update_one(
                {"user_id": str(nr["user_id"]), "notification_id": str(nr["notification_id"])},
                {
                    "$set": {
                        "user_id": str(nr["user_id"]),
                        "notification_id": str(nr["notification_id"]),
                        "read_at": int(nr["read_at"]),
                    }
                },
                upsert=True,
            )

    for d in export_data.get("devices", []):
        counts["devices"] += 1
        if not dry_run:
            db["devices"].update_one(
                {"id": str(d["id"])},
                {
                    "$set": {
                        "id": str(d["id"]),
                        "user_id": str(d["user_id"]),
                        "platform": str(d["platform"]),
                        "app_version": str(d.get("app_version", "")),
                        "push_token": str(d.get("push_token", "")),
                        "push_consent": bool(int(d.get("push_consent", 0))),
                        "last_active_at": int(d["last_active_at"]),
                    }
                },
                upsert=True,
            )

    for da in export_data.get("daily_analytics", []):
        counts["daily_analytics"] += 1
        if not dry_run:
            db["daily_analytics"].update_one(
                {"date": str(da["date"]), "platform": str(da["platform"])},
                {
                    "$set": {
                        "date": str(da["date"]),
                        "platform": str(da["platform"]),
                        "active_user_estimate": int(da.get("active_user_estimate", 0)),
                        "advertisement_impressions": int(da.get("advertisement_impressions", 0)),
                        "advertisement_clicks": int(da.get("advertisement_clicks", 0)),
                    }
                },
                upsert=True,
            )

    for log in export_data.get("admin_audit_logs", []):
        counts["admin_audit_logs"] += 1
        if not dry_run:
            db["admin_audit_logs"].update_one(
                {"id": str(log["id"])},
                {
                    "$set": {
                        "id": str(log["id"]),
                        "admin_id": str(log["admin_id"]),
                        "action": str(log["action"]),
                        "resource_type": str(log["resource_type"]),
                        "resource_id": str(log["resource_id"]),
                        "created_at": int(log["created_at"]),
                    }
                },
                upsert=True,
            )

    return counts


def rollback_collections(db: Any, snapshot_data: dict[str, list[dict[str, Any]]] | None = None) -> dict[str, int]:
    """Restore collections from a pre-migration JSON snapshot, or clear non-flag collections."""
    restored: dict[str, int] = {}
    for col in COLLECTIONS:
        db[col].delete_many({})
        restored[col] = 0
        if snapshot_data and col in snapshot_data and snapshot_data[col]:
            db[col].insert_many(snapshot_data[col])
            restored[col] = len(snapshot_data[col])
    return restored


def main() -> int:
    parser = argparse.ArgumentParser(description="Migrate D1 JSON export to MongoDB Atlas or manage snapshots.")
    parser.add_argument("--source", type=Path, help="Path to D1 JSON export containing table arrays.")
    parser.add_argument("--backup-out", type=Path, help="Optional path to save pre-migration MongoDB snapshot.")
    parser.add_argument("--rollback-from", type=Path, help="Restore MongoDB collections from a JSON snapshot.")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    try:
        db = get_mongo_db(ensure_schema=True)
        repo = MongoV8Repository(db)

        if args.rollback_from:
            snapshot = json.loads(args.rollback_from.read_text(encoding="utf-8"))
            restored = rollback_collections(db, snapshot)
            repo.ensure_schema(apply_validators=True)
            print(json.dumps({"ok": True, "rolledBack": restored}, indent=2))
            return 0

        if not args.source or not args.source.exists():
            print(json.dumps({"ok": False, "error": "Provide --source JSON dump or --rollback-from snapshot."}))
            return 2

        if args.backup_out:
            args.backup_out.write_text(json.dumps(repo.export_all_collections_snapshot(), indent=2), encoding="utf-8")

        raw = json.loads(args.source.read_text(encoding="utf-8"))
        summary = migrate_d1_export_dict(db, raw, dry_run=args.dry_run)
        print(json.dumps({"ok": True, "dryRun": args.dry_run, "migratedCounts": summary}, indent=2))
        return 0
    finally:
        close_mongo_client()


if __name__ == "__main__":
    raise SystemExit(main())
