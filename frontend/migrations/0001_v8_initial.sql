-- KLAttendly V8 Initial Cloud Database Schema (Cloudflare D1 / SQLite)
-- Strictly excludes university ERP passwords, session cookies, CAPTCHA data,
-- marks, financial records, and full student profiles.

PRAGMA foreign_keys = ON;

-- A. Anonymized application user index (HMAC-SHA256 opaque identifier only)
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  opaque_account_identifier TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  last_active_at INTEGER NOT NULL,
  account_status TEXT NOT NULL DEFAULT 'active' CHECK (account_status IN ('active', 'suspended', 'deleted'))
);

CREATE INDEX IF NOT EXISTS idx_users_last_active ON users(last_active_at DESC);
CREATE INDEX IF NOT EXISTS idx_users_status ON users(account_status);

-- B. Synchronized low-sensitivity student preferences
CREATE TABLE IF NOT EXISTS student_settings (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  nickname TEXT NOT NULL DEFAULT '',
  theme TEXT NOT NULL DEFAULT 'system' CHECK (theme IN ('system', 'light', 'dark')),
  attendance_target INTEGER NOT NULL DEFAULT 75 CHECK (attendance_target BETWEEN 50 AND 99),
  academic_session_mode TEXT NOT NULL DEFAULT 'auto' CHECK (academic_session_mode IN ('auto', 'manual')),
  selected_academic_year TEXT NOT NULL DEFAULT '',
  selected_semester TEXT NOT NULL DEFAULT '',
  programme_preference TEXT NOT NULL DEFAULT '',
  show_cgpa INTEGER NOT NULL DEFAULT 0 CHECK (show_cgpa IN (0, 1)),
  notification_preferences TEXT NOT NULL DEFAULT '{}',
  settings_version INTEGER NOT NULL DEFAULT 1 CHECK (settings_version >= 1),
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_student_settings_updated ON student_settings(updated_at DESC);

-- C. Custom advertisements managed from Admin Control Panel
CREATE TABLE IF NOT EXISTS advertisements (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  image_url TEXT NOT NULL DEFAULT '',
  destination_url TEXT NOT NULL,
  placement TEXT NOT NULL CHECK (placement IN (
    'overview_banner',
    'attendance_card',
    'web_sidebar',
    'mobile_dashboard',
    'sponsored_announcement'
  )),
  platform TEXT NOT NULL CHECK (platform IN ('web', 'android', 'all')),
  priority INTEGER NOT NULL DEFAULT 0,
  start_at INTEGER NOT NULL,
  end_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'paused', 'archived')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CHECK (end_at >= start_at)
);

CREATE INDEX IF NOT EXISTS idx_ads_delivery
  ON advertisements(status, placement, platform, start_at, end_at, priority DESC);

-- D. Centralized administrator announcements & system notifications
CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN (
    'app_update',
    'maintenance',
    'service_announcement',
    'feature_announcement',
    'general_information'
  )),
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  target_platform TEXT NOT NULL DEFAULT 'all' CHECK (target_platform IN ('web', 'android', 'all')),
  scheduled_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'scheduled', 'published', 'cancelled')),
  created_at INTEGER NOT NULL,
  CHECK (expires_at >= scheduled_at)
);

CREATE INDEX IF NOT EXISTS idx_notifications_active
  ON notifications(status, target_platform, scheduled_at, expires_at);

-- E. Cross-device read state for centralized announcements
CREATE TABLE IF NOT EXISTS notification_reads (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  notification_id TEXT NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
  read_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, notification_id)
);

CREATE INDEX IF NOT EXISTS idx_notification_reads_notif
  ON notification_reads(notification_id);

-- F. Native Android push token & consent registrations (account-isolated)
CREATE TABLE IF NOT EXISTS devices (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  platform TEXT NOT NULL CHECK (platform IN ('android', 'web')),
  app_version TEXT NOT NULL DEFAULT '',
  push_token TEXT NOT NULL DEFAULT '',
  push_consent INTEGER NOT NULL DEFAULT 0 CHECK (push_consent IN (0, 1)),
  last_active_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_devices_user_platform ON devices(user_id, platform);
CREATE UNIQUE INDEX IF NOT EXISTS idx_devices_unique_token
  ON devices(platform, push_token)
  WHERE push_token <> '';

-- G. Remote administrative feature flags
CREATE TABLE IF NOT EXISTS feature_flags (
  feature_key TEXT PRIMARY KEY,
  enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
  configuration TEXT NOT NULL DEFAULT '{}',
  updated_at INTEGER NOT NULL
);

INSERT OR IGNORE INTO feature_flags (feature_key, enabled, configuration, updated_at) VALUES
  ('hostel_outpass', 0, '{"reason":"Temporarily disabled"}', strftime('%s','now') * 1000),
  ('internal_marks_beta', 1, '{"badge":"BETA"}', strftime('%s','now') * 1000),
  ('advertisements', 0, '{"maxPerPlacement":1}', strftime('%s','now') * 1000),
  ('admin_announcements', 1, '{}', strftime('%s','now') * 1000),
  ('cloud_settings_sync', 1, '{"debounceMs":700}', strftime('%s','now') * 1000),
  ('maintenance_mode', 0, '{"message":"Scheduled maintenance is in progress. Academic ERP features remain read-only where available."}', strftime('%s','now') * 1000);

-- H. Daily aggregate platform & advertisement analytics (zero PII / zero university IDs)
CREATE TABLE IF NOT EXISTS daily_analytics (
  date TEXT NOT NULL,
  platform TEXT NOT NULL CHECK (platform IN ('web', 'android')),
  active_user_estimate INTEGER NOT NULL DEFAULT 0 CHECK (active_user_estimate >= 0),
  advertisement_impressions INTEGER NOT NULL DEFAULT 0 CHECK (advertisement_impressions >= 0),
  advertisement_clicks INTEGER NOT NULL DEFAULT 0 CHECK (advertisement_clicks >= 0),
  PRIMARY KEY (date, platform)
);

CREATE INDEX IF NOT EXISTS idx_daily_analytics_date ON daily_analytics(date DESC);

-- I. Immutable administrator audit log
CREATE TABLE IF NOT EXISTS admin_audit_logs (
  id TEXT PRIMARY KEY,
  admin_id TEXT NOT NULL,
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_created ON admin_audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_resource ON admin_audit_logs(resource_type, resource_id);
