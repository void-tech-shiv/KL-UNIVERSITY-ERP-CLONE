"""Initialize MongoDB Atlas collections, $jsonSchema validators, indexes, and default feature flags."""
from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.mongo_client import close_mongo_client, get_mongo_db, ping_mongodb
from app.mongo_schema import build_index_definitions


def main() -> int:
    parser = argparse.ArgumentParser(description="Initialize KLAttendly V8.1 MongoDB collections & indexes.")
    parser.add_argument("--verify-only", action="store_true", help="Only verify connectivity & inspect index counts.")
    parser.add_argument("--audit-retention-days", type=int, default=180)
    parser.add_argument("--read-retention-days", type=int, default=90)
    args = parser.parse_args()

    if not os.getenv("MONGODB_URI", "").strip():
        print(json.dumps({"ok": False, "error": "MONGODB_URI environment variable is not set."}, indent=2))
        return 2

    health = ping_mongodb()
    if not health.get("connected"):
        print(json.dumps({"ok": False, "health": health, "error": "Unable to ping MongoDB cluster."}, indent=2))
        return 1

    try:
        db = get_mongo_db(ensure_schema=not args.verify_only)
        if args.verify_only:
            index_summary = {col: len(list(db[col].list_indexes())) for col in build_index_definitions().keys()}
            flags = {
                doc["feature_key"]: bool(doc.get("enabled"))
                for doc in db["feature_flags"].find({}, {"_id": 0, "feature_key": 1, "enabled": 1})
            }
            print(json.dumps({"ok": True, "health": health, "indexes": index_summary, "flags": flags}, indent=2))
        else:
            from app.mongo_schema import ensure_collections_and_indexes

            summary = ensure_collections_and_indexes(
                db,
                apply_validators=True,
                audit_retention_days=args.audit_retention_days,
                read_retention_days=args.read_retention_days,
            )
            print(json.dumps({"ok": True, "health": health, "initialized": summary}, indent=2))
        return 0
    finally:
        close_mongo_client()


if __name__ == "__main__":
    raise SystemExit(main())
