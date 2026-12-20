"""Server-to-server authenticated MongoDB V8.1 repository API router."""
from __future__ import annotations

import hmac
import os
from typing import Any

from fastapi import APIRouter, Depends, Header, HTTPException, Query
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from .mongo_client import (
    AccountSuspendedError,
    ConflictError,
    DatabaseUnavailableError,
    RepositoryValidationError,
    ping_mongodb,
)
from .mongo_repository import MongoV8Repository

router = APIRouter(prefix="/internal/v8", tags=["v8-mongodb"])


def _expected_service_secret() -> str:
    return os.getenv("BACKEND_INTERNAL_SECRET", "").strip()


def require_service_auth(
    x_attendly_service_token: str | None = Header(default=None),
    authorization: str | None = Header(default=None),
) -> None:
    """Enforce strict server-to-server shared secret authentication."""
    expected = _expected_service_secret()
    if len(expected) < 16:
        raise HTTPException(
            status_code=503,
            detail="Backend internal service secret is not configured.",
        )

    supplied = (x_attendly_service_token or "").strip()
    if not supplied and authorization and authorization.lower().startswith("bearer "):
        supplied = authorization[7:].strip()

    if not supplied or not hmac.compare_digest(supplied, expected):
        raise HTTPException(
            status_code=401,
            detail="Unauthorized internal database service call.",
        )


def _repo() -> MongoV8Repository:
    return MongoV8Repository()


def _map_error(exc: Exception) -> HTTPException:
    if isinstance(exc, DatabaseUnavailableError):
        return HTTPException(status_code=503, detail=str(exc))
    if isinstance(exc, AccountSuspendedError):
        return HTTPException(status_code=403, detail=str(exc))
    if isinstance(exc, RepositoryValidationError):
        return HTTPException(status_code=400, detail=str(exc))
    return HTTPException(status_code=500, detail="Unexpected database error.")


class FeatureFlagUpdateBody(BaseModel):
    enabled: bool
    configuration: dict[str, Any] | None = None
    adminId: str = Field(min_length=1, max_length=64)


class NotificationReadBody(BaseModel):
    notificationId: str = Field(min_length=1, max_length=128)


class AdminPayloadBody(BaseModel):
    adminId: str = Field(min_length=1, max_length=64)
    data: dict[str, Any] = Field(default_factory=dict)


class AdminUserStatusBody(BaseModel):
    adminId: str = Field(min_length=1, max_length=64)
    status: str


class AuditLogBody(BaseModel):
    adminId: str = Field(min_length=1, max_length=64)
    action: str = Field(min_length=1, max_length=64)
    resourceType: str = Field(min_length=1, max_length=64)
    resourceId: str = Field(min_length=1, max_length=128)


class AnalyticsBatchBody(BaseModel):
    entries: list[dict[str, Any]] = Field(default_factory=list, max_length=64)


@router.get("/health", dependencies=[Depends(require_service_auth)])
def v8_mongo_health():
    return ping_mongodb()


@router.get("/feature-flags", dependencies=[Depends(require_service_auth)])
def v8_get_feature_flags():
    return _repo().get_feature_flags()


@router.put("/feature-flags/{key}", dependencies=[Depends(require_service_auth)])
def v8_put_feature_flag(key: str, body: FeatureFlagUpdateBody):
    try:
        return _repo().update_feature_flag(
            key=key,
            enabled=body.enabled,
            configuration=body.configuration,
            admin_id=body.adminId,
        )
    except Exception as exc:
        raise _map_error(exc) from None


@router.get("/users/{opaque_id}/preferences", dependencies=[Depends(require_service_auth)])
def v8_get_preferences(opaque_id: str):
    try:
        return _repo().get_student_settings(opaque_id)
    except Exception as exc:
        raise _map_error(exc) from None


@router.patch("/users/{opaque_id}/preferences", dependencies=[Depends(require_service_auth)])
def v8_patch_preferences(opaque_id: str, payload: dict[str, Any]):
    try:
        saved = _repo().patch_student_settings(opaque_id, payload)
        return {"ok": True, "settings": saved}
    except ConflictError as exc:
        return JSONResponse(
            status_code=409,
            content={
                "ok": False,
                "conflict": True,
                "code": "SETTINGS_VERSION_CONFLICT",
                "serverSettings": exc.server_settings,
            },
        )
    except Exception as exc:
        raise _map_error(exc) from None


@router.delete("/users/{opaque_id}/preferences", dependencies=[Depends(require_service_auth)])
def v8_delete_preferences(opaque_id: str):
    try:
        return _repo().delete_student_settings(opaque_id)
    except Exception as exc:
        raise _map_error(exc) from None


@router.get("/ads", dependencies=[Depends(require_service_auth)])
def v8_list_public_ads(
    platform: str = "web",
    placement: str | None = None,
    limit: int = Query(default=5, ge=1, le=10),
):
    return _repo().list_public_ads(platform=platform, placement=placement, limit=limit)


@router.get("/admin/ads", dependencies=[Depends(require_service_auth)])
def v8_list_admin_ads(page: int = Query(default=1, ge=1), limit: int = Query(default=25, ge=1, le=100)):
    try:
        return _repo().list_admin_ads(page=page, limit=limit)
    except Exception as exc:
        raise _map_error(exc) from None


@router.post("/admin/ads", dependencies=[Depends(require_service_auth)], status_code=201)
def v8_create_admin_ad(body: AdminPayloadBody):
    try:
        ad = _repo().create_advertisement(body.data, body.adminId)
        return {"ok": True, "ad": ad}
    except Exception as exc:
        raise _map_error(exc) from None


