"""Reusable PyMongo connection pool and health management for KLAttendly V8.1."""
from __future__ import annotations

import os
import threading
import time
from typing import Any

from pymongo import MongoClient
from pymongo.database import Database
from pymongo.errors import PyMongoError


class DatabaseUnavailableError(RuntimeError):
    """Raised when MongoDB is not configured or temporarily unreachable."""

    status_code = 503
    code = "MONGODB_UNAVAILABLE"


class ConflictError(RuntimeError):
    """Raised when optimistic concurrency version check fails."""

    def __init__(self, server_settings: dict[str, Any]):
        super().__init__("Newer cloud settings already exist from another device.")
        self.server_settings = server_settings


class AccountSuspendedError(PermissionError):
    """Raised when a student cloud account is marked suspended."""


class RepositoryValidationError(ValueError):
    """Raised when input validation fails."""


_lock = threading.Lock()
_client: MongoClient | None = None
_client_uri: str = ""
_test_db: Any = None
_indexes_initialized_for: str | None = None


def _env_int(name: str, default: int, minimum: int, maximum: int) -> int:
    raw = os.getenv(name, "").strip()
    if not raw:
        return default
    try:
        val = int(raw)
        return max(minimum, min(maximum, val))
    except ValueError:
        return default


def get_database_name() -> str:
    env = os.getenv("APP_ENV", "development").strip().lower()
    default_db = "klattendly" if env == "production" else "klattendly_staging"
    name = os.getenv("MONGODB_DATABASE", default_db).strip()
    return name or default_db


def is_mongodb_configured() -> bool:
    if _test_db is not None:
        return True
    uri = os.getenv("MONGODB_URI", "").strip()
    return uri.startswith(("mongodb://", "mongodb+srv://"))


def inject_database_for_test(db: Any | None) -> None:
    """Inject an isolated test database (e.g. mongomock) for unit tests."""
    global _test_db, _indexes_initialized_for
    with _lock:
        _test_db = db
        _indexes_initialized_for = None


def close_mongo_client() -> None:
    """Close cached pooled MongoClient cleanly (used during app shutdown or test teardown)."""
    global _client, _client_uri, _indexes_initialized_for
    with _lock:
        if _client is not None:
            try:
                _client.close()
            except Exception:
                pass
        _client = None
        _client_uri = ""
        _indexes_initialized_for = None


def get_mongo_client() -> MongoClient | None:
    """Return process-wide pooled PyMongo MongoClient singleton."""
    global _client, _client_uri
    uri = os.getenv("MONGODB_URI", "").strip()
    if not uri.startswith(("mongodb://", "mongodb+srv://")):
        return None

    with _lock:
        if _client is not None and _client_uri == uri:
            return _client
        if _client is not None:
            try:
                _client.close()
            except Exception:
                pass
        max_pool = _env_int("MONGODB_MAX_POOL_SIZE", 50, 5, 200)
        min_pool = min(max_pool, _env_int("MONGODB_MIN_POOL_SIZE", 5, 0, 50))
        sel_timeout = _env_int("MONGODB_SERVER_SELECTION_TIMEOUT_MS", 4000, 500, 30000)
        conn_timeout = _env_int("MONGODB_CONNECT_TIMEOUT_MS", 4000, 500, 30000)
        sock_timeout = _env_int("MONGODB_SOCKET_TIMEOUT_MS", 5000, 500, 30000)

        kwargs: dict[str, Any] = {
            "maxPoolSize": max_pool,
            "minPoolSize": min_pool,
            "serverSelectionTimeoutMS": sel_timeout,
            "connectTimeoutMS": conn_timeout,
            "socketTimeoutMS": sock_timeout,
            "retryWrites": True,
            "w": "majority",
            "appname": "klattendly-v8-backend",
            "tz_aware": False,
        }
        # Enforce TLS automatically for Atlas SRV or when explicitly requested
        if uri.startswith("mongodb+srv://") or os.getenv("MONGODB_TLS", "").strip() == "1":
            kwargs["tls"] = True

        _client = MongoClient(uri, **kwargs)
        _client_uri = uri
        return _client


def get_mongo_db(*, ensure_schema: bool = True) -> Database | Any:
    """Return active MongoDB Database handle using the shared connection pool."""
    global _indexes_initialized_for

    if _test_db is not None:
        db = _test_db
        key = f"test:{id(db)}"
        if ensure_schema and _indexes_initialized_for != key:
            from .mongo_schema import ensure_collections_and_indexes

            with _lock:
                if _indexes_initialized_for != key:
                    ensure_collections_and_indexes(db, apply_validators=False)
                    _indexes_initialized_for = key
        return db

    client = get_mongo_client()
    if client is None:
        raise DatabaseUnavailableError("MongoDB Atlas is not configured (missing MONGODB_URI).")

    db_name = get_database_name()
    db = client[db_name]
    key = f"live:{db_name}:{id(client)}"
    if ensure_schema and _indexes_initialized_for != key:
        from .mongo_schema import ensure_collections_and_indexes

        with _lock:
            if _indexes_initialized_for != key:
                try:
                    ensure_collections_and_indexes(db, apply_validators=True)
                    _indexes_initialized_for = key
                except PyMongoError as exc:
                    raise DatabaseUnavailableError("Unable to initialize MongoDB collections.") from exc
    return db


def ping_mongodb() -> dict[str, Any]:
    """Check MongoDB reachability, pool configuration, and latency without leaking secrets."""
    db_name = get_database_name()
    max_pool = _env_int("MONGODB_MAX_POOL_SIZE", 50, 5, 200)
    min_pool = min(max_pool, _env_int("MONGODB_MIN_POOL_SIZE", 5, 0, 50))

    if _test_db is not None:
        t0 = time.perf_counter()
        _test_db["feature_flags"].count_documents({})
        ms = round((time.perf_counter() - t0) * 1000, 2)
        return {
            "engine": "mongodb",
            "configured": True,
            "connected": True,
            "mode": "test",
            "database": getattr(_test_db, "name", db_name),
            "latencyMs": ms,
            "poolMaxSize": max_pool,
            "poolMinSize": min_pool,
        }

    client = get_mongo_client()
    if client is None:
        return {
            "engine": "mongodb",
            "configured": False,
            "connected": False,
            "mode": "unconfigured",
            "database": db_name,
            "latencyMs": None,
            "poolMaxSize": max_pool,
            "poolMinSize": min_pool,
        }

    t0 = time.perf_counter()
    try:
        client.admin.command("ping")
        ms = round((time.perf_counter() - t0) * 1000, 2)
        return {
            "engine": "mongodb",
            "configured": True,
            "connected": True,
            "mode": "atlas" if _client_uri.startswith("mongodb+srv://") else "mongodb",
            "database": db_name,
            "latencyMs": ms,
            "poolMaxSize": max_pool,
            "poolMinSize": min_pool,
        }
    except Exception:
        ms = round((time.perf_counter() - t0) * 1000, 2)
        return {
            "engine": "mongodb",
            "configured": True,
            "connected": False,
            "mode": "unavailable",
            "database": db_name,
            "latencyMs": ms,
            "poolMaxSize": max_pool,
            "poolMinSize": min_pool,
        }
