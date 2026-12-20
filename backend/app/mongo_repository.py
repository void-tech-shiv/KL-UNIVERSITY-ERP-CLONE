"""MongoDB Atlas repository layer replacing Cloudflare D1 for KLAttendly V8.1."""
from __future__ import annotations

import datetime as dt
import hashlib
import hmac
import ipaddress
import os
import re
import time
import uuid
from typing import Any
from urllib.parse import urlsplit

from pymongo import ReturnDocument, UpdateOne
from pymongo.errors import DuplicateKeyError, PyMongoError

from .mongo_client import (
    AccountSuspendedError,
    ConflictError,
    DatabaseUnavailableError,
    RepositoryValidationError,
    get_mongo_db,
)
from .mongo_schema import (
    COLLECTIONS,
    FORBIDDEN_PRIVACY_FIELDS,
    INITIAL_FEATURE_FLAGS,
    ensure_collections_and_indexes,
)

FEATURE_FLAG_KEYS: tuple[str, ...] = tuple(k for k, _, _ in INITIAL_FEATURE_FLAGS)
DEFAULT_FEATURE_FLAGS: dict[str, bool] = {k: v for k, v, _ in INITIAL_FEATURE_FLAGS}
DEFAULT_FEATURE_FLAG_CONFIGS: dict[str, dict[str, Any]] = {k: dict(cfg) for k, _, cfg in INITIAL_FEATURE_FLAGS}

AD_PLACEMENTS: tuple[str, ...] = (
    "overview_banner",
    "attendance_card",
    "web_sidebar",
    "mobile_dashboard",
    "sponsored_announcement",
)
TARGET_PLATFORMS: tuple[str, ...] = ("web", "android", "all")
AD_STATUSES: tuple[str, ...] = ("draft", "active", "paused", "archived")

ADMIN_NOTIFICATION_CATEGORIES: tuple[str, ...] = (
    "app_update",
    "maintenance",
    "service_announcement",
    "feature_announcement",
    "general_information",
)
ADMIN_NOTIFICATION_PRIORITIES: tuple[str, ...] = ("low", "normal", "high", "urgent")
ADMIN_NOTIFICATION_STATUSES: tuple[str, ...] = ("draft", "scheduled", "published", "cancelled")

DEFAULT_CLOUD_NOTIFICATION_PREFS: dict[str, Any] = {
    "masterEnabled": True,
    "classReminders": True,
    "examReminders": True,
    "attendanceAlerts": True,
    "academicUpdates": True,
    "feeReminders": True,
    "hostelOutpass": True,
    "dailyBriefing": True,
    "appUpdateAlerts": True,
    "adminAnnouncements": True,
    "sound": True,
    "vibration": True,
    "lockScreenPrivacy": True,
    "quietHoursEnabled": False,
    "quietHoursStart": "22:30",
    "quietHoursEnd": "07:00",
    "classReminderMinutes": 10,
    "dailyBriefingTime": "07:30",
}

DEFAULT_CLOUD_SETTINGS: dict[str, Any] = {
    "nickname": "",
    "theme": "system",
    "attendanceTarget": 75,
    "academicSessionMode": "auto",
    "selectedAcademicYear": "",
    "selectedSemester": "",
    "programmePreference": "",
    "showCgpa": False,
    "notificationPreferences": dict(DEFAULT_CLOUD_NOTIFICATION_PREFS),
    "settingsVersion": 1,
    "updatedAt": 0,
}

_MARKUP_RE = re.compile(
    r"<\s*/?\s*(script|iframe|object|embed|svg|style|link|meta|base|form|img)\b|javascript\s*:|on\w+\s*=",
    re.IGNORECASE,
)
_CTRL_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
_SPACE_RE = re.compile(r"\s+")
_CLOCK_RE = re.compile(r"^(\d{1,2}):(\d{2})$")
_YEAR_RE = re.compile(r"^\d{4}-\d{4}$")
_SEM_RE = re.compile(r"^(Odd Sem|Even Sem|Term3|Summer Term)$")
_PROG_RE = re.compile(r"^[a-zA-Z0-9_.:-]{0,64}$")
_DEVICE_RE = re.compile(r"^[a-zA-Z0-9_-]{6,64}$")
_OPAQUE_RE = re.compile(r"^[a-f0-9]{32,128}$", re.IGNORECASE)
_MEDIA_RE = re.compile(r"^/api/ads/media/[a-zA-Z0-9._-]{3,120}$")
_IST_OFFSET_MS = 5 * 3600_000 + 30 * 60_000


def _now_ms() -> int:
    return int(time.time() * 1000)


def _future_utc_dt(days: int) -> dt.datetime:
    return dt.datetime.now(dt.timezone.utc) + dt.timedelta(days=days)


def _ist_date_iso(ts_ms: int | None = None) -> str:
    ms = ts_ms if ts_ms is not None else _now_ms()
    ist = dt.datetime.fromtimestamp((ms + _IST_OFFSET_MS) / 1000, tz=dt.timezone.utc)
    return ist.strftime("%Y-%m-%d")


def contains_disallowed_markup(text: Any) -> bool:
    return bool(_MARKUP_RE.search(str(text or "")))


def sanitize_plain_text(value: Any, max_length: int = 240) -> str:
    cleaned = _CTRL_RE.sub("", str(value or ""))
    cleaned = cleaned.replace("<", "").replace(">", "")
    cleaned = _SPACE_RE.sub(" ", cleaned).strip()
    return cleaned[:max_length]


def _normalize_clock(val: Any, fallback: str) -> str:
    if not isinstance(val, str):
        return fallback
    m = _CLOCK_RE.match(val.strip())
    if not m:
        return fallback
    hh, mm = int(m.group(1)), int(m.group(2))
    if hh < 0 or hh > 23 or mm < 0 or mm > 59:
        return fallback
    return f"{hh:02d}:{mm:02d}"


