"""MongoDB V8.1 collections, JSON schema validators, indexes, and seed defaults."""
from __future__ import annotations

import time
from typing import Any

from pymongo import ASCENDING, DESCENDING, IndexModel
from pymongo.errors import OperationFailure

COLLECTIONS: tuple[str, ...] = (
    "users",
    "student_settings",
    "advertisements",
    "notifications",
    "notification_reads",
    "devices",
    "feature_flags",
    "daily_analytics",
    "admin_audit_logs",
)

INITIAL_FEATURE_FLAGS: tuple[tuple[str, bool, dict[str, Any]], ...] = (
    ("hostel_outpass", False, {"reason": "Temporarily disabled"}),
    ("attendance_register", True, {}),
    ("internal_marks_beta", True, {"badge": "BETA"}),
    ("course_handouts", True, {}),
    ("advertisements", False, {"maxPerPlacement": 1}),
    ("admin_announcements", True, {}),
    ("cloud_settings_sync", True, {"debounceMs": 700}),
    (
        "maintenance_mode",
        False,
        {"message": "Scheduled maintenance is in progress. Academic ERP features remain available."},
    ),
)

# Forbidden field names that must NEVER exist in any V8 MongoDB collection.
FORBIDDEN_PRIVACY_FIELDS: tuple[str, ...] = (
    "erp_password",
    "password",
    "password_hash",
    "erp_cookie",
    "captcha",
    "captcha_text",
    "marks_obtained",
    "cgpa",
    "attendance",
    "due_payment",
    "receipt_no",
    "university_id",
)

