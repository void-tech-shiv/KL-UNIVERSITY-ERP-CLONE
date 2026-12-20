# KLAttendly V8.1 — MongoDB Atlas, Admin Control Panel & Push Architecture

## 1. Architecture Overview

- **Website & Edge Proxy (Cloudflare Workers / Next.js `frontend/`)**: Hosts student web UI, `/admin/*` panel, existing ERP routes, short-TTL edge/isolate caches (`30s` flags/announcements, `60s` ads), `10s` analytics coalescing buffer, and **Cloudflare R2 (`ADS_R2`)** ad media hosting (`/api/ads/media/[key]`).
- **Database & Repository Service (FastAPI `backend/` + PyMongo + MongoDB Atlas)**: Replaces Cloudflare D1 as the primary V8 database via reusable pooled `MongoClient` connections, strict `$jsonSchema` validation, unique/compound indexes, and server-to-server authenticated `/internal/v8/*` endpoints (`X-Attendly-Service-Token`).

```mermaid
erDiagram
    users ||--o| student_settings : "1:1 preferences"
    users ||--o{ notification_reads : "tracks read announcements"
    users ||--o{ devices : "manages push tokens"
    notifications ||--o{ notification_reads : "read receipts"

    users {
        STRING id UK
        STRING opaque_account_identifier UK "HMAC-SHA256(secret, studentId)"
        LONG created_at
        LONG last_active_at
        STRING account_status "active | suspended | deleted"
    }

    student_settings {
        STRING user_id UK,FK
        STRING nickname
        STRING theme "system | light | dark"
        INT attendance_target
        STRING academic_session_mode "auto | manual"
        STRING selected_academic_year
        STRING selected_semester
        STRING programme_preference
        BOOL show_cgpa
        OBJECT notification_preferences
        INT settings_version "Optimistic CAS lock"
        LONG updated_at
    }

    advertisements {
        STRING id UK
        STRING title
        STRING description
        STRING image_url
        STRING destination_url "HTTPS validated"
        STRING placement
        STRING platform "web | android | all"
        INT priority
        LONG start_at
        LONG end_at
        STRING status "draft | active | paused | archived"
    }

    notifications {
        STRING id UK
        STRING title
        STRING message
        STRING category
        STRING priority
        STRING target_platform "web | android | all"
        LONG scheduled_at
        LONG expires_at
        STRING status "draft | scheduled | published | cancelled"
        LONG created_at
    }

    notification_reads {
        STRING user_id FK
        STRING notification_id FK
        LONG read_at
        DATE expire_after_dt "TTL 90d"
    }

    devices {
        STRING id UK
        STRING user_id FK
        STRING platform "android | web"
        STRING app_version
        STRING push_token
        BOOL push_consent
        LONG last_active_at
    }

    feature_flags {
        STRING feature_key UK
        BOOL enabled
        OBJECT configuration
        LONG updated_at
    }

    daily_analytics {
        STRING date "YYYY-MM-DD (IST)"
        STRING platform "web | android"
        INT active_user_estimate
        INT advertisement_impressions
        INT advertisement_clicks
    }

    admin_audit_logs {
        STRING id UK
        STRING admin_id
        STRING action
        STRING resource_type
        STRING resource_id
        LONG created_at
        DATE expire_after_dt "TTL 180d"
    }
```

### Data Isolation & Privacy Rules

- **Zero sensitive academic/ERP records in MongoDB or R2**: University ERP passwords, session cookies, CAPTCHA data, CGPA/grades, internal marks, fee receipts, and full profile objects are **never** persisted.
- **Anonymized User IDs**: `opaque_account_identifier` is derived server-side via HMAC-SHA256 using `ERP_SESSION_SECRET`. Client-supplied student IDs or admin IDs are rejected.
- **Local-only device preferences**: Biometric offline lock (`offlineLockEnabled`) and Android high-refresh-rate mode (`performanceMode`) remain strictly in platform secure storage / `localStorage`.

---

## 2. MongoDB Atlas Setup (Staging First)

