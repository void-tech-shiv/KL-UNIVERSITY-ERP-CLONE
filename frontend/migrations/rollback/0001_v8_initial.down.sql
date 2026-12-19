-- Rollback script for 0001_v8_initial.sql
-- Drops V8 tables in dependency order. Take a D1 export snapshot before running in production.

PRAGMA foreign_keys = OFF;

DROP TABLE IF EXISTS admin_audit_logs;
DROP TABLE IF EXISTS daily_analytics;
DROP TABLE IF EXISTS feature_flags;
DROP TABLE IF EXISTS devices;
DROP TABLE IF EXISTS notification_reads;
DROP TABLE IF EXISTS notifications;
DROP TABLE IF EXISTS advertisements;
DROP TABLE IF EXISTS student_settings;
DROP TABLE IF EXISTS users;

PRAGMA foreign_keys = ON;