COLLECTION_SCHEMAS: dict[str, dict[str, Any]] = {
    "users": {
        "$jsonSchema": {
            "bsonType": "object",
            "required": ["id", "opaque_account_identifier", "created_at", "last_active_at", "account_status"],
            "additionalProperties": True,
            "properties": {
                "id": {"bsonType": "string", "minLength": 4},
                "opaque_account_identifier": {"bsonType": "string", "minLength": 32},
                "created_at": {"bsonType": ["int", "long", "double"]},
                "last_active_at": {"bsonType": ["int", "long", "double"]},
                "account_status": {"enum": ["active", "suspended", "deleted"]},
            },
        }
    },
    "student_settings": {
        "$jsonSchema": {
            "bsonType": "object",
            "required": ["user_id", "settings_version", "updated_at"],
            "additionalProperties": True,
            "properties": {
                "user_id": {"bsonType": "string", "minLength": 4},
                "nickname": {"bsonType": "string", "maxLength": 40},
                "theme": {"enum": ["system", "light", "dark"]},
                "attendance_target": {"bsonType": ["int", "long"], "minimum": 50, "maximum": 99},
                "academic_session_mode": {"enum": ["auto", "manual"]},
                "selected_academic_year": {"bsonType": "string", "maxLength": 20},
                "selected_semester": {"bsonType": "string", "maxLength": 24},
                "programme_preference": {"bsonType": "string", "maxLength": 64},
                "show_cgpa": {"bsonType": "bool"},
                "notification_preferences": {"bsonType": "object"},
                "settings_version": {"bsonType": ["int", "long"], "minimum": 1},
                "updated_at": {"bsonType": ["int", "long", "double"]},
            },
        }
    },
    "advertisements": {
        "$jsonSchema": {
            "bsonType": "object",
            "required": [
                "id",
                "title",
                "description",
                "destination_url",
                "placement",
                "platform",
                "priority",
                "start_at",
                "end_at",
                "status",
                "created_at",
                "updated_at",
            ],
            "additionalProperties": True,
            "properties": {
                "id": {"bsonType": "string"},
                "title": {"bsonType": "string", "minLength": 1, "maxLength": 80},
                "description": {"bsonType": "string", "minLength": 1, "maxLength": 220},
                "image_url": {"bsonType": "string", "maxLength": 512},
                "destination_url": {"bsonType": "string", "minLength": 8, "maxLength": 512},
                "placement": {
                    "enum": [
                        "overview_banner",
                        "attendance_card",
                        "web_sidebar",
                        "mobile_dashboard",
                        "sponsored_announcement",
                    ]
                },
                "platform": {"enum": ["web", "android", "all"]},
                "priority": {"bsonType": ["int", "long"], "minimum": 0, "maximum": 100},
                "start_at": {"bsonType": ["int", "long", "double"]},
                "end_at": {"bsonType": ["int", "long", "double"]},
                "status": {"enum": ["draft", "active", "paused", "archived"]},
            },
        }
    },
    "notifications": {
        "$jsonSchema": {
            "bsonType": "object",
            "required": [
                "id",
                "title",
                "message",
                "category",
                "priority",
                "target_platform",
                "scheduled_at",
                "expires_at",
                "status",
                "created_at",
            ],
            "additionalProperties": True,
            "properties": {
                "id": {"bsonType": "string"},
                "title": {"bsonType": "string", "minLength": 1, "maxLength": 100},
                "message": {"bsonType": "string", "minLength": 1, "maxLength": 500},
                "category": {
                    "enum": [
                        "app_update",
                        "maintenance",
                        "service_announcement",
                        "feature_announcement",
                        "general_information",
                    ]
                },
                "priority": {"enum": ["low", "normal", "high", "urgent"]},
                "target_platform": {"enum": ["web", "android", "all"]},
                "status": {"enum": ["draft", "scheduled", "published", "cancelled"]},
            },
        }
    },
    "notification_reads": {
        "$jsonSchema": {
            "bsonType": "object",
            "required": ["user_id", "notification_id", "read_at"],
            "additionalProperties": True,
            "properties": {
                "user_id": {"bsonType": "string"},
                "notification_id": {"bsonType": "string"},
                "read_at": {"bsonType": ["int", "long", "double"]},
            },
        }
    },
    "devices": {
        "$jsonSchema": {
            "bsonType": "object",
            "required": ["id", "user_id", "platform", "push_consent", "last_active_at"],
            "additionalProperties": True,
            "properties": {
                "id": {"bsonType": "string"},
                "user_id": {"bsonType": "string"},
                "platform": {"enum": ["android", "web"]},
                "app_version": {"bsonType": "string", "maxLength": 40},
                "push_token": {"bsonType": "string", "maxLength": 512},
                "push_consent": {"bsonType": "bool"},
                "last_active_at": {"bsonType": ["int", "long", "double"]},
            },
        }
    },
    "feature_flags": {
        "$jsonSchema": {
            "bsonType": "object",
            "required": ["feature_key", "enabled", "configuration", "updated_at"],
            "additionalProperties": True,
            "properties": {
                "feature_key": {"bsonType": "string"},
                "enabled": {"bsonType": "bool"},
                "configuration": {"bsonType": "object"},
                "updated_at": {"bsonType": ["int", "long", "double"]},
            },
        }
    },
    "daily_analytics": {
        "$jsonSchema": {
            "bsonType": "object",
            "required": [
                "date",
                "platform",
                "active_user_estimate",
                "advertisement_impressions",
                "advertisement_clicks",
            ],
            "additionalProperties": True,
            "properties": {
                "date": {"bsonType": "string"},
                "platform": {"enum": ["web", "android"]},
                "active_user_estimate": {"bsonType": ["int", "long"], "minimum": 0},
                "advertisement_impressions": {"bsonType": ["int", "long"], "minimum": 0},
                "advertisement_clicks": {"bsonType": ["int", "long"], "minimum": 0},
            },
        }
    },
    "admin_audit_logs": {
        "$jsonSchema": {
            "bsonType": "object",
            "required": ["id", "admin_id", "action", "resource_type", "resource_id", "created_at"],
            "additionalProperties": True,
            "properties": {
                "id": {"bsonType": "string"},
                "admin_id": {"bsonType": "string"},
                "action": {"bsonType": "string"},
                "resource_type": {"bsonType": "string"},
                "resource_id": {"bsonType": "string"},
                "created_at": {"bsonType": ["int", "long", "double"]},
            },
        }
    },
}