1. Create a **MongoDB Atlas** cluster (M0/Flex for staging, dedicated M10+ with automated backups for production) in a low-latency region (`ap-south-1` Mumbai).
2. Create a least-privilege database user scoped **only** to `readWrite` on `klattendly_staging` (staging) and `klattendly` (production). Never grant cluster-admin roles to the runtime user.
3. Configure **Network Access** IP allowlist or VPC peering for the FastAPI backend host. Always keep TLS enabled (`mongodb+srv://...` enforces TLS automatically).
4. Create **Cloudflare R2** buckets for advertisement image assets (`ADS_R2` in [wrangler.staging.jsonc](file:///c:/Users/shivanshu%20satyajeet/Desktop/ERP%20-%20KLATTENDLY/ERP/frontend/wrangler.staging.jsonc) and [wrangler.production.jsonc](file:///c:/Users/shivanshu%20satyajeet/Desktop/ERP%20-%20KLATTENDLY/ERP/frontend/wrangler.production.jsonc)):
   ```bash
   npx wrangler r2 bucket create klattendly-ads-staging
   npx wrangler r2 bucket create klattendly-ads-production
   ```

---

## 3. Environment Secrets & Admin Account Provisioning

### A. Backend (`backend/` FastAPI Service)

Set in secret manager / deployment environment (never commit secrets):

- `MONGODB_URI` — MongoDB Atlas SRV connection string (`mongodb+srv://...`).
- `MONGODB_DATABASE` — `klattendly_staging` (staging) or `klattendly` (production).
- `BACKEND_INTERNAL_SECRET` — High-entropy server-to-server token shared only with Next.js / Cloudflare Workers (`X-Attendly-Service-Token`).
- `ERP_SESSION_SECRET` — 64-hex key matching frontend for opaque identifier HMAC derivation.
- `ADMIN_SESSION_SECRET` — 64-hex key isolated from student sessions.
- `ADMIN_ACCOUNTS_JSON` — JSON array of pre-provisioned MFA-protected admins.

Generate an administrator account entry offline using:

```bash
cd backend
python scripts/provision_admin.py --id admin-1 --email ops@example.com
```

### B. Frontend (`frontend/` Cloudflare Workers)

- `API_BACKEND_URL` — HTTPS base URL of the deployed FastAPI backend service.
- `BACKEND_INTERNAL_SECRET` — Matching shared server-to-server secret.
- `ERP_SESSION_SECRET`, `ADMIN_SESSION_SECRET`, `ADMIN_ACCOUNTS_JSON`.
- `FCM_SERVICE_ACCOUNT_JSON` *(optional)* — Omit until owner authorizes live Android FCM notifications.

---

## 4. Collection & Index Initialization, Health Checks & Rollback

### Initialize MongoDB Collections, `$jsonSchema` Validators, and Indexes

```bash
cd backend
python scripts/init_mongodb.py
python scripts/init_mongodb.py --verify-only
```

### Backend Health Check

- Public health endpoint: `GET /api/health` -> returns `{"status": "ok", "database": {"engine": "mongodb", "connected": true, "latencyMs": ...}}` without leaking URIs or secrets.
- Protected repository health check: `GET /internal/v8/health` (requires `X-Attendly-Service-Token`).

### D1 Migration & Rollback Procedures

No live Cloudflare D1 database was provisioned prior to V8.1 (`wrangler.*.jsonc` contained placeholder IDs), so clean MongoDB deployments initialize directly via `init_mongodb.py`. If an exported D1 JSON snapshot exists:

```bash
cd backend
# Dry-run & backup snapshot before migration
python scripts/migrate_d1_to_mongodb.py --source d1_export.json --backup-out pre_v8_1_backup.json --dry-run

# Apply idempotent migration
python scripts/migrate_d1_to_mongodb.py --source d1_export.json --backup-out pre_v8_1_backup.json

# Controlled rollback if needed
python scripts/migrate_d1_to_mongodb.py --rollback-from pre_v8_1_backup.json
```

---

## 5. Scalability Benchmark & Resource Expectations (3,000 Concurrent / 10,000 DAU)

- **Connection Pooling**: Reusable process-wide PyMongo `MongoClient` singleton (`maxPoolSize=50`, `minPoolSize=5`, `serverSelectionTimeoutMS=4000`, `retryWrites=true`, `w="majority"`).
- **Edge Caching & Coalescing**:
  - Edge/isolate TTL cache: `/api/feature-flags` (`30s`), `/api/announcements` (`30s`), `/api/ads` (`60s`).
  - Settings sync debounced (`700ms` client-side) + atomic CAS `settings_version` check.
  - Ad analytics coalesced in `10s` batches using MongoDB atomic `$inc` bulk upserts (`daily_analytics`).
- **Website Continuity**: During MongoDB maintenance or outages, public reads (`/api/feature-flags`, `/api/ads`, `/api/announcements`) fail safely to conservative defaults (`hostel_outpass=false`, `advertisements=false`, `maintenance_mode=false`), keeping academic ERP attendance, timetable, CGPA, exam seating, and payments fully operational.

---

## 6. Deployment & Release Gate Checklist

1. Deploy FastAPI backend (`backend/Dockerfile`) to staging and run `python scripts/init_mongodb.py --verify-only`.
2. Deploy Cloudflare Worker staging via `wrangler.staging.jsonc` and verify `GET /api/feature-flags`, `/admin`, `/api/preferences` (`401` unauthenticated), and `/api/health`.
3. Keep `hostel_outpass = false` and `advertisements = false` until explicitly toggled via MFA-authenticated `/admin/features`.
4. Never promote Flutter `1.2.0 Beta` APKs to `stable` (`/update.json`) until permanent signing secrets and physical Android validation pass.