@router.patch("/admin/ads/{ad_id}", dependencies=[Depends(require_service_auth)])
def v8_update_admin_ad(ad_id: str, body: AdminPayloadBody):
    try:
        ad = _repo().update_advertisement(ad_id, body.data, body.adminId)
        if not ad:
            raise HTTPException(status_code=404, detail="Advertisement not found.")
        return {"ok": True, "ad": ad}
    except HTTPException:
        raise
    except Exception as exc:
        raise _map_error(exc) from None


@router.get("/announcements", dependencies=[Depends(require_service_auth)])
def v8_list_announcements(platform: str = "web"):
    return _repo().list_active_announcements(platform=platform)


@router.get("/users/{opaque_id}/notifications", dependencies=[Depends(require_service_auth)])
def v8_list_student_notifications(opaque_id: str, platform: str = "web"):
    try:
        return _repo().list_student_notifications_with_reads(opaque_id, platform=platform)
    except Exception as exc:
        raise _map_error(exc) from None


@router.post("/users/{opaque_id}/notifications/read", dependencies=[Depends(require_service_auth)])
def v8_mark_notification_read(opaque_id: str, body: NotificationReadBody):
    try:
        return _repo().mark_notification_read(opaque_id, body.notificationId)
    except Exception as exc:
        raise _map_error(exc) from None


@router.post("/users/{opaque_id}/notifications/read-all", dependencies=[Depends(require_service_auth)])
def v8_mark_all_notifications_read(opaque_id: str, platform: str = "web"):
    try:
        return _repo().mark_all_notifications_read(opaque_id, platform=platform)
    except Exception as exc:
        raise _map_error(exc) from None


@router.get("/admin/notifications", dependencies=[Depends(require_service_auth)])
def v8_list_admin_notifications(
    page: int = Query(default=1, ge=1),
    limit: int = Query(default=25, ge=1, le=100),
):
    try:
        return _repo().list_admin_notifications(page=page, limit=limit)
    except Exception as exc:
        raise _map_error(exc) from None


@router.post("/admin/notifications", dependencies=[Depends(require_service_auth)], status_code=201)
def v8_create_admin_notification(body: AdminPayloadBody):
    try:
        notif = _repo().create_admin_notification(body.data, body.adminId)
        return {"ok": True, "notification": notif}
    except Exception as exc:
        raise _map_error(exc) from None


@router.patch("/admin/notifications/{notif_id}", dependencies=[Depends(require_service_auth)])
def v8_update_admin_notification(notif_id: str, body: AdminPayloadBody):
    try:
        notif = _repo().update_admin_notification(notif_id, body.data, body.adminId)
        if not notif:
            raise HTTPException(status_code=404, detail="Notification not found.")
        return {"ok": True, "notification": notif}
    except HTTPException:
        raise
    except Exception as exc:
        raise _map_error(exc) from None


@router.post("/users/{opaque_id}/devices", dependencies=[Depends(require_service_auth)])
def v8_register_device(opaque_id: str, payload: dict[str, Any]):
    try:
        return _repo().register_device(opaque_id, payload)
    except Exception as exc:
        raise _map_error(exc) from None


@router.delete("/users/{opaque_id}/devices/{device_id}", dependencies=[Depends(require_service_auth)])
def v8_unregister_device(opaque_id: str, device_id: str):
    try:
        return _repo().unregister_device(opaque_id, device_id)
    except Exception as exc:
        raise _map_error(exc) from None


@router.get("/devices/android-tokens", dependencies=[Depends(require_service_auth)])
def v8_android_push_tokens():
    try:
        return {"tokens": _repo().list_android_push_tokens()}
    except Exception as exc:
        raise _map_error(exc) from None


@router.post("/analytics/batch", dependencies=[Depends(require_service_auth)])
def v8_flush_analytics(body: AnalyticsBatchBody):
    try:
        return _repo().flush_analytics_batch(body.entries)
    except Exception as exc:
        raise _map_error(exc) from None


@router.post("/admin/audit-logs", dependencies=[Depends(require_service_auth)], status_code=201)
def v8_write_audit_log(body: AuditLogBody):
    try:
        return _repo().write_admin_audit_log(
            admin_id=body.adminId,
            action=body.action,
            resource_type=body.resourceType,
            resource_id=body.resourceId,
        )
    except Exception as exc:
        raise _map_error(exc) from None


@router.get("/admin/overview", dependencies=[Depends(require_service_auth)])
def v8_admin_overview():
    return _repo().get_admin_overview()


@router.get("/admin/users", dependencies=[Depends(require_service_auth)])
def v8_admin_users(limit: int = Query(default=50, ge=1, le=100), page: int = Query(default=1, ge=1)):
    try:
        return {"users": _repo().list_users_for_admin(limit=limit, page=page)}
    except Exception as exc:
        raise _map_error(exc) from None


@router.patch("/admin/users/{user_id}", dependencies=[Depends(require_service_auth)])
def v8_update_admin_user_status(user_id: str, body: AdminUserStatusBody):
    try:
        ok = _repo().update_user_status(user_id=user_id, status=body.status, admin_id=body.adminId)
        if not ok:
            raise HTTPException(status_code=404, detail="User not found.")
        return {"ok": True}
    except HTTPException:
        raise
    except Exception as exc:
        raise _map_error(exc) from None


@router.get("/admin/audit-logs", dependencies=[Depends(require_service_auth)])
def v8_admin_audit_logs(page: int = Query(default=1, ge=1), limit: int = Query(default=50, ge=1, le=100)):
    try:
        return _repo().list_admin_audit_logs(page=page, limit=limit)
    except Exception as exc:
        raise _map_error(exc) from None