def sanitize_notification_preferences(src: Any) -> dict[str, Any]:
    s = src if isinstance(src, dict) else {}
    try:
        interval_raw = int(s.get("classReminderMinutes", 10))
    except (TypeError, ValueError):
        interval_raw = 10
    reminder_min = interval_raw if interval_raw in (5, 10, 15, 30) else 10
    return {
        "masterEnabled": s.get("masterEnabled") is not False,
        "classReminders": s.get("classReminders") is not False,
        "examReminders": s.get("examReminders") is not False,
        "attendanceAlerts": s.get("attendanceAlerts") is not False,
        "academicUpdates": s.get("academicUpdates") is not False,
        "feeReminders": s.get("feeReminders") is not False,
        "hostelOutpass": s.get("hostelOutpass") is not False,
        "dailyBriefing": s.get("dailyBriefing") is not False,
        "appUpdateAlerts": s.get("appUpdateAlerts") is not False,
        "adminAnnouncements": s.get("adminAnnouncements") is not False,
        "sound": s.get("sound") is not False,
        "vibration": s.get("vibration") is not False,
        "lockScreenPrivacy": s.get("lockScreenPrivacy") is not False,
        "quietHoursEnabled": s.get("quietHoursEnabled") is True,
        "quietHoursStart": _normalize_clock(s.get("quietHoursStart"), "22:30"),
        "quietHoursEnd": _normalize_clock(s.get("quietHoursEnd"), "07:00"),
        "classReminderMinutes": reminder_min,
        "dailyBriefingTime": _normalize_clock(s.get("dailyBriefingTime"), "07:30"),
    }


def sanitize_cloud_settings(src: Any, fallback: dict[str, Any] | None = None) -> dict[str, Any]:
    s = src if isinstance(src, dict) else {}
    base = fallback if isinstance(fallback, dict) else DEFAULT_CLOUD_SETTINGS

    nick_raw = s.get("nickname") if isinstance(s.get("nickname"), str) else base.get("nickname", "")
    nickname = _SPACE_RE.sub(" ", str(nick_raw).strip())[:32]

    theme_cand = s.get("theme", base.get("theme", "system"))
    theme = theme_cand if theme_cand in ("system", "light", "dark") else "system"

    try:
        target = int(round(float(s.get("attendanceTarget", base.get("attendanceTarget", 75)))))
        attendance_target = max(50, min(99, target))
    except (TypeError, ValueError):
        attendance_target = 75

    mode_cand = s.get("academicSessionMode", base.get("academicSessionMode", "auto"))
    session_mode = "manual" if mode_cand == "manual" else "auto"

    year_raw = str(s.get("selectedAcademicYear", base.get("selectedAcademicYear", "")) or "").strip()
    selected_year = year_raw if _YEAR_RE.match(year_raw) else ""

    sem_raw = str(s.get("selectedSemester", base.get("selectedSemester", "")) or "").strip()
    selected_sem = sem_raw if _SEM_RE.match(sem_raw) else ""

    prog_raw = str(s.get("programmePreference", base.get("programmePreference", "")) or "").strip()
    programme_pref = prog_raw if _PROG_RE.match(prog_raw) else ""

    show_cgpa = (
        s["showCgpa"]
        if isinstance(s.get("showCgpa"), bool)
        else bool(base.get("showCgpa", False))
    )

    merged_notif = dict(base.get("notificationPreferences") or DEFAULT_CLOUD_NOTIFICATION_PREFS)
    if isinstance(s.get("notificationPreferences"), dict):
        merged_notif.update(s["notificationPreferences"])
    notif_prefs = sanitize_notification_preferences(merged_notif)

    try:
        ver_raw = int(s.get("settingsVersion", base.get("settingsVersion", 1)))
        settings_version = ver_raw if ver_raw >= 1 else 1
    except (TypeError, ValueError):
        settings_version = 1

    try:
        updated_raw = int(s.get("updatedAt", base.get("updatedAt", 0)))
        updated_at = max(0, updated_raw)
    except (TypeError, ValueError):
        updated_at = 0

    return {
        "nickname": nickname,
        "theme": theme,
        "attendanceTarget": attendance_target,
        "academicSessionMode": session_mode,
        "selectedAcademicYear": selected_year,
        "selectedSemester": selected_sem,
        "programmePreference": programme_pref,
        "showCgpa": show_cgpa,
        "notificationPreferences": notif_prefs,
        "settingsVersion": settings_version,
        "updatedAt": updated_at,
    }


def is_private_or_local_hostname(hostname: str) -> bool:
    h = str(hostname or "").strip().lower().strip("[]")
    if not h:
        return True
    if h == "localhost" or h.endswith((".local", ".internal")):
        return True
    try:
        ip = ipaddress.ip_address(h)
        return (
            ip.is_private
            or ip.is_loopback
            or ip.is_link_local
            or ip.is_reserved
            or ip.is_multicast
            or ip.is_unspecified
        )
    except ValueError:
        return False


def validate_ad_destination_url(raw_url: Any) -> str:
    if not isinstance(raw_url, str):
        raise RepositoryValidationError("Destination URL is required.")
    trimmed = raw_url.strip()
    if not trimmed or len(trimmed) > 512:
        raise RepositoryValidationError("Destination URL must be between 1 and 512 characters.")
    if re.search(r"[\s<>'\"`\\]", trimmed):
        raise RepositoryValidationError("Destination URL contains disallowed characters.")
    parsed = urlsplit(trimmed)
    if parsed.scheme.lower() != "https" or not parsed.netloc:
        raise RepositoryValidationError("Only HTTPS destination URLs are permitted.")
    if parsed.username or parsed.password:
        raise RepositoryValidationError("Credentials inside destination URLs are not allowed.")
    host = parsed.hostname or ""
    if is_private_or_local_hostname(host):
        raise RepositoryValidationError("Private or local network destination hosts are not allowed.")
    return trimmed


def validate_ad_image_url(raw_url: Any) -> str:
    if not isinstance(raw_url, str):
        return ""
    trimmed = raw_url.strip()
    if not trimmed:
        return ""
    if len(trimmed) > 512 or re.search(r"[\s<>'\"`\\]", trimmed):
        raise RepositoryValidationError("Invalid image URL.")
    if trimmed.startswith("/api/ads/media/"):
        if not _MEDIA_RE.match(trimmed):
            raise RepositoryValidationError("Invalid hosted R2 media path.")
        return trimmed
    try:
        return validate_ad_destination_url(trimmed)
    except RepositoryValidationError as exc:
        raise RepositoryValidationError("Ad image URL must be HTTPS or an uploaded R2 asset.") from exc