def build_index_definitions(
    *,
    audit_retention_days: int = 180,
    read_retention_days: int = 90,
) -> dict[str, list[IndexModel]]:
    return {
        "users": [
            IndexModel([("opaque_account_identifier", ASCENDING)], unique=True, name="uq_users_opaque"),
            IndexModel([("id", ASCENDING)], unique=True, name="uq_users_id"),
            IndexModel([("account_status", ASCENDING), ("last_active_at", DESCENDING)], name="idx_users_status_active"),
        ],
        "student_settings": [
            IndexModel([("user_id", ASCENDING)], unique=True, name="uq_student_settings_user_id"),
        ],
        "advertisements": [
            IndexModel([("id", ASCENDING)], unique=True, name="uq_advertisements_id"),
            IndexModel(
                [
                    ("status", ASCENDING),
                    ("placement", ASCENDING),
                    ("platform", ASCENDING),
                    ("priority", DESCENDING),
                    ("start_at", ASCENDING),
                    ("end_at", ASCENDING),
                ],
                name="idx_ads_active_window",
            ),
            IndexModel([("updated_at", DESCENDING)], name="idx_ads_updated"),
        ],
        "notifications": [
            IndexModel([("id", ASCENDING)], unique=True, name="uq_notifications_id"),
            IndexModel(
                [
                    ("status", ASCENDING),
                    ("target_platform", ASCENDING),
                    ("scheduled_at", ASCENDING),
                    ("expires_at", ASCENDING),
                ],
                name="idx_notifications_active",
            ),
            IndexModel([("scheduled_at", DESCENDING)], name="idx_notifications_scheduled"),
        ],
        "notification_reads": [
            IndexModel(
                [("user_id", ASCENDING), ("notification_id", ASCENDING)],
                unique=True,
                name="uq_notification_reads_user_notif",
            ),
            IndexModel([("user_id", ASCENDING), ("read_at", DESCENDING)], name="idx_notification_reads_user"),
            IndexModel(
                [("expire_after_dt", ASCENDING)],
                expireAfterSeconds=max(86400, read_retention_days * 86400),
                name="ttl_notification_reads",
            ),
        ],
        "devices": [
            IndexModel([("id", ASCENDING)], unique=True, name="uq_devices_id"),
            IndexModel([("user_id", ASCENDING), ("last_active_at", DESCENDING)], name="idx_devices_user"),
            IndexModel([("platform", ASCENDING), ("push_token", ASCENDING)], name="idx_devices_push_token"),
        ],
        "feature_flags": [
            IndexModel([("feature_key", ASCENDING)], unique=True, name="uq_feature_flags_key"),
        ],
        "daily_analytics": [
            IndexModel([("date", ASCENDING), ("platform", ASCENDING)], unique=True, name="uq_analytics_date_platform"),
            IndexModel([("date", DESCENDING)], name="idx_analytics_date"),
        ],
        "admin_audit_logs": [
            IndexModel([("id", ASCENDING)], unique=True, name="uq_audit_logs_id"),
            IndexModel([("created_at", DESCENDING), ("admin_id", ASCENDING)], name="idx_audit_created_admin"),
            IndexModel(
                [("expire_after_dt", ASCENDING)],
                expireAfterSeconds=max(86400, audit_retention_days * 86400),
                name="ttl_admin_audit_logs",
            ),
        ],
    }


def ensure_collections_and_indexes(
    db: Any,
    *,
    apply_validators: bool = True,
    audit_retention_days: int = 180,
    read_retention_days: int = 90,
) -> dict[str, Any]:
    """Create collections, apply validators (on live MongoDB), create indexes, and seed default flags."""
    existing = set(db.list_collection_names())
    created_collections: list[str] = []

    for name in COLLECTIONS:
        if name not in existing:
            if apply_validators and name in COLLECTION_SCHEMAS:
                try:
                    db.create_collection(
                        name,
                        validator=COLLECTION_SCHEMAS[name],
                        validationLevel="moderate",
                        validationAction="error",
                    )
                except OperationFailure:
                    db.create_collection(name)
            else:
                db.create_collection(name)
            created_collections.append(name)
        elif apply_validators and name in COLLECTION_SCHEMAS:
            try:
                db.command(
                    {
                        "collMod": name,
                        "validator": COLLECTION_SCHEMAS[name],
                        "validationLevel": "moderate",
                        "validationAction": "error",
                    }
                )
            except Exception:
                # Some serverless/mock engines may restrict collMod; app validation still enforces schemas.
                pass

    index_map = build_index_definitions(
        audit_retention_days=audit_retention_days,
        read_retention_days=read_retention_days,
    )
    index_counts: dict[str, int] = {}
    for col_name, models in index_map.items():
        created = db[col_name].create_indexes(models)
        index_counts[col_name] = len(created)

    now_ms = int(time.time() * 1000)
    flags_col = db["feature_flags"]
    for key, enabled, config in INITIAL_FEATURE_FLAGS:
        flags_col.update_one(
            {"feature_key": key},
            {
                "$setOnInsert": {
                    "feature_key": key,
                    "enabled": enabled,
                    "configuration": config,
                    "updated_at": now_ms,
                }
            },
            upsert=True,
        )

    return {
        "collections": list(COLLECTIONS),
        "created": created_collections,
        "indexes": index_counts,
        "seededFlags": [k for k, _, _ in INITIAL_FEATURE_FLAGS],
    }
