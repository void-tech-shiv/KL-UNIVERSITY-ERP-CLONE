"""Generate a hashed password & TOTP MFA entry for ADMIN_ACCOUNTS_JSON (never stores secrets in git)."""
from __future__ import annotations

import argparse
import getpass
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.admin_auth import build_otpauth_uri, generate_totp_secret, hash_admin_password


def main() -> int:
    parser = argparse.ArgumentParser(description="Provision an encrypted admin account JSON entry.")
    parser.add_argument("--id", required=True, help="Admin identifier (e.g. admin-1)")
    parser.add_argument("--email", required=True, help="Administrator email")
    parser.add_argument("--password", help="Password (omit to prompt interactively)")
    args = parser.parse_args()

    password = args.password if args.password is not None else getpass.getpass("Admin password (min 12 chars): ")
    if len(password) < 12:
        print("Error: Admin password must be at least 12 characters.", file=sys.stderr)
        return 2

    pw_hash = hash_admin_password(password)
    totp_secret = generate_totp_secret()
    uri = build_otpauth_uri(email=args.email.strip().lower(), totp_secret=totp_secret)

    entry = {
        "id": args.id.strip(),
        "email": args.email.strip().lower(),
        "passwordHash": pw_hash,
        "totpSecret": totp_secret,
    }

    print("=== Paste this single line directly into frontend/.env.local & backend/.env ===")
    print("ADMIN_ACCOUNTS_JSON=" + json.dumps([entry], separators=(",", ":")))
    print("\n=== Pretty JSON (for secret managers / Cloudflare) ===")
    print(json.dumps([entry], indent=2))
    print("\n=== Scan or import this URI in your Authenticator App ===")
    print(uri)
    print(f"\n=== Manual Authenticator Key (Base32) ===\n{totp_secret}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