def derive_opaque_user_id(student_id: str, secret: str | None = None) -> str:
    key = (
        secret
        or os.getenv("ERP_SESSION_SECRET", "")
        or os.getenv("ADMIN_SESSION_SECRET", "")
    ).strip()
    if len(key) < 16:
        raise DatabaseUnavailableError("Account derivation key is not configured.")
    return hmac.new(
        key.encode("utf-8"),
        f"v8-opaque-user:{str(student_id).strip()}".encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()


def normalize_opaque_identifier(opaque_or_student_id: str, *, allow_student_derivation: bool = True) -> str:
    val = str(opaque_or_student_id or "").strip().lower()
    if _OPAQUE_RE.match(val):
        return val
    if allow_student_derivation:
        return derive_opaque_user_id(opaque_or_student_id)
    raise RepositoryValidationError("Valid opaque account identifier is required.")


def assert_no_forbidden_fields(doc: dict[str, Any]) -> None:
    lower_keys = {str(k).lower() for k in doc.keys()}
    for bad in FORBIDDEN_PRIVACY_FIELDS:
        if bad in lower_keys:
            raise RepositoryValidationError(f"Disallowed sensitive field '{bad}' rejected.")


class MongoV8Repository:
    """Thread-safe repository executing pooled PyMongo operations for KLAttendly V8.1."""

    def __init__(self, db: Any | None = None):
        self._explicit_db = db

    @property
    def db(self) -> Any:
        if self._explicit_db is not None:
            return self._explicit_db
        return get_mongo_db(ensure_schema=True)

    # ------------------------------------------------------------------
    # Users & Account Isolation
    # ------------------------------------------------------------------

    def ensure_user(self, opaque_id: str) -> dict[str, str]:
        clean_opaque = normalize_opaque_identifier(opaque_id, allow_student_derivation=False)
        now = _now_ms()
        user_id = f"usr_{clean_opaque[:24]}"
        try:
            doc = self.db["users"].find_one_and_update(
                {"opaque_account_identifier": clean_opaque},
                {
                    "$set": {"last_active_at": now},
                    "$setOnInsert": {
                        "id": user_id,
                        "opaque_account_identifier": clean_opaque,
                        "created_at": now,
                        "account_status": "active",
                    },
                },
                upsert=True,
                return_document=ReturnDocument.AFTER,
            )
        except DuplicateKeyError:
            doc = self.db["users"].find_one({"opaque_account_identifier": clean_opaque})
        except PyMongoError as exc:
            raise DatabaseUnavailableError("Unable to access user registry.") from exc

        if not doc:
            raise DatabaseUnavailableError("User provisioning returned empty record.")
        return {"userId": str(doc["id"]), "accountStatus": str(doc.get("account_status", "active"))}

    # ------------------------------------------------------------------
    # Feature Flags
    # ------------------------------------------------------------------

    def get_feature_flags(self) -> dict[str, Any]:
        try:
            rows = list(self.db["feature_flags"].find({}, {"_id": 0}))
        except DatabaseUnavailableError:
            return {
                "flags": dict(DEFAULT_FEATURE_FLAGS),
                "configs": {k: dict(v) for k, v in DEFAULT_FEATURE_FLAG_CONFIGS.items()},
                "configured": False,
            }
        except PyMongoError:
            return {
                "flags": dict(DEFAULT_FEATURE_FLAGS),
                "configs": {k: dict(v) for k, v in DEFAULT_FEATURE_FLAG_CONFIGS.items()},
                "configured": False,
            }

        flags = dict(DEFAULT_FEATURE_FLAGS)
        configs = {k: dict(v) for k, v in DEFAULT_FEATURE_FLAG_CONFIGS.items()}
        for row in rows:
            k = row.get("feature_key")
            if k in DEFAULT_FEATURE_FLAGS:
                flags[k] = bool(row.get("enabled"))
                cfg = row.get("configuration")
                if isinstance(cfg, dict):
                    configs[k] = cfg
        return {"flags": flags, "configs": configs, "configured": True}

    def is_feature_enabled(self, key: str) -> bool:
        if key not in DEFAULT_FEATURE_FLAGS:
            return False
        return bool(self.get_feature_flags()["flags"].get(key, False))

    def update_feature_flag(
        self,
        *,
        key: str,
        enabled: bool,
        configuration: dict[str, Any] | None,
        admin_id: str,
    ) -> dict[str, Any]:
        if key not in DEFAULT_FEATURE_FLAGS:
            raise RepositoryValidationError("Unknown feature flag key.")
        now = _now_ms()
        cfg = (
            dict(configuration)
            if isinstance(configuration, dict)
            else dict(DEFAULT_FEATURE_FLAG_CONFIGS.get(key, {}))
        )
        try:
            self.db["feature_flags"].update_one(
                {"feature_key": key},
                {
                    "$set": {
                        "feature_key": key,
                        "enabled": bool(enabled),
                        "configuration": cfg,
                        "updated_at": now,
                    }
                },
                upsert=True,
            )
            self.write_admin_audit_log(
                admin_id=admin_id,
                action="ENABLE_FEATURE" if enabled else "DISABLE_FEATURE",
                resource_type="feature_flag",
                resource_id=key,
            )
        except PyMongoError as exc:
            raise DatabaseUnavailableError("Unable to persist feature flag update.") from exc
        return self.get_feature_flags()

    # ------------------------------------------------------------------
    # Student Settings Sync (Optimistic Concurrency & Account Isolation)
    # ------------------------------------------------------------------

    @staticmethod
    def _doc_to_settings(doc: dict[str, Any]) -> dict[str, Any]:
        return sanitize_cloud_settings(
            {
                "nickname": doc.get("nickname", ""),
                "theme": doc.get("theme", "system"),
                "attendanceTarget": doc.get("attendance_target", 75),
                "academicSessionMode": doc.get("academic_session_mode", "auto"),
                "selectedAcademicYear": doc.get("selected_academic_year", ""),
                "selectedSemester": doc.get("selected_semester", ""),
                "programmePreference": doc.get("programme_preference", ""),
                "showCgpa": bool(doc.get("show_cgpa", False)),
                "notificationPreferences": doc.get("notification_preferences", {}),
                "settingsVersion": doc.get("settings_version", 1),
                "updatedAt": doc.get("updated_at", 0),
            }
        )

    @staticmethod
    def _settings_to_doc(user_id: str, settings: dict[str, Any]) -> dict[str, Any]:
        doc = {
            "user_id": user_id,
            "nickname": settings["nickname"],
            "theme": settings["theme"],
            "attendance_target": int(settings["attendanceTarget"]),
            "academic_session_mode": settings["academicSessionMode"],
            "selected_academic_year": settings["selectedAcademicYear"],
            "selected_semester": settings["selectedSemester"],
            "programme_preference": settings["programmePreference"],
            "show_cgpa": bool(settings["showCgpa"]),
            "notification_preferences": dict(settings["notificationPreferences"]),
            "settings_version": int(settings["settingsVersion"]),
            "updated_at": int(settings["updatedAt"]),
        }
        assert_no_forbidden_fields(doc)
        return doc

    def get_student_settings(self, opaque_id: str) -> dict[str, Any]:
        user = self.ensure_user(opaque_id)
        if user["accountStatus"] == "suspended":
            raise AccountSuspendedError("Account is suspended.")
        try:
            doc = self.db["student_settings"].find_one({"user_id": user["userId"]}, {"_id": 0})
        except PyMongoError as exc:
            raise DatabaseUnavailableError("Unable to load cloud preferences.") from exc
        if not doc:
            return {"exists": False, "settings": sanitize_cloud_settings(DEFAULT_CLOUD_SETTINGS)}
        return {"exists": True, "settings": self._doc_to_settings(doc)}

    def patch_student_settings(self, opaque_id: str, payload: dict[str, Any]) -> dict[str, Any]:
        user = self.ensure_user(opaque_id)
        if user["accountStatus"] == "suspended":
            raise AccountSuspendedError("Account is suspended.")

        user_id = user["userId"]
        col = self.db["student_settings"]
        now = _now_ms()
        reset_to_default = payload.get("resetToDefault") is True
        force = payload.get("force") is True

        existing = col.find_one({"user_id": user_id}, {"_id": 0})
        if not existing:
            sanitized = sanitize_cloud_settings(DEFAULT_CLOUD_SETTINGS if reset_to_default else payload)
            initial = {**sanitized, "settingsVersion": 1, "updatedAt": now}
            doc = self._settings_to_doc(user_id, initial)
            try:
                col.insert_one(doc)
                return initial
            except DuplicateKeyError:
                existing = col.find_one({"user_id": user_id}, {"_id": 0})
                if not existing:
                    raise DatabaseUnavailableError("Concurrent settings write error.") from None

        server_settings = self._doc_to_settings(existing)
        base_raw = payload.get("baseVersion", payload.get("settingsVersion"))
        if not force and base_raw is not None:
            try:
                base_ver = int(base_raw)
            except (TypeError, ValueError):
                base_ver = -1
            if base_ver < server_settings["settingsVersion"]:
                raise ConflictError(server_settings)

        merged = (
            sanitize_cloud_settings(DEFAULT_CLOUD_SETTINGS)
            if reset_to_default
            else sanitize_cloud_settings(payload, server_settings)
        )
        next_version = int(server_settings["settingsVersion"]) + 1
        saved = {**merged, "settingsVersion": next_version, "updatedAt": now}
        new_doc = self._settings_to_doc(user_id, saved)

        if force:
            col.replace_one({"user_id": user_id}, new_doc, upsert=True)
            return saved

        # Atomic compare-and-swap on settings_version prevents silent cross-device clobbering
        updated = col.find_one_and_update(
            {"user_id": user_id, "settings_version": server_settings["settingsVersion"]},
            {"$set": new_doc},
            return_document=ReturnDocument.AFTER,
        )
        if not updated:
            latest = col.find_one({"user_id": user_id}, {"_id": 0})
            raise ConflictError(self._doc_to_settings(latest) if latest else server_settings)
        return self._doc_to_settings(updated)

    def delete_student_settings(self, opaque_id: str) -> dict[str, bool]:
        user = self.ensure_user(opaque_id)
        try:
            res = self.db["student_settings"].delete_one({"user_id": user["userId"]})
        except PyMongoError as exc:
            raise DatabaseUnavailableError("Unable to delete cloud preferences.") from exc
        return {"deleted": res.deleted_count > 0}

    # ------------------------------------------------------------------
    # Advertisements
    # ------------------------------------------------------------------

    @staticmethod
    def _doc_to_ad(doc: dict[str, Any]) -> dict[str, Any]:
        return {
            "id": str(doc["id"]),
            "title": str(doc["title"]),
            "description": str(doc["description"]),
            "imageUrl": str(doc.get("image_url", "")),
            "destinationUrl": str(doc["destination_url"]),
            "placement": doc["placement"],
            "platform": doc["platform"],
            "priority": int(doc.get("priority", 0)),
            "startAt": int(doc.get("start_at", 0)),
            "endAt": int(doc.get("end_at", 0)),
            "status": doc["status"],
            "createdAt": int(doc.get("created_at", 0)),
            "updatedAt": int(doc.get("updated_at", 0)),
        }

    def list_public_ads(
        self,
        *,
        platform: str = "web",
        placement: str | None = None,
        limit: int = 5,
    ) -> dict[str, Any]:
        if not self.is_feature_enabled("advertisements"):
            return {"enabled": False, "ads": []}
        now = _now_ms()
        safe_plat = "android" if platform == "android" else "web"
        query: dict[str, Any] = {
            "status": "active",
            "start_at": {"$lte": now},
            "end_at": {"$gt": now},
            "platform": {"$in": ["all", safe_plat]},
        }
        if placement in AD_PLACEMENTS:
            query["placement"] = placement
        safe_limit = max(1, min(10, int(limit)))
        try:
            docs = list(
                self.db["advertisements"]
                .find(query, {"_id": 0})
                .sort([("priority", -1), ("updated_at", -1)])
                .limit(safe_limit)
            )
        except PyMongoError:
            return {"enabled": True, "ads": []}
        return {"enabled": True, "ads": [self._doc_to_ad(d) for d in docs]}

    def list_admin_ads(self, *, page: int = 1, limit: int = 25) -> dict[str, Any]:
        safe_limit = max(1, min(100, int(limit)))
        safe_page = max(1, int(page))
        skip = (safe_page - 1) * safe_limit
        col = self.db["advertisements"]
        docs = list(col.find({}, {"_id": 0}).sort("updated_at", -1).skip(skip).limit(safe_limit))
        total = col.count_documents({})
        return {"ads": [self._doc_to_ad(d) for d in docs], "total": total}

    def create_advertisement(self, input_data: dict[str, Any], admin_id: str) -> dict[str, Any]:
        if contains_disallowed_markup(input_data.get("title")) or contains_disallowed_markup(
            input_data.get("description")
        ):
            raise RepositoryValidationError("HTML/script markup is not permitted in advertisement content.")
        title = sanitize_plain_text(input_data.get("title"), 80)
        description = sanitize_plain_text(input_data.get("description"), 220)
        if not title or not description:
            raise RepositoryValidationError("Title and description are required.")

        dest_url = validate_ad_destination_url(input_data.get("destinationUrl"))
        image_url = validate_ad_image_url(input_data.get("imageUrl", ""))

        placement = str(input_data.get("placement", ""))
        if placement not in AD_PLACEMENTS:
            raise RepositoryValidationError("Invalid advertisement placement.")
        platform = str(input_data.get("platform", "all"))
        if platform not in TARGET_PLATFORMS:
            raise RepositoryValidationError("Invalid target platform.")
        status = str(input_data.get("status", "draft"))
        if status not in AD_STATUSES:
            raise RepositoryValidationError("Invalid advertisement status.")

        now = _now_ms()
        start_at = int(input_data.get("startAt") if input_data.get("startAt") is not None else now)
        end_at = int(
            input_data.get("endAt") if input_data.get("endAt") is not None else now + 7 * 86_400_000
        )
        if end_at < start_at:
            raise RepositoryValidationError("End time must be after start time.")
        try:
            priority = max(0, min(100, int(round(float(input_data.get("priority", 0))))))
        except (TypeError, ValueError):
            priority = 0

        ad_id = f"ad_{uuid.uuid4().hex[:16]}"
        doc = {
            "id": ad_id,
            "title": title,
            "description": description,
            "image_url": image_url,
            "destination_url": dest_url,
            "placement": placement,
            "platform": platform,
            "priority": priority,
            "start_at": start_at,
            "end_at": end_at,
            "status": status,
            "created_at": now,
            "updated_at": now,
        }
        assert_no_forbidden_fields(doc)
        self.db["advertisements"].insert_one(doc)
        self.write_admin_audit_log(
            admin_id=admin_id,
            action="CREATE_ADVERTISEMENT",
            resource_type="advertisement",
            resource_id=ad_id,
        )
        return self._doc_to_ad(doc)

    def update_advertisement(self, ad_id: str, patch: dict[str, Any], admin_id: str) -> dict[str, Any] | None:
        col = self.db["advertisements"]
        existing_doc = col.find_one({"id": ad_id}, {"_id": 0})
        if not existing_doc:
            return None
        existing = self._doc_to_ad(existing_doc)

        if (patch.get("title") is not None and contains_disallowed_markup(patch.get("title"))) or (
            patch.get("description") is not None and contains_disallowed_markup(patch.get("description"))
        ):
            raise RepositoryValidationError("HTML/script markup is not permitted in advertisement content.")

        title = sanitize_plain_text(patch["title"], 80) if patch.get("title") is not None else existing["title"]
        description = (
            sanitize_plain_text(patch["description"], 220)
            if patch.get("description") is not None
            else existing["description"]
        )
        if not title or not description:
            raise RepositoryValidationError("Title and description are required.")

        dest_url = (
            validate_ad_destination_url(patch["destinationUrl"])
            if patch.get("destinationUrl") is not None
            else existing["destinationUrl"]
        )
        image_url = (
            validate_ad_image_url(patch["imageUrl"])
            if patch.get("imageUrl") is not None
            else existing["imageUrl"]
        )

        placement = str(patch["placement"]) if patch.get("placement") is not None else existing["placement"]
        if placement not in AD_PLACEMENTS:
            raise RepositoryValidationError("Invalid placement.")
        platform = str(patch["platform"]) if patch.get("platform") is not None else existing["platform"]
        if platform not in TARGET_PLATFORMS:
            raise RepositoryValidationError("Invalid platform.")
        status = str(patch["status"]) if patch.get("status") is not None else existing["status"]
        if status not in AD_STATUSES:
            raise RepositoryValidationError("Invalid status.")

        priority = (
            max(0, min(100, int(round(float(patch["priority"])))))
            if patch.get("priority") is not None
            else existing["priority"]
        )
        start_at = int(patch["startAt"]) if patch.get("startAt") is not None else existing["startAt"]
        end_at = int(patch["endAt"]) if patch.get("endAt") is not None else existing["endAt"]
        if end_at < start_at:
            raise RepositoryValidationError("End time must be after start time.")

        now = _now_ms()
        updated = col.find_one_and_update(
            {"id": ad_id},
            {
                "$set": {
                    "title": title,
                    "description": description,
                    "image_url": image_url,
                    "destination_url": dest_url,
                    "placement": placement,
                    "platform": platform,
                    "priority": priority,
                    "start_at": start_at,
                    "end_at": end_at,
                    "status": status,
                    "updated_at": now,
                }
            },
            return_document=ReturnDocument.AFTER,
        )
        if not updated:
            return None

        action = (
            f"AD_STATUS_{status.upper()}"
            if patch.get("status") and patch.get("status") != existing["status"]
            else "UPDATE_ADVERTISEMENT"
        )
        self.write_admin_audit_log(
            admin_id=admin_id,
            action=action,
            resource_type="advertisement",
            resource_id=ad_id,
        )
        return self._doc_to_ad(updated)

    # ------------------------------------------------------------------
    # Notifications & Read Sync
    # ------------------------------------------------------------------

    @staticmethod
    def _doc_to_notification(doc: dict[str, Any]) -> dict[str, Any]:
        return {
            "id": str(doc["id"]),
            "title": str(doc["title"]),
            "message": str(doc["message"]),
            "category": doc["category"],
            "priority": doc["priority"],
            "targetPlatform": doc["target_platform"],
            "scheduledAt": int(doc.get("scheduled_at", 0)),
            "expiresAt": int(doc.get("expires_at", 0)),
            "status": doc["status"],
            "createdAt": int(doc.get("created_at", 0)),
        }

    def list_active_announcements(self, platform: str = "web") -> dict[str, Any]:
        if not self.is_feature_enabled("admin_announcements"):
            return {"enabled": False, "announcements": []}
        now = _now_ms()
        safe_plat = "android" if platform == "android" else "web"
        col = self.db["notifications"]
        try:
            col.delete_many({"expires_at": {"$lt": now - 7 * 86_400_000}})
            docs = list(
                col.find(
                    {
                        "status": {"$in": ["published", "scheduled"]},
                        "scheduled_at": {"$lte": now},
                        "expires_at": {"$gt": now},
                        "target_platform": {"$in": ["all", safe_plat]},
                    },
                    {"_id": 0},
                ).sort("scheduled_at", -1)
            )
        except PyMongoError:
            return {"enabled": True, "announcements": []}
        return {"enabled": True, "announcements": [self._doc_to_notification(d) for d in docs]}

    def list_student_notifications_with_reads(self, opaque_id: str, platform: str = "web") -> dict[str, Any]:
        active = self.list_active_announcements(platform)
        if not active["enabled"] or not active["announcements"]:
            return {"enabled": active["enabled"], "notifications": []}

        user = self.ensure_user(opaque_id)
        ids = [n["id"] for n in active["announcements"]]
        reads = list(
            self.db["notification_reads"].find(
                {"user_id": user["userId"], "notification_id": {"$in": ids}},
                {"_id": 0, "notification_id": 1, "read_at": 1},
            )
        )
        read_map = {str(r["notification_id"]): int(r["read_at"]) for r in reads}
        enriched = []
        for ann in active["announcements"]:
            read_at = read_map.get(ann["id"])
            enriched.append({**ann, "read": read_at is not None, "readAt": read_at})
        return {"enabled": True, "notifications": enriched}

    def mark_notification_read(self, opaque_id: str, notification_id: str) -> dict[str, bool]:
        user = self.ensure_user(opaque_id)
        now = _now_ms()
        res = self.db["notification_reads"].update_one(
            {"user_id": user["userId"], "notification_id": str(notification_id)},
            {
                "$setOnInsert": {
                    "user_id": user["userId"],
                    "notification_id": str(notification_id),
                    "read_at": now,
                    "expire_after_dt": _future_utc_dt(90),
                }
            },
            upsert=True,
        )
        return {"marked": res.upserted_id is not None}

    def mark_all_notifications_read(self, opaque_id: str, platform: str = "web") -> dict[str, int]:
        res = self.list_student_notifications_with_reads(opaque_id, platform)
        unread_ids = [n["id"] for n in res["notifications"] if not n.get("read")]
        if not unread_ids:
            return {"markedCount": 0}
        user = self.ensure_user(opaque_id)
        now = _now_ms()
        expire_dt = _future_utc_dt(90)
        ops_specs = [
            (
                {"user_id": user["userId"], "notification_id": nid},
                {
                    "$setOnInsert": {
                        "user_id": user["userId"],
                        "notification_id": nid,
                        "read_at": now,
                        "expire_after_dt": expire_dt,
                    }
                },
            )
            for nid in unread_ids
        ]
        self._bulk_upsert(self.db["notification_reads"], ops_specs)
        return {"markedCount": len(unread_ids)}

    def list_admin_notifications(self, *, page: int = 1, limit: int = 25) -> dict[str, Any]:
        safe_limit = max(1, min(100, int(limit)))
        safe_page = max(1, int(page))
        skip = (safe_page - 1) * safe_limit
        col = self.db["notifications"]
        docs = list(col.find({}, {"_id": 0}).sort("scheduled_at", -1).skip(skip).limit(safe_limit))
        total = col.count_documents({})
        return {"notifications": [self._doc_to_notification(d) for d in docs], "total": total}

    def create_admin_notification(self, input_data: dict[str, Any], admin_id: str) -> dict[str, Any]:
        if contains_disallowed_markup(input_data.get("title")) or contains_disallowed_markup(
            input_data.get("message")
        ):
            raise RepositoryValidationError("HTML/script markup is not allowed in announcements.")
        title = sanitize_plain_text(input_data.get("title"), 100)
        message = sanitize_plain_text(input_data.get("message"), 500)
        if not title or not message:
            raise RepositoryValidationError("Title and message are required.")

        category = str(input_data.get("category", "general_information"))
        if category not in ADMIN_NOTIFICATION_CATEGORIES:
            raise RepositoryValidationError("Invalid announcement category.")
        priority = str(input_data.get("priority", "normal"))
        if priority not in ADMIN_NOTIFICATION_PRIORITIES:
            raise RepositoryValidationError("Invalid priority.")
        target_platform = str(input_data.get("targetPlatform", "all"))
        if target_platform not in TARGET_PLATFORMS:
            raise RepositoryValidationError("Invalid target platform.")
        status = str(input_data.get("status", "draft"))
        if status not in ADMIN_NOTIFICATION_STATUSES:
            raise RepositoryValidationError("Invalid notification status.")

        now = _now_ms()
        scheduled_at = (
            now
            if status == "published"
            else int(input_data.get("scheduledAt") if input_data.get("scheduledAt") is not None else now)
        )
        expires_at = int(
            input_data.get("expiresAt")
            if input_data.get("expiresAt") is not None
            else scheduled_at + 7 * 86_400_000
        )
        if expires_at < scheduled_at:
            raise RepositoryValidationError("Expiration date must be after schedule date.")

        nid = f"ntf_{uuid.uuid4().hex[:16]}"
        doc = {
            "id": nid,
            "title": title,
            "message": message,
            "category": category,
            "priority": priority,
            "target_platform": target_platform,
            "scheduled_at": scheduled_at,
            "expires_at": expires_at,
            "status": status,
            "created_at": now,
        }
        assert_no_forbidden_fields(doc)
        self.db["notifications"].insert_one(doc)
        self.write_admin_audit_log(
            admin_id=admin_id,
            action=f"NOTIFICATION_{status.upper()}",
            resource_type="notification",
            resource_id=nid,
        )
        return self._doc_to_notification(doc)

    def update_admin_notification(
        self, notif_id: str, patch: dict[str, Any], admin_id: str
    ) -> dict[str, Any] | None:
        col = self.db["notifications"]
        existing_doc = col.find_one({"id": notif_id}, {"_id": 0})
        if not existing_doc:
            return None
        existing = self._doc_to_notification(existing_doc)

        if (patch.get("title") is not None and contains_disallowed_markup(patch.get("title"))) or (
            patch.get("message") is not None and contains_disallowed_markup(patch.get("message"))
        ):
            raise RepositoryValidationError("HTML/script markup is not permitted.")

        title = sanitize_plain_text(patch["title"], 100) if patch.get("title") is not None else existing["title"]
        message = (
            sanitize_plain_text(patch["message"], 500)
            if patch.get("message") is not None
            else existing["message"]
        )
        if not title or not message:
            raise RepositoryValidationError("Title and message are required.")

        category = str(patch["category"]) if patch.get("category") is not None else existing["category"]
        if category not in ADMIN_NOTIFICATION_CATEGORIES:
            raise RepositoryValidationError("Invalid category.")
        priority = str(patch["priority"]) if patch.get("priority") is not None else existing["priority"]
        if priority not in ADMIN_NOTIFICATION_PRIORITIES:
            raise RepositoryValidationError("Invalid priority.")
        target_platform = (
            str(patch["targetPlatform"]) if patch.get("targetPlatform") is not None else existing["targetPlatform"]
        )
        if target_platform not in TARGET_PLATFORMS:
            raise RepositoryValidationError("Invalid target platform.")
        status = str(patch["status"]) if patch.get("status") is not None else existing["status"]
        if status not in ADMIN_NOTIFICATION_STATUSES:
            raise RepositoryValidationError("Invalid status.")

        now = _now_ms()
        if status == "published" and patch.get("scheduledAt") is None:
            scheduled_at = now
        elif patch.get("scheduledAt") is not None:
            scheduled_at = int(patch["scheduledAt"])
        else:
            scheduled_at = existing["scheduledAt"]
        expires_at = int(patch["expiresAt"]) if patch.get("expiresAt") is not None else existing["expiresAt"]
        if expires_at < scheduled_at:
            raise RepositoryValidationError("Expiration date must be after schedule date.")

        updated = col.find_one_and_update(
            {"id": notif_id},
            {
                "$set": {
                    "title": title,
                    "message": message,
                    "category": category,
                    "priority": priority,
                    "target_platform": target_platform,
                    "scheduled_at": scheduled_at,
                    "expires_at": expires_at,
                    "status": status,
                }
            },
            return_document=ReturnDocument.AFTER,
        )
        if not updated:
            return None

        self.write_admin_audit_log(
            admin_id=admin_id,
            action=f"NOTIFICATION_{status.upper()}",
            resource_type="notification",
            resource_id=notif_id,
        )
        return self._doc_to_notification(updated)

    # ------------------------------------------------------------------
    # Devices & Push Token Registration
    # ------------------------------------------------------------------

    def register_device(self, opaque_id: str, input_data: dict[str, Any]) -> dict[str, Any]:
        user = self.ensure_user(opaque_id)
        user_id = user["userId"]
        platform = "android" if input_data.get("platform") == "android" else "web"
        app_version = sanitize_plain_text(input_data.get("appVersion", ""), 40)
        push_consent = bool(input_data.get("pushConsent"))
        raw_token = input_data.get("pushToken")
        push_token = raw_token.strip()[:512] if (push_consent and isinstance(raw_token, str)) else ""

        raw_dev = input_data.get("deviceId")
        device_id = (
            raw_dev.strip()
            if isinstance(raw_dev, str) and _DEVICE_RE.match(raw_dev.strip())
            else f"dev_{user_id[4:16]}_{platform}"
        )

        col = self.db["devices"]
        if push_token:
            # Reclaim duplicate token when student switches accounts on the same device
            col.delete_many({"platform": platform, "push_token": push_token, "user_id": {"$ne": user_id}})

        col.update_one(
            {"id": device_id},
            {
                "$set": {
                    "id": device_id,
                    "user_id": user_id,
                    "platform": platform,
                    "app_version": app_version,
                    "push_token": push_token,
                    "push_consent": push_consent,
                    "last_active_at": _now_ms(),
                }
            },
            upsert=True,
        )
        return {
            "registered": True,
            "deviceId": device_id,
            "platform": platform,
            "pushConsent": push_consent,
            "hasToken": bool(push_token),
        }

    def unregister_device(self, opaque_id: str, device_id: str | None = None) -> dict[str, Any]:
        user = self.ensure_user(opaque_id)
        user_id = user["userId"]
        target_id = (
            device_id.strip()
            if isinstance(device_id, str) and _DEVICE_RE.match(device_id.strip())
            else f"dev_{user_id[4:16]}_android"
        )
        res = self.db["devices"].delete_one({"id": target_id, "user_id": user_id})
        return {"removed": res.deleted_count > 0, "deviceId": target_id}

    def list_android_push_tokens(self) -> list[str]:
        docs = self.db["devices"].find(
            {"platform": "android", "push_consent": True, "push_token": {"$ne": ""}},
            {"_id": 0, "push_token": 1},
        )
        tokens: list[str] = []
        seen: set[str] = set()
        for doc in docs:
            tok = str(doc.get("push_token", "")).strip()
            if tok and tok not in seen:
                seen.add(tok)
                tokens.append(tok)
        return tokens

    # ------------------------------------------------------------------
    # Batched Daily Analytics & Audit Logs
    # ------------------------------------------------------------------

    @staticmethod
    def _bulk_upsert(collection: Any, specs: list[tuple[dict[str, Any], dict[str, Any]]]) -> None:
        if not specs:
            return
        try:
            ops = [UpdateOne(flt, upd, upsert=True) for flt, upd in specs]
            collection.bulk_write(ops, ordered=False)
        except TypeError:
            # mongomock <5 does not yet accept PyMongo 4.19+ sort kwarg inside BulkOperationBuilder
            for flt, upd in specs:
                collection.update_one(flt, upd, upsert=True)

    def flush_analytics_batch(self, entries: list[dict[str, Any]]) -> dict[str, int]:
        if not entries:
            return {"updated": 0}
        coalesced: dict[tuple[str, str], dict[str, int]] = {}
        for entry in entries:
            plat = "android" if entry.get("platform") == "android" else "web"
            date_str = str(entry.get("date") or _ist_date_iso())[:10]
            active = max(0, int(entry.get("active", 0)))
            impressions = max(0, int(entry.get("impressions", 0)))
            clicks = max(0, int(entry.get("clicks", 0)))
            if active == 0 and impressions == 0 and clicks == 0:
                continue
            bucket = coalesced.setdefault((date_str, plat), {"active": 0, "impressions": 0, "clicks": 0})
            bucket["active"] += active
            bucket["impressions"] += impressions
            bucket["clicks"] += clicks

        specs = [
            (
                {"date": date_str, "platform": plat},
                {
                    "$inc": {
                        "active_user_estimate": counts["active"],
                        "advertisement_impressions": counts["impressions"],
                        "advertisement_clicks": counts["clicks"],
                    },
                    "$setOnInsert": {"date": date_str, "platform": plat},
                },
            )
            for (date_str, plat), counts in coalesced.items()
        ]
        if not specs:
            return {"updated": 0}
        self._bulk_upsert(self.db["daily_analytics"], specs)
        return {"updated": len(specs)}

    def write_admin_audit_log(
        self,
        *,
        admin_id: str,
        action: str,
        resource_type: str,
        resource_id: str,
    ) -> dict[str, Any]:
        doc = {
            "id": f"aud_{uuid.uuid4().hex[:18]}",
            "admin_id": sanitize_plain_text(admin_id, 64),
            "action": sanitize_plain_text(action, 64),
            "resource_type": sanitize_plain_text(resource_type, 64),
            "resource_id": sanitize_plain_text(resource_id, 128),
            "created_at": _now_ms(),
            "expire_after_dt": _future_utc_dt(180),
        }
        self.db["admin_audit_logs"].insert_one(doc)
        return {
            "id": doc["id"],
            "adminId": doc["admin_id"],
            "action": doc["action"],
            "resourceType": doc["resource_type"],
            "resourceId": doc["resource_id"],
            "createdAt": doc["created_at"],
        }

    # ------------------------------------------------------------------
    # Admin Console Queries & Management
    # ------------------------------------------------------------------

    def get_admin_overview(self) -> dict[str, Any]:
        try:
            users_count = self.db["users"].count_documents({})
            settings_count = self.db["student_settings"].count_documents({})
            active_ads_count = self.db["advertisements"].count_documents({"status": "active"})
            push_devices_count = self.db["devices"].count_documents(
                {"push_consent": True, "push_token": {"$ne": ""}}
            )
            analytics_docs = list(
                self.db["daily_analytics"].find({}, {"_id": 0}).sort("date", -1).limit(14)
            )
        except DatabaseUnavailableError:
            return {
                "configured": False,
                "usersCount": 0,
                "syncedSettingsCount": 0,
                "activeAdsCount": 0,
                "registeredPushDevicesCount": 0,
                "analytics": [],
            }
        except PyMongoError:
            return {
                "configured": False,
                "usersCount": 0,
                "syncedSettingsCount": 0,
                "activeAdsCount": 0,
                "registeredPushDevicesCount": 0,
                "analytics": [],
            }

        return {
            "configured": True,
            "usersCount": users_count,
            "syncedSettingsCount": settings_count,
            "activeAdsCount": active_ads_count,
            "registeredPushDevicesCount": push_devices_count,
            "analytics": [
                {
                    "date": str(d["date"]),
                    "platform": "android" if d.get("platform") == "android" else "web",
                    "activeUserEstimate": int(d.get("active_user_estimate", 0)),
                    "advertisementImpressions": int(d.get("advertisement_impressions", 0)),
                    "advertisementClicks": int(d.get("advertisement_clicks", 0)),
                }
                for d in analytics_docs
            ],
        }

    def list_users_for_admin(self, *, limit: int = 50, page: int = 1) -> list[dict[str, Any]]:
        safe_limit = max(1, min(100, int(limit)))
        safe_page = max(1, int(page))
        skip = (safe_page - 1) * safe_limit
        docs = list(
            self.db["users"]
            .find({}, {"_id": 0})
            .sort("last_active_at", -1)
            .skip(skip)
            .limit(safe_limit)
        )
        return [
            {
                "id": str(d["id"]),
                "opaqueIdentifierPrefix": f"{str(d['opaque_account_identifier'])[:12]}…",
                "createdAt": int(d.get("created_at", 0)),
                "lastActiveAt": int(d.get("last_active_at", 0)),
                "accountStatus": str(d.get("account_status", "active")),
            }
            for d in docs
        ]

    def update_user_status(self, *, user_id: str, status: str, admin_id: str) -> bool:
        if status not in ("active", "suspended", "deleted"):
            raise RepositoryValidationError("Invalid account status.")
        res = self.db["users"].update_one({"id": user_id}, {"$set": {"account_status": status}})
        if res.matched_count == 0:
            return False
        self.write_admin_audit_log(
            admin_id=admin_id,
            action=f"USER_STATUS_{status.upper()}",
            resource_type="user",
            resource_id=user_id,
        )
        return True

    def list_admin_audit_logs(self, *, page: int = 1, limit: int = 50) -> dict[str, Any]:
        safe_limit = max(1, min(100, int(limit)))
        safe_page = max(1, int(page))
        skip = (safe_page - 1) * safe_limit
        col = self.db["admin_audit_logs"]
        docs = list(col.find({}, {"_id": 0}).sort("created_at", -1).skip(skip).limit(safe_limit))
        total = col.count_documents({})
        return {
            "logs": [
                {
                    "id": str(d["id"]),
                    "adminId": str(d["admin_id"]),
                    "action": str(d["action"]),
                    "resourceType": str(d["resource_type"]),
                    "resourceId": str(d["resource_id"]),
                    "createdAt": int(d["created_at"]),
                }
                for d in docs
            ],
            "total": total,
        }

    def purge_expired_records(self) -> dict[str, int]:
        """Explicit retention helper supplementing Atlas TTL indexes."""
        now = _now_ms()
        notif_cutoff = now - 7 * 86_400_000
        read_cutoff = now - 90 * 86_400_000
        audit_cutoff = now - 180 * 86_400_000
        n_del = self.db["notifications"].delete_many({"expires_at": {"$lt": notif_cutoff}}).deleted_count
        r_del = self.db["notification_reads"].delete_many({"read_at": {"$lt": read_cutoff}}).deleted_count
        a_del = self.db["admin_audit_logs"].delete_many({"created_at": {"$lt": audit_cutoff}}).deleted_count
        return {
            "expiredNotificationsRemoved": int(n_del),
            "oldNotificationReadsRemoved": int(r_del),
            "oldAuditLogsRemoved": int(a_del),
        }

    def export_all_collections_snapshot(self) -> dict[str, list[dict[str, Any]]]:
        """Export non-sensitive V8 collections for backup / verification."""
        out: dict[str, list[dict[str, Any]]] = {}
        for name in COLLECTIONS:
            out[name] = list(self.db[name].find({}, {"_id": 0}))
        return out

    def ensure_schema(self, *, apply_validators: bool = True) -> dict[str, Any]:
        return ensure_collections_and_indexes(self.db, apply_validators=apply_validators)
