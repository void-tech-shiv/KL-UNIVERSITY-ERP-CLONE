import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/config/feature_flags.dart';
import '../../../core/providers/core_providers.dart';
import '../../../core/storage/app_database.dart';
import '../../attendance/domain/attendance_models.dart';
import '../../auth/presentation/auth_controller.dart';
import '../../cloud_sync/presentation/cloud_v8_providers.dart';
import '../../exam_seating/domain/seating_models.dart';
import '../../outpass/domain/outpass_models.dart';
import '../../timetable/domain/timetable_models.dart';
import '../data/local_notification_service.dart';
import '../domain/notification_engine.dart';
import '../domain/notification_models.dart';

final localNotificationServiceProvider =
    Provider<LocalNotificationService>((ref) {
  return LocalNotificationService();
});

class NotificationsState {
  const NotificationsState({
    this.prefs = const NotificationPrefs(),
    this.items = const [],
    this.filterUnreadOnly = false,
  });

  final NotificationPrefs prefs;
  final List<StoredNotificationItem> items;
  final bool filterUnreadOnly;

  int get unreadCount => items.where((i) => !i.isRead).length;

  NotificationsState copyWith({
    NotificationPrefs? prefs,
    List<StoredNotificationItem>? items,
    bool? filterUnreadOnly,
  }) {
    return NotificationsState(
      prefs: prefs ?? this.prefs,
      items: items ?? this.items,
      filterUnreadOnly: filterUnreadOnly ?? this.filterUnreadOnly,
    );
  }
}

class NotificationsController extends StateNotifier<NotificationsState> {
  NotificationsController(this._ref) : super(const NotificationsState()) {
    _load();
  }

  final Ref _ref;
  final Map<String, double> _lastAttendanceByCode = {};
  final Map<String, ({String approval, String cancel})> _lastOutpassById = {};
  final Set<String> _dispatchedIds = {};
  TimetableReport? _cachedTimetable;
  List<AttendanceCourse>? _cachedAttendance;
  List<SeatRecord>? _cachedSeats;
  List<OutpassRequest>? _cachedOutpasses;
  double _cachedTargetPercent = 85.0;

  String get _studentId => _ref.read(authControllerProvider).activeStudentId;

  Future<void> _load() async {
    final id = _studentId;
    if (id.isEmpty) {
      if (mounted) state = const NotificationsState();
      return;
    }
    final prefsJson =
        await _ref.read(secureStoreProvider).readNotificationPrefsJson(id);
    if (!mounted) return;
    final prefs = prefsJson != null
        ? NotificationPrefs.fromJson(prefsJson)
        : const NotificationPrefs();
    final history = await _ref.read(appDatabaseProvider).listNotifications(id);
    if (!mounted) return;
    final visibleHistory = FeatureFlags.HOSTEL_OUTPASS_ENABLED
        ? history
        : history
            .where((i) =>
                i.category != NotificationCategory.hostelOutpass &&
                i.targetView != 'outpass')
            .toList(growable: false);
    for (final item in visibleHistory) {
      _dispatchedIds.add(item.id);
    }
    state = state.copyWith(prefs: prefs, items: visibleHistory);
  }

  Future<void> updatePrefs(NotificationPrefs next) async {
    state = state.copyWith(prefs: next);
    final id = _studentId;
    if (id.isNotEmpty) {
      await _ref
          .read(secureStoreProvider)
          .writeNotificationPrefsJson(id, next.toJson());
    }
    if (!mounted) return;
    if (!next.masterEnabled) {
      await _ref.read(localNotificationServiceProvider).cancelAll();
      return;
    }
    await _rescheduleAll();
  }

