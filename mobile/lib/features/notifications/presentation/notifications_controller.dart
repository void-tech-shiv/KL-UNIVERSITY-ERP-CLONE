import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/providers/core_providers.dart';
import '../../../core/storage/app_database.dart';
import '../../attendance/domain/attendance_models.dart';
import '../../auth/presentation/auth_controller.dart';
import '../../exam_seating/domain/seating_models.dart';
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

  String get _studentId => _ref.read(authControllerProvider).activeStudentId;

  Future<void> _load() async {
    final id = _studentId;
    if (id.isEmpty) {
      state = const NotificationsState();
      return;
    }
    final prefsJson =
        await _ref.read(secureStoreProvider).readNotificationPrefsJson(id);
    final prefs = prefsJson != null
        ? NotificationPrefs.fromJson(prefsJson)
        : const NotificationPrefs();
    final history = await _ref.read(appDatabaseProvider).listNotifications(id);
    state = state.copyWith(prefs: prefs, items: history);
  }

  Future<void> updatePrefs(NotificationPrefs next) async {
    state = state.copyWith(prefs: next);
    final id = _studentId;
    if (id.isNotEmpty) {
      await _ref
          .read(secureStoreProvider)
          .writeNotificationPrefsJson(id, next.toJson());
    }
    if (!next.masterEnabled) {
      await _ref.read(localNotificationServiceProvider).cancelAll();
    }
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
    if (state.items.any((e) => e.id == id)) return;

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
    double targetPercent = 85.0,
    List<SeatRecord>? seats,
  }) async {
    final reminders = <ScheduledReminderItem>[];
    if (timetable != null) {
      reminders.addAll(
        NotificationEngine.buildUpcomingClassReminders(
          timetable: timetable,
          attendanceCourses: attendanceCourses ?? const [],
          prefs: state.prefs,
        ),
      );
    }
    if (seats != null) {
      reminders.addAll(
        NotificationEngine.buildExamReminders(
          seats: seats,
          prefs: state.prefs,
        ),
      );
    }
    await _ref
        .read(localNotificationServiceProvider)
        .scheduleReminders(reminders, state.prefs);

    if (attendanceCourses != null) {
      final alerts = NotificationEngine.evaluateAttendanceAlerts(
        courses: attendanceCourses,
        targetPercent: targetPercent,
        previousPercentages: _lastAttendanceByCode,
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
      for (final c in attendanceCourses) {
        final pct = c.weightedTotals.percentage;
        if (pct != null) _lastAttendanceByCode[c.code] = pct;
      }
    }
  }

  Future<void> markRead(String id) async {
    final sid = _studentId;
    if (sid.isEmpty) return;
    await _ref.read(appDatabaseProvider).markNotificationRead(sid, id);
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
    state = state.copyWith(
      items: state.items.map((e) => e.copyWith(isRead: true)).toList(),
    );
  }

  Future<void> deleteOne(String id) async {
    final sid = _studentId;
    if (sid.isEmpty) return;
    await _ref.read(appDatabaseProvider).deleteNotification(sid, id);
    state = state.copyWith(
      items: state.items.where((e) => e.id != id).toList(),
    );
  }

  Future<void> clearAllHistory() async {
    final sid = _studentId;
    if (sid.isEmpty) return;
    await _ref.read(appDatabaseProvider).clearNotifications(sid);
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
