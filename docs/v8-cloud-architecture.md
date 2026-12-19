# KLAttendly V8 — Cloud Database, Admin Control Panel & Push Architecture

## 1. Database Architecture Diagram (Cloudflare D1)

```mermaid
erDiagram
    users ||--o| student_settings : "1:1 preferences"
    users ||--o{ notification_reads : "tracks read announcements"
    users ||--o{ devices : "manages push tokens"
    notifications ||--o{ notification_reads : "read receipts"

    users {
        TEXT id PK
        TEXT opaque_account_identifier UK "HMAC-SHA256(secret, studentId)"
        INTEGER created_at
        INTEGER last_active_at
        TEXT account_status "active | suspended | deleted"
    }

    student_settings {
        TEXT user_id PK,FK
        TEXT nickname
        TEXT theme "system | light | dark"
        INTEGER attendance_target
        TEXT academic_session_mode "auto | manual"
        TEXT selected_academic_year
        TEXT selected_semester
        TEXT programme_preference
        INTEGER show_cgpa
        TEXT notification_preferences "JSON"
        INTEGER settings_version "Optimistic lock"
        INTEGER updated_at
    }

    advertisements {
        TEXT id PK
        TEXT title
        TEXT description
        TEXT image_url
        TEXT destination_url "HTTPS validated"
        TEXT placement
        TEXT platform "web | android | all"
        INTEGER priority
        INTEGER start_at
        INTEGER end_at
        TEXT status "draft | active | paused | archived"
    }

    notifications {
        TEXT id PK
        TEXT title
        TEXT message
        TEXT category
        TEXT priority
        TEXT target_platform "web | android | all"
        INTEGER scheduled_at
        INTEGER expires_at
        TEXT status "draft | scheduled | published | cancelled"
        INTEGER created_at
    }

    notification_reads {
        TEXT user_id PK,FK
        TEXT notification_id PK,FK
        INTEGER read_at
    }

    devices {
        TEXT id PK
        TEXT user_id FK
        TEXT platform "android | web"
        TEXT app_version
        TEXT push_token
        INTEGER push_consent
        INTEGER last_active_at
    }

    feature_flags {
        TEXT feature_key PK
        INTEGER enabled
        TEXT configuration "JSON"
        INTEGER updated_at
    }

    daily_analytics {
        TEXT date PK "YYYY-MM-DD (IST)"
        TEXT platform PK "web | android"
        INTEGER active_user_estimate
        INTEGER advertisement_impressions
        INTEGER advertisement_clicks
    }

    admin_audit_logs {
        TEXT id PK
        TEXT admin_id
        TEXT action
        TEXT resource_type
        TEXT resource_id
        INTEGER created_at
    }
```

### Data Isolation & Privacy Rules

- **Zero sensitive academic/ERP records in D1**: University ERP passwords, session cookies, CAPTCHA data, CGPA/grades, internal marks, fee receipts, and full profile objects are **never** stored in Cloudflare D1 or R2.
- **Anonymized User IDs**: `opaque_account_identifier` is computed server-side via HMAC-SHA256 using `ERP_SESSION_SECRET` from a verified server session. Client-supplied identifiers are rejected/ignored.
- **Local-only security & device preferences**: Biometric offline lock (`offlineLockEnabled`) and Android high-refresh-rate mode (`performanceMode`) remain strictly in platform secure storage / `localStorage`.

---

## 2. Environment Configuration

### A. Cloudflare D1 & R2 Provisioning (Staging First)

1. Create separate D1 databases and R2 buckets:
   ```bash
   # Staging
   npx wrangler d1 create klattendly-db-staging
   npx wrangler r2 bucket create klattendly-ads-staging

   # Production (after staging validation)
   npx wrangler d1 create klattendly-db-production
   npx wrangler r2 bucket create klattendly-ads-production
   ```
2. Update `database_id` inside [wrangler.staging.jsonc](file:///c:/Users/shivanshu%20satyajeet/Desktop/ERP%20-%20KLATTENDLY/ERP/frontend/wrangler.staging.jsonc) and [wrangler.production.jsonc](file:///c:/Users/shivanshu%20satyajeet/Desktop/ERP%20-%20KLATTENDLY/ERP/frontend/wrangler.production.jsonc).

### B. Required Secrets (`wrangler secret put`)

- `ERP_SESSION_SECRET` — 64-hex AES-256-GCM key for student ERP sessions & HMAC opaque identifiers.
- `ADMIN_SESSION_SECRET` — **Separate** 64-hex AES-256-GCM key strictly for `/admin/*` sessions.
- `ADMIN_ACCOUNTS_JSON` — JSON array of pre-provisioned admins (`id`, `email`, `scrypt$salt$hash` password hash via `hashAdminPassword()`, and Base32 `totpSecret` for MFA). Never commit credentials or secrets to git.
- `FCM_SERVICE_ACCOUNT_JSON` *(optional)* — Firebase service account JSON for server-side FCM HTTP v1 notification dispatch. When omitted, the admin panel and Android client cleanly report **Pending FCM configuration** without distributing notifications.

---

## 3. Database Migration & Rollback Procedures

### Apply Migrations

```bash
# Staging
cd frontend
npx wrangler d1 migrations apply klattendly-db-staging --config wrangler.staging.jsonc --remote

# Production (only after staging smoke verification)
npx wrangler d1 migrations apply klattendly-db-production --config wrangler.production.jsonc --remote
```

### Export & Rollback

```bash
# 1. Always export a snapshot before rolling back
npx wrangler d1 export klattendly-db-staging --config wrangler.staging.jsonc --output backup-staging.sql

# 2. Execute controlled rollback SQL
npx wrangler d1 execute klattendly-db-staging --config wrangler.staging.jsonc --file migrations/rollback/0001_v8_initial.down.sql
```

---

## 4. Infrastructure Usage Projections (10,000 DAU / 3,000 Concurrent)

| Resource | Design Optimization | Estimated Daily Consumption |
|---|---|---|
| Cloudflare D1 Reads | `/api/feature-flags` (30s isolate TTL + CDN cache), `/api/ads` (60s TTL + CDN), `/api/announcements` (30s TTL + CDN), settings hydrated once on login | ~35,000–65,000 rows/day |
| Cloudflare D1 Writes | Debounced settings (`700ms`), batched `daily_analytics` (`10s` coalesce buffer), lazy auth/device upserts | ~12,000–25,000 rows/day |
| Cloudflare R2 Storage & Class B Reads | Validated PNG/JPEG/WEBP ad assets (`<= 2 MB`), `/api/ads/media/[key]` cached (`max-age=3600`) | < 50 MB stored, < 5,000 R2 reads/day |

---

## 5. Deployment & Release Gate Checklist

1. Deploy staging first via `wrangler.staging.jsonc` and verify `/api/feature-flags`, `/admin`, `/api/preferences`, and migration state.
2. Keep `hostel_outpass = false` and `advertisements = false` unless explicitly enabled by an MFA-verified administrator in `/admin/features`.
3. Never promote the Flutter `1.2.0 Beta` APK to `stable` (`/update.json`) until permanent Android release signing secrets (`ANDROID_KEYSTORE_BASE64`, etc.) and physical Android device validation pass.
