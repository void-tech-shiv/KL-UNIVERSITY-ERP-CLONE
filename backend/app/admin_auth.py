"""Administrator password (scrypt) and RFC 6238 TOTP MFA utilities (no hardcoded credentials)."""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import secrets
import struct
import time
from typing import Any
from urllib.parse import quote


def hash_admin_password(password: str, salt_hex: str | None = None) -> str:
    # Matches Node crypto.scryptSync(password, saltHexString, 32) byte-for-byte
    salt_str = salt_hex if salt_hex else secrets.token_bytes(16).hex()
    derived = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt_str.encode("utf-8"),
        n=16384,
        r=8,
        p=1,
        dklen=32,
    )
    return f"scrypt:{salt_str}:{derived.hex()}"


def verify_admin_password(password: str, stored_hash: str) -> bool:
    raw = str(stored_hash or "")
    sep = ":" if raw.startswith("scrypt:") else "$"
    parts = raw.split(sep)
    if len(parts) != 3 or parts[0] != "scrypt":
        return False
    _, salt_str, expected_hex = parts
    try:
        expected = bytes.fromhex(expected_hex)
    except ValueError:
        return False
    if not salt_str or len(expected) != 32:
        return False
    actual = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt_str.encode("utf-8"),
        n=16384,
        r=8,
        p=1,
        dklen=32,
    )
    return hmac.compare_digest(actual, expected)


def decode_base32(secret: str) -> bytes:
    cleaned = "".join(str(secret or "").upper().split()).rstrip("=")
    if not cleaned:
        return b""
    pad_len = (-len(cleaned)) % 8
    return base64.b32decode(cleaned + ("=" * pad_len), casefold=True)


def generate_totp_secret(length_bytes: int = 20) -> str:
    return base64.b32encode(secrets.token_bytes(length_bytes)).decode("ascii").rstrip("=")


def compute_totp_code(secret_base32: str, now_ms: int | None = None, step_seconds: int = 30) -> str:
    key = decode_base32(secret_base32)
    if not key:
        raise ValueError("Invalid TOTP Base32 secret.")
    ts = int((now_ms if now_ms is not None else int(time.time() * 1000)) // 1000)
    counter = ts // step_seconds
    msg = struct.pack(">Q", counter)
    digest = hmac.new(key, msg, hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    code_int = struct.unpack(">I", digest[offset : offset + 4])[0] & 0x7FFFFFFF
    return f"{code_int % 1_000_000:06d}"


def build_otpauth_uri(*, email: str, totp_secret: str, issuer: str = "KLAttendly Admin") -> str:
    label = quote(f"{issuer}:{email}")
    return f"otpauth://totp/{label}?secret={totp_secret}&issuer={quote(issuer)}&algorithm=SHA1&digits=6&period=30"


def load_configured_admin_accounts() -> list[dict[str, Any]]:
    raw = os.getenv("ADMIN_ACCOUNTS_JSON", "").strip()
    if not raw:
        return []
    try:
        decoded = (
            base64.b64decode(raw[7:].strip()).decode("utf-8")
            if raw.startswith("base64:")
            else raw
        )
        parsed = json.loads(decoded)
    except Exception:
        return []
    if not isinstance(parsed, list):
        return []
    out: list[dict[str, Any]] = []
    for item in parsed:
        if (
            isinstance(item, dict)
            and isinstance(item.get("id"), str)
            and isinstance(item.get("email"), str)
            and isinstance(item.get("passwordHash"), str)
            and isinstance(item.get("totpSecret"), str)
            and (item["passwordHash"].startswith("scrypt:") or item["passwordHash"].startswith("scrypt$"))
            and len(item["totpSecret"].strip()) >= 16
        ):
            out.append(
                {
                    "id": item["id"].strip(),
                    "email": item["email"].strip().lower(),
                    "passwordHash": item["passwordHash"].strip(),
                    "totpSecret": item["totpSecret"].strip(),
                }
            )
    return out