  Future<void> _rescheduleAll() async {
    if (!mounted || _studentId.isEmpty) return;
    final reminders = <ScheduledReminderItem>[];
    if (_cachedTimetable != null) {
      reminders.addAll(
        NotificationEngine.buildUpcomingClassReminders(
          timetable: _cachedTimetable!,
          attendanceCourses: _cachedAttendance ?? const [],
          prefs: state.prefs,
        ),
      );
    }
    if (_cachedSeats != null) {
      reminders.addAll(
        NotificationEngine.buildExamReminders(
          seats: _cachedSeats!,
          prefs: state.prefs,
        ),
      );
    }
    if (FeatureFlags.HOSTEL_OUTPASS_ENABLED && _cachedOutpasses != null) {
      reminders.addAll(
        NotificationEngine.buildOutpassReminders(
          requests: _cachedOutpasses!,
          prefs: state.prefs,
        ),
      );
    }
    reminders.addAll(
      NotificationEngine.buildDailyBriefingReminders(
        timetable: _cachedTimetable,
        seats: _cachedSeats,
        prefs: state.prefs,
      ),
    );
    await _ref
        .read(localNotificationServiceProvider)
        .scheduleReminders(reminders, state.prefs);
  }

  Future<void> addInAppAndNotify({
    required String id,
    required String category,
    required String title,
    required String body,
    required String targetView,
    bool fireOsNotification = true,
  }) async {
    final studentId = _studentId;
    if (studentId.isEmpty) return;
    if (!state.prefs.isCategoryEnabled(category)) return;
    if (_dispatchedIds.contains(id) || state.items.any((e) => e.id == id)) return;
    _dispatchedIds.add(id);

    final entry = StoredNotificationItem(
      id: id,
      studentId: studentId,
      category: category,
      title: title,
      body: body,
      targetView: targetView,
      createdAtMs: DateTime.now().millisecondsSinceEpoch,
      isRead: false,
    );

    await _ref.read(appDatabaseProvider).insertNotification(entry);
    if (!mounted) return;
    final next = [entry, ...state.items].take(80).toList();
    state = state.copyWith(items: next);

    if (fireOsNotification) {
      await _ref.read(localNotificationServiceProvider).showInstant(
            id: id,
            category: category,
            title: title,
            body: body,
            targetView: targetView,
            prefs: state.prefs,
          );
    }
  }

  Future<void> syncFromAcademicData({
    TimetableReport? timetable,
    List<AttendanceCourse>? attendanceCourses,
    double? targetPercent,
    List<SeatRecord>? seats,
  }) async {
    if (!mounted || _studentId.isEmpty) return;
    if (timetable != null) _cachedTimetable = timetable;
    if (attendanceCourses != null) _cachedAttendance = attendanceCourses;
    if (targetPercent != null) _cachedTargetPercent = targetPercent;
    if (seats != null) _cachedSeats = seats;

    await _rescheduleAll();
    if (!mounted) return;

    if (attendanceCourses != null) {
      final effTarget = targetPercent ?? _cachedTargetPercent;
      final prevSnapshot = Map<String, double>.from(_lastAttendanceByCode);
      for (final c in attendanceCourses) {
        final pct = c.weightedTotals.percentage;
        if (pct != null) _lastAttendanceByCode[c.code] = pct;
      }
      final alerts = NotificationEngine.evaluateAttendanceAlerts(
        courses: attendanceCourses,
        targetPercent: effTarget,
        previousPercentages: prevSnapshot,
      );
      for (final a in alerts) {
        await addInAppAndNotify(
          id: a.id,
          category: NotificationCategory.attendanceAlerts,
          title: a.title,
          body: a.body,
          targetView: 'attendance',
          fireOsNotification: false,
        );
      }
    }
  }

  Future<void> syncOutpassRequests(List<OutpassRequest> requests) async {
    if (!FeatureFlags.HOSTEL_OUTPASS_ENABLED) return;
    if (!mounted || _studentId.isEmpty) return;
    _cachedOutpasses = requests;
    final prevSnapshot =
        Map<String, ({String approval, String cancel})>.from(_lastOutpassById);
    for (final req in requests) {
      _lastOutpassById[req.requestId] = (
        approval: req.approvalStatus.name,
        cancel: (req.cancellationStatus ?? '').trim(),
      );
    }
    await _rescheduleAll();
    if (!mounted) return;
    final alerts = NotificationEngine.evaluateOutpassAlerts(
      requests: requests,
      previousById: prevSnapshot,
    );
    for (final a in alerts) {
      await addInAppAndNotify(
        id: a.id,
        category: NotificationCategory.hostelOutpass,
        title: a.title,
        body: a.body,
        targetView: 'outpass',
        fireOsNotification: false,
      );
    }
  }

