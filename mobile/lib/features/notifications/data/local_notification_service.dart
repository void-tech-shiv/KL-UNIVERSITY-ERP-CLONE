import 'dart:async';

import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:timezone/data/latest_all.dart' as tz_data;
import 'package:timezone/timezone.dart' as tz;

import '../../../core/domain/ist_clock.dart';
import '../domain/notification_models.dart';

class LocalNotificationService {
  LocalNotificationService();

  final FlutterLocalNotificationsPlugin _plugin =
      FlutterLocalNotificationsPlugin();
  bool _initialized = false;
  bool _pluginReady = false;
  void Function(String targetView)? onNavigateTarget;

  Future<void> initialize({void Function(String targetView)? onTap}) async {
    onNavigateTarget = onTap ?? onNavigateTarget;
    if (_initialized) return;
    _initialized = true;

    tz_data.initializeTimeZones();
    try {
      tz.setLocalLocation(tz.getLocation(IstClock.academicTimezone));
    } catch (_) {
      tz.setLocalLocation(tz.UTC);
    }

    try {
      const androidInit = AndroidInitializationSettings('@mipmap/ic_launcher');
      const settings = InitializationSettings(android: androidInit);
      await _plugin.initialize(
        settings,
        onDidReceiveNotificationResponse: (details) {
          final payload = details.payload;
          if (payload != null && payload.isNotEmpty) {
            onNavigateTarget?.call(payload);
          }
        },
      );

      await _createChannels();
      _pluginReady = true;
    } catch (_) {
      // Platform notification channel may be unavailable in headless widget tests.
      _pluginReady = false;
    }
  }

  String _channelIdFor(String category, NotificationPrefs prefs) =>
      '${category}_s${prefs.sound ? 1 : 0}_v${prefs.vibration ? 1 : 0}';

  String _channelLabelFor(String category) => switch (category) {
        NotificationCategory.classReminders => 'Class Reminders',
        NotificationCategory.examAlerts => 'Exam Alerts',
        NotificationCategory.attendanceAlerts => 'Attendance Alerts',
        NotificationCategory.academicUpdates => 'Academic Updates',
        NotificationCategory.feeReminders => 'Fee Reminders',
        NotificationCategory.hostelOutpass => 'Hostel Outpass',
        _ => 'App Updates',
      };

  Future<void> _ensureChannelFor(String category, NotificationPrefs prefs) async {
    final androidPlugin = _plugin
        .resolvePlatformSpecificImplementation<AndroidFlutterLocalNotificationsPlugin>();
    if (androidPlugin == null) return;
    final isHigh = category == NotificationCategory.classReminders ||
        category == NotificationCategory.examAlerts ||
        category == NotificationCategory.hostelOutpass;
    final isLow = category == NotificationCategory.appUpdates;
    final channel = AndroidNotificationChannel(
      _channelIdFor(category, prefs),
      _channelLabelFor(category),
      description: 'KLAttendly ${ _channelLabelFor(category).toLowerCase()} notifications.',
      importance: isHigh
          ? Importance.high
          : (isLow ? Importance.low : Importance.defaultImportance),
      playSound: prefs.sound,
      enableVibration: prefs.vibration,
    );
    await androidPlugin.createNotificationChannel(channel);
  }

  Future<void> _createChannels() async {
    const defaultPrefs = NotificationPrefs();
    for (final cat in const [
      NotificationCategory.classReminders,
      NotificationCategory.examAlerts,
      NotificationCategory.attendanceAlerts,
      NotificationCategory.academicUpdates,
      NotificationCategory.feeReminders,
      NotificationCategory.hostelOutpass,
      NotificationCategory.appUpdates,
    ]) {
      await _ensureChannelFor(cat, defaultPrefs);
    }
  }

  Future<bool> requestPermission() async {
    final androidPlugin = _plugin
        .resolvePlatformSpecificImplementation<AndroidFlutterLocalNotificationsPlugin>();
    if (androidPlugin == null) return true;
    try {
      return await androidPlugin.requestNotificationsPermission() ?? true;
    } catch (_) {
      return false;
    }
  }

