import 'dart:async';

enum CacheModule {
  profile(Duration(minutes: 30), persistable: true),
  courses(Duration(minutes: 30), persistable: true),
  timetable(Duration(minutes: 15), persistable: true),
  timetableTerms(Duration(minutes: 30), persistable: true),
  cgpa(Duration(minutes: 15), persistable: true),
  attendance(Duration(minutes: 5), persistable: true),
  attendanceRegister(Duration(minutes: 2), persistable: true),
  terms(Duration(minutes: 30), persistable: true),
  seating(Duration(minutes: 5), persistable: true),
  internalMarks(Duration(minutes: 10), persistable: true),
  internalMarksDetail(Duration(minutes: 20), persistable: true),
  handouts(Duration(minutes: 30), persistable: true),
  handoutDetail(Duration(minutes: 60), persistable: true),
  discipline(Duration(minutes: 5), persistable: true),
  feePayments(Duration(minutes: 3), persistable: true),
  feeStructure(Duration(minutes: 3), persistable: true),
  notifications(Duration(minutes: 5), persistable: true),
  outpass(Duration(minutes: 3), persistable: false);

  const CacheModule(this.freshness, {required this.persistable});
  final Duration freshness;
  final bool persistable;
}

class CacheEntry<T> {
  const CacheEntry({
    required this.data,
    required this.syncedAtMs,
    required this.fromOfflineCache,
  });

  final T data;
  final int syncedAtMs;
  final bool fromOfflineCache;

  bool isFresh(CacheModule module, [int? nowMs]) {
    final now = nowMs ?? DateTime.now().millisecondsSinceEpoch;
    return !fromOfflineCache && (now - syncedAtMs) <= module.freshness.inMilliseconds;
  }
}

/// Bounded session-scoped in-memory cache with in-flight request deduplication
/// isolated strictly by authenticated student ID.
class SessionMemoryCache {
  SessionMemoryCache({this.maxEntries = 48});

  final int maxEntries;
  final Map<String, CacheEntry<dynamic>> _entries = {};
  final Map<String, Future<dynamic>> _inFlight = {};
  String? _ownerStudentId;

  String _scopedKey(String studentId, String key) => '$studentId::$key';

  void ensureOwner(String studentId) {
    if (_ownerStudentId != null && _ownerStudentId != studentId) {
      clearAll();
    }
    _ownerStudentId = studentId;
  }

  CacheEntry<T>? get<T>(String studentId, String key) {
    ensureOwner(studentId);
    final raw = _entries[_scopedKey(studentId, key)];
    if (raw == null) return null;
    if (raw.data is! T) return null;
    return CacheEntry<T>(
      data: raw.data as T,
      syncedAtMs: raw.syncedAtMs,
      fromOfflineCache: raw.fromOfflineCache,
    );
  }

  void put<T>(
    String studentId,
    String key,
    T data, {
    bool fromOfflineCache = false,
    int? syncedAtMs,
  }) {
    ensureOwner(studentId);
    final fullKey = _scopedKey(studentId, key);
    if (_entries.length >= maxEntries && !_entries.containsKey(fullKey)) {
      _entries.remove(_entries.keys.first);
    }
    _entries.remove(fullKey);
    _entries[fullKey] = CacheEntry<T>(
      data: data,
      syncedAtMs: syncedAtMs ?? DateTime.now().millisecondsSinceEpoch,
      fromOfflineCache: fromOfflineCache,
    );
  }

  /// Deduplicates identical concurrent requests within the active session.
  /// When [bypassExisting] is true (e.g. deliberate forceRefresh after cancelling
  /// a prior token), starts a fresh tracked call instead of awaiting the cancelled one.
  Future<T> dedupe<T>(
    String studentId,
    String key,
    Future<T> Function() loader, {
    bool bypassExisting = false,
  }) {
    ensureOwner(studentId);
    final fullKey = _scopedKey(studentId, key);
    if (!bypassExisting) {
      final existing = _inFlight[fullKey];
      if (existing != null) {
        return existing as Future<T>;
      }
    }
    final completer = Completer<T>();
    _inFlight[fullKey] = completer.future;
    loader().then(
      (value) {
        if (identical(_inFlight[fullKey], completer.future)) {
          _inFlight.remove(fullKey);
        }
        completer.complete(value);
      },
      onError: (Object err, StackTrace st) {
        if (identical(_inFlight[fullKey], completer.future)) {
          _inFlight.remove(fullKey);
        }
        completer.completeError(err, st);
      },
    );
    return completer.future;
  }

  void invalidate(String studentId, String key) {
    _entries.remove(_scopedKey(studentId, key));
  }

  void invalidatePrefix(String studentId, String prefix) {
    final fullPrefix = '$studentId::$prefix';
    _entries.removeWhere((k, _) => k.startsWith(fullPrefix));
  }

  void clearAll() {
    _entries.clear();
    _inFlight.clear();
    _ownerStudentId = null;
  }
}
