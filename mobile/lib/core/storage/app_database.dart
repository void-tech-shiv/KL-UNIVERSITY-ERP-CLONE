import 'dart:convert';
import 'dart:io';

import 'package:drift/drift.dart';
import 'package:drift/native.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';

import 'offline_cipher.dart';
import 'secure_store.dart';

class StoredNotificationItem {
  const StoredNotificationItem({
    required this.id,
    required this.studentId,
    required this.category,
    required this.title,
    required this.body,
    required this.targetView,
    required this.createdAtMs,
    required this.isRead,
  });

  final String id;
  final String studentId;
  final String category;
  final String title;
  final String body;
  final String targetView;
  final int createdAtMs;
  final bool isRead;

  StoredNotificationItem copyWith({bool? isRead}) => StoredNotificationItem(
        id: id,
        studentId: studentId,
        category: category,
        title: title,
        body: body,
        targetView: targetView,
        createdAtMs: createdAtMs,
        isRead: isRead ?? this.isRead,
      );
}

/// Drift-backed SQLite database for eligible offline academic snapshots and notification history.
/// All persisted payloads are encrypted at rest with AES-256-GCM (keyed via [SecureStore]).
/// Sensitive financial modules (`payments`, `fee_structure`) are strictly blocked from persistence.
class AppDatabase extends GeneratedDatabase {
  AppDatabase([QueryExecutor? executor, OfflineCipher? cipher])
      : _cipher = cipher ??
            OfflineCipher(SecureStore(backend: InMemorySecureStorageBackend())),
        super(executor ?? _openConnection());

  final OfflineCipher _cipher;

  @override
  int get schemaVersion => 1;

  @override
  Iterable<TableInfo<Table, dynamic>> get allTables => const [];

  @override
  MigrationStrategy get migration => MigrationStrategy(
        onCreate: (m) async {
          await customStatement('''
            CREATE TABLE IF NOT EXISTS academic_cache_entries (
              student_id TEXT NOT NULL,
              module_key TEXT NOT NULL,
              payload_json TEXT NOT NULL,
              synced_at_ms INTEGER NOT NULL,
              PRIMARY KEY (student_id, module_key)
            )
          ''');
          await customStatement('''
            CREATE TABLE IF NOT EXISTS notification_history_entries (
              id TEXT NOT NULL,
              student_id TEXT NOT NULL,
              category TEXT NOT NULL,
              title TEXT NOT NULL,
              body TEXT NOT NULL,
              target_view TEXT NOT NULL,
              created_at_ms INTEGER NOT NULL,
              is_read INTEGER NOT NULL DEFAULT 0,
              PRIMARY KEY (student_id, id)
            )
          ''');
          await customStatement(
            'CREATE INDEX IF NOT EXISTS idx_notif_student_time '
            'ON notification_history_entries (student_id, created_at_ms DESC)',
          );
        },
      );

  static const Set<String> forbiddenFinancialKeys = {
    'payments',
    'fee_payments',
    'fee_structure',
  };

  static bool isFinancialKey(String moduleKey) {
    final lower = moduleKey.trim().toLowerCase();
    return forbiddenFinancialKeys.contains(lower) ||
        lower.startsWith('payments:') ||
        lower.contains('fee_structure') ||
        lower.contains('fee-structure');
  }

  Future<void> upsertAcademicRecord({
    required String studentId,
    required String moduleKey,
    required Map<String, dynamic> payload,
    required int syncedAtMs,
  }) async {
    if (studentId.isEmpty || isFinancialKey(moduleKey)) {
      return;
    }
    final ciphertext = await _cipher.encryptString(
      jsonEncode(payload),
      aad: 'academic::$studentId::$moduleKey',
    );
    await customInsert(
      'INSERT OR REPLACE INTO academic_cache_entries '
      '(student_id, module_key, payload_json, synced_at_ms) VALUES (?, ?, ?, ?)',
      variables: [
        Variable.withString(studentId),
        Variable.withString(moduleKey),
        Variable.withString(ciphertext),
        Variable.withInt(syncedAtMs),
      ],
    );
  }

  Future<({Map<String, dynamic> payload, int syncedAtMs})?> readAcademicRecord(
    String studentId,
    String moduleKey,
  ) async {
    if (studentId.isEmpty || isFinancialKey(moduleKey)) {
      return null;
    }
    final rows = await customSelect(
      'SELECT payload_json, synced_at_ms FROM academic_cache_entries '
      'WHERE student_id = ? AND module_key = ? LIMIT 1',
      variables: [
        Variable.withString(studentId),
        Variable.withString(moduleKey),
      ],
    ).get();
    if (rows.isEmpty) return null;
    final row = rows.first;
    final decrypted = await _cipher.decryptString(
      row.read<String>('payload_json'),
      aad: 'academic::$studentId::$moduleKey',
    );
    if (decrypted == null) return null;
    try {
      final decoded = jsonDecode(decrypted);
      if (decoded is Map<String, dynamic>) {
        return (payload: decoded, syncedAtMs: row.read<int>('synced_at_ms'));
      }
      return null;
    } catch (_) {
      return null;
    }
  }