  Future<void> showInstant({
    required String id,
    required String category,
    required String title,
    required String body,
    required String targetView,
    required NotificationPrefs prefs,
    String publicTitle = 'KLAttendly Notification',
    String publicBody = 'Open KLAttendly to view details.',
    bool bypassQuietHours = false,
  }) async {
    if (!prefs.isCategoryEnabled(category)) return;
    if (!bypassQuietHours && prefs.isWithinQuietHours()) return;
    if (!_initialized) {
      await initialize();
    }
    if (!_pluginReady) return;
    await _ensureChannelFor(category, prefs);

    final details = _buildDetails(
      category: category,
      prefs: prefs,
      publicTitle: publicTitle,
      publicBody: publicBody,
    );
    await _plugin.show(
      id.hashCode & 0x7fffffff,
      title,
      body,
      details,
      payload: targetView,
    );
  }

  Future<bool> sendTestNotification(NotificationPrefs prefs) async {
    if (!prefs.masterEnabled) return false;
    final hasPerm = await requestPermission();
    if (!_initialized) {
      await initialize();
    }
    if (!_pluginReady) return hasPerm;
    await _ensureChannelFor(NotificationCategory.academicUpdates, prefs);
    await _plugin.show(
      900101,
      'KLAttendly Smart Notifications Ready',
      'IST reminders active (${prefs.classReminderMinutes}m before class, briefing ${prefs.dailyBriefingTime}).',
      _buildDetails(
        category: NotificationCategory.academicUpdates,
        prefs: prefs,
        publicTitle: 'KLAttendly Test Alert',
        publicBody: 'Open KLAttendly to review notification settings.',
      ),
      payload: 'settings',
    );
    return hasPerm;
  }

  Future<void> scheduleReminders(
    List<ScheduledReminderItem> items,
    NotificationPrefs prefs,
  ) async {
    if (!_initialized) {
      await initialize();
    }
    if (!_pluginReady) return;
    await cancelAll();
    if (!prefs.masterEnabled) {
      return;
    }

    final sorted = items
        .where(
          (item) =>
              prefs.isCategoryEnabled(item.category) &&
              !prefs.isWithinQuietHours(item.triggerAtMs),
        )
        .toList()
      ..sort((a, b) => a.triggerAtMs.compareTo(b.triggerAtMs));

    for (final item in sorted.take(24)) {
      await _ensureChannelFor(item.category, prefs);
      final scheduledTime =
          tz.TZDateTime.fromMillisecondsSinceEpoch(tz.UTC, item.triggerAtMs);
      try {
        await _plugin.zonedSchedule(
          item.id.hashCode & 0x7fffffff,
          item.title,
          item.body,
          scheduledTime,
          _buildDetails(
            category: item.category,
            prefs: prefs,
            publicTitle: item.publicTitle,
            publicBody: item.publicBody,
          ),
          androidScheduleMode: AndroidScheduleMode.inexactAllowWhileIdle,
          uiLocalNotificationDateInterpretation:
              UILocalNotificationDateInterpretation.absoluteTime,
          payload: item.targetView,
        );
      } catch (_) {}
    }
  }

  Future<void> cancelAll() async {
    try {
      await _plugin.cancelAll();
    } catch (_) {
      // Ignore during non-Android unit test runs.
    }
  }

  NotificationDetails _buildDetails({
    required String category,
    required NotificationPrefs prefs,
    required String publicTitle,
    required String publicBody,
  }) {
    final isHigh = category == NotificationCategory.classReminders ||
        category == NotificationCategory.examAlerts;
    final visibility = prefs.lockScreenPrivacy
        ? NotificationVisibility.private
        : NotificationVisibility.public;

    return NotificationDetails(
      android: AndroidNotificationDetails(
        _channelIdFor(category, prefs),
        _channelLabelFor(category),
        importance: isHigh ? Importance.high : Importance.defaultImportance,
        priority: isHigh ? Priority.high : Priority.defaultPriority,
        playSound: prefs.sound,
        enableVibration: prefs.vibration,
        visibility: visibility,
      ),
    );
  }
}