  Future<void> applySyncedPrefs(Map<String, dynamic> rawJson) async {
    final merged = NotificationPrefs.fromJson({
      ...state.prefs.toJson(),
      ...rawJson,
    });
    state = state.copyWith(prefs: merged);
    final id = _studentId;
    if (id.isNotEmpty) {
      await _ref
          .read(secureStoreProvider)
          .writeNotificationPrefsJson(id, merged.toJson());
    }
    if (mounted && merged.masterEnabled) {
      await _rescheduleAll();
    }
  }

  Future<void> syncCloudAnnouncements() async {
    final sid = _studentId;
    if (!mounted || sid.isEmpty || !state.prefs.adminAnnouncements) return;
    final list = await _ref.read(cloudV8RepositoryProvider).fetchNotifications();
    if (!mounted || list.isEmpty) return;

    final db = _ref.read(appDatabaseProvider);
    for (final a in list) {
      final localId = 'cloud:${a.id}';
      final entry = StoredNotificationItem(
        id: localId,
        studentId: sid,
        category: NotificationCategory.adminAnnouncement,
        title: a.title,
        body: a.message,
        targetView: a.category == 'app_update' ? 'settings' : 'overview',
        createdAtMs: a.scheduledAt > 0 ? a.scheduledAt : a.createdAt,
        isRead: a.read,
      );
      await db.insertNotification(entry);
      if (a.read) {
        await db.markNotificationRead(sid, localId);
      }
      _dispatchedIds.add(localId);
    }
    final refreshed = await db.listNotifications(sid);
    if (mounted) {
      state = state.copyWith(items: refreshed);
    }
  }

  Future<void> markRead(String id) async {
    final sid = _studentId;
    if (sid.isEmpty) return;
    await _ref.read(appDatabaseProvider).markNotificationRead(sid, id);
    if (id.startsWith('cloud:')) {
      await _ref
          .read(cloudV8RepositoryProvider)
          .markNotificationRead(id.substring('cloud:'.length));
    }
    if (!mounted) return;
    state = state.copyWith(
      items: state.items
          .map((e) => e.id == id ? e.copyWith(isRead: true) : e)
          .toList(),
    );
  }

  Future<void> markAllRead() async {
    final sid = _studentId;
    if (sid.isEmpty) return;
    await _ref.read(appDatabaseProvider).markAllNotificationsRead(sid);
    await _ref.read(cloudV8RepositoryProvider).markAllNotificationsRead();
    if (!mounted) return;
    state = state.copyWith(
      items: state.items.map((e) => e.copyWith(isRead: true)).toList(),
    );
  }

  Future<void> deleteOne(String id) async {
    final sid = _studentId;
    if (sid.isEmpty) return;
    await _ref.read(appDatabaseProvider).deleteNotification(sid, id);
    if (!mounted) return;
    state = state.copyWith(
      items: state.items.where((e) => e.id != id).toList(),
    );
  }

  Future<void> clearAllHistory() async {
    final sid = _studentId;
    if (sid.isEmpty) return;
    await _ref.read(appDatabaseProvider).clearNotifications(sid);
    if (!mounted) return;
    state = state.copyWith(items: const []);
  }

  void setFilterUnread(bool unreadOnly) =>
      state = state.copyWith(filterUnreadOnly: unreadOnly);

  Future<bool> sendTestNotification() async {
    final sent = await _ref
        .read(localNotificationServiceProvider)
        .sendTestNotification(state.prefs);
    await addInAppAndNotify(
      id: 'test_${DateTime.now().millisecondsSinceEpoch}',
      category: NotificationCategory.academicUpdates,
      title: 'Test Academic Reminder',
      body:
          'Smart notifications active (${state.prefs.classReminderMinutes} min class lead, IST briefing ${state.prefs.dailyBriefingTime}).',
      targetView: 'settings',
      fireOsNotification: false,
    );
    return sent;
  }
}

final notificationsControllerProvider =
    StateNotifierProvider<NotificationsController, NotificationsState>((ref) {
  ref.watch(authControllerProvider.select((s) => s.activeStudentId));
  return NotificationsController(ref);
});