  Future<int> countCachedModules(String studentId) async {
    if (studentId.isEmpty) return 0;
    final rows = await customSelect(
      'SELECT COUNT(*) AS cnt FROM academic_cache_entries WHERE student_id = ?',
      variables: [Variable.withString(studentId)],
    ).get();
    return rows.isEmpty ? 0 : rows.first.read<int>('cnt');
  }

  Future<List<StoredNotificationItem>> listNotifications(String studentId) async {
    if (studentId.isEmpty) return const [];
    final rows = await customSelect(
      'SELECT id, student_id, category, title, body, target_view, created_at_ms, is_read '
      'FROM notification_history_entries WHERE student_id = ? '
      'ORDER BY created_at_ms DESC LIMIT 80',
      variables: [Variable.withString(studentId)],
    ).get();

    final out = <StoredNotificationItem>[];
    for (final r in rows) {
      final id = r.read<String>('id');
      final sid = r.read<String>('student_id');
      final decryptedJson = await _cipher.decryptString(
        r.read<String>('body'),
        aad: 'notif::$sid::$id',
      );
      if (decryptedJson == null) continue;
      try {
        final decoded = jsonDecode(decryptedJson);
        if (decoded is! Map<String, dynamic>) continue;
        out.add(StoredNotificationItem(
          id: id,
          studentId: sid,
          category: r.read<String>('category'),
          title: decoded['title']?.toString() ?? '',
          body: decoded['body']?.toString() ?? '',
          targetView: r.read<String>('target_view'),
          createdAtMs: r.read<int>('created_at_ms'),
          isRead: r.read<int>('is_read') == 1,
        ));
      } catch (_) {
        // Ignore undecryptable records cleanly.
      }
    }
    return out;
  }

  Future<void> insertNotification(StoredNotificationItem item) async {
    final sealedPayload = await _cipher.encryptString(
      jsonEncode({'title': item.title, 'body': item.body}),
      aad: 'notif::${item.studentId}::${item.id}',
    );
    await customInsert(
      'INSERT OR REPLACE INTO notification_history_entries '
      '(id, student_id, category, title, body, target_view, created_at_ms, is_read) '
      'VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      variables: [
        Variable.withString(item.id),
        Variable.withString(item.studentId),
        Variable.withString(item.category),
        Variable.withString('[encrypted]'),
        Variable.withString(sealedPayload),
        Variable.withString(item.targetView),
        Variable.withInt(item.createdAtMs),
        Variable.withInt(item.isRead ? 1 : 0),
      ],
    );
  }

  Future<void> markNotificationRead(String studentId, String id) async {
    await customUpdate(
      'UPDATE notification_history_entries SET is_read = 1 WHERE student_id = ? AND id = ?',
      variables: [Variable.withString(studentId), Variable.withString(id)],
    );
  }

  Future<void> markAllNotificationsRead(String studentId) async {
    await customUpdate(
      'UPDATE notification_history_entries SET is_read = 1 WHERE student_id = ?',
      variables: [Variable.withString(studentId)],
    );
  }

  Future<void> deleteNotification(String studentId, String id) async {
    await customUpdate(
      'DELETE FROM notification_history_entries WHERE student_id = ? AND id = ?',
      variables: [Variable.withString(studentId), Variable.withString(id)],
    );
  }

  Future<void> clearNotifications(String studentId) async {
    await customUpdate(
      'DELETE FROM notification_history_entries WHERE student_id = ?',
      variables: [Variable.withString(studentId)],
    );
  }

  Future<void> clearStudentAcademicCache(String studentId) async {
    if (studentId.isEmpty) return;
    await customUpdate(
      'DELETE FROM academic_cache_entries WHERE student_id = ?',
      variables: [Variable.withString(studentId)],
    );
  }

  Future<void> clearAllOnLogout(String studentId) async {
    await clearStudentAcademicCache(studentId);
    await clearNotifications(studentId);
    await _cipher.clearCachedKey();
  }
}

LazyDatabase _openConnection() {
  return LazyDatabase(() async {
    final dir = await getApplicationDocumentsDirectory();
    final file = File(p.join(dir.path, 'klattendly_offline_v1.sqlite'));
    return NativeDatabase.createInBackground(file);
  });
}
