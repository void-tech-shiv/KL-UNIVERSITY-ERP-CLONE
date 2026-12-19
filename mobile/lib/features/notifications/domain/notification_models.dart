import '../../../core/domain/ist_clock.dart';

class NotificationCategory {
  NotificationCategory._();

  static const String classReminders = 'class_reminders';
  static const String examAlerts = 'exam_alerts';
  static const String attendanceAlerts = 'attendance_alerts';
  static const String academicUpdates = 'academic_updates';
  static const String feeReminders = 'fee_reminders';
  static const String hostelOutpass = 'hostel_outpass';
  static const String appUpdates = 'app_updates';
  static const String adminAnnouncement = 'admin_announcement';
}

class NotificationPrefs {
  const NotificationPrefs({
    this.masterEnabled = true,
    this.classReminders = true,
    this.examReminders = true,
    this.attendanceAlerts = true,
    this.academicUpdates = true,
    this.feeReminders = true,
    this.hostelOutpassAlerts = true,
    this.dailyBriefing = true,
    this.appUpdateAlerts = true,
    this.adminAnnouncements = true,
    this.sound = true,
    this.vibration = true,
    this.lockScreenPrivacy = true,
    this.quietHoursEnabled = false,
    this.quietHoursStart = '22:30',
    this.quietHoursEnd = '07:00',
    this.classReminderMinutes = 10,
    this.dailyBriefingTime = '07:30',
  });

  final bool masterEnabled;
  final bool classReminders;
  final bool examReminders;
  final bool attendanceAlerts;
  final bool academicUpdates;
  final bool feeReminders;
  final bool hostelOutpassAlerts;
  final bool dailyBriefing;
  final bool appUpdateAlerts;
  final bool adminAnnouncements;
  final bool sound;
  final bool vibration;
  final bool lockScreenPrivacy;
  final bool quietHoursEnabled;
  final String quietHoursStart;
  final String quietHoursEnd;
  final int classReminderMinutes;
  final String dailyBriefingTime;

  bool isCategoryEnabled(String category) {
    if (!masterEnabled) return false;
    return switch (category) {
      NotificationCategory.classReminders => classReminders,
      NotificationCategory.examAlerts => examReminders,
      NotificationCategory.attendanceAlerts => attendanceAlerts,
      NotificationCategory.academicUpdates => academicUpdates,
      NotificationCategory.feeReminders => feeReminders,
      NotificationCategory.hostelOutpass => hostelOutpassAlerts,
      NotificationCategory.appUpdates => appUpdateAlerts,
      NotificationCategory.adminAnnouncement => adminAnnouncements,
      _ => true,
    };
  }

  bool isWithinQuietHours([int? nowMs]) {
    if (!quietHoursEnabled) return false;
    final parts = IstClock.parts(nowMs);
    final startMin = IstClock.parseClockTimeMinutes(quietHoursStart) ?? (22 * 60 + 30);
    final endMin = IstClock.parseClockTimeMinutes(quietHoursEnd) ?? (7 * 60);
    final nowMin = parts.totalMinutes;
    if (startMin == endMin) return false;
    if (startMin < endMin) {
      return nowMin >= startMin && nowMin < endMin;
    }
    return nowMin >= startMin || nowMin < endMin;
  }

  NotificationPrefs copyWith({
    bool? masterEnabled,
    bool? classReminders,
    bool? examReminders,
    bool? attendanceAlerts,
    bool? academicUpdates,
    bool? feeReminders,
    bool? hostelOutpassAlerts,
    bool? dailyBriefing,
    bool? appUpdateAlerts,
    bool? adminAnnouncements,
    bool? sound,
    bool? vibration,
    bool? lockScreenPrivacy,
    bool? quietHoursEnabled,
    String? quietHoursStart,
    String? quietHoursEnd,
    int? classReminderMinutes,
    String? dailyBriefingTime,
  }) {
    return NotificationPrefs(
      masterEnabled: masterEnabled ?? this.masterEnabled,
      classReminders: classReminders ?? this.classReminders,
      examReminders: examReminders ?? this.examReminders,
      attendanceAlerts: attendanceAlerts ?? this.attendanceAlerts,
      academicUpdates: academicUpdates ?? this.academicUpdates,
      feeReminders: feeReminders ?? this.feeReminders,
      hostelOutpassAlerts: hostelOutpassAlerts ?? this.hostelOutpassAlerts,
      dailyBriefing: dailyBriefing ?? this.dailyBriefing,
      appUpdateAlerts: appUpdateAlerts ?? this.appUpdateAlerts,
      adminAnnouncements: adminAnnouncements ?? this.adminAnnouncements,
      sound: sound ?? this.sound,
      vibration: vibration ?? this.vibration,
      lockScreenPrivacy: lockScreenPrivacy ?? this.lockScreenPrivacy,
      quietHoursEnabled: quietHoursEnabled ?? this.quietHoursEnabled,
      quietHoursStart: quietHoursStart ?? this.quietHoursStart,
      quietHoursEnd: quietHoursEnd ?? this.quietHoursEnd,
      classReminderMinutes: classReminderMinutes ?? this.classReminderMinutes,
      dailyBriefingTime: dailyBriefingTime ?? this.dailyBriefingTime,
    );
  }

  Map<String, dynamic> toJson() => {
        'masterEnabled': masterEnabled,
        'classReminders': classReminders,
        'examReminders': examReminders,
        'attendanceAlerts': attendanceAlerts,
        'academicUpdates': academicUpdates,
        'feeReminders': feeReminders,
        'hostelOutpassAlerts': hostelOutpassAlerts,
        'dailyBriefing': dailyBriefing,
        'appUpdateAlerts': appUpdateAlerts,
        'adminAnnouncements': adminAnnouncements,
        'sound': sound,
        'vibration': vibration,
        'lockScreenPrivacy': lockScreenPrivacy,
        'quietHoursEnabled': quietHoursEnabled,
        'quietHoursStart': quietHoursStart,
        'quietHoursEnd': quietHoursEnd,
        'classReminderMinutes': classReminderMinutes,
        'dailyBriefingTime': dailyBriefingTime,
      };

  factory NotificationPrefs.fromJson(Map<String, dynamic> json) =>
      NotificationPrefs(
        masterEnabled: json['masterEnabled'] != false,
        classReminders: json['classReminders'] != false,
        examReminders: json['examReminders'] != false,
        attendanceAlerts: json['attendanceAlerts'] != false,
        academicUpdates: json['academicUpdates'] != false,
        feeReminders: json['feeReminders'] != false,
        hostelOutpassAlerts: json['hostelOutpassAlerts'] != false,
        dailyBriefing: json['dailyBriefing'] != false,
        appUpdateAlerts: json['appUpdateAlerts'] != false,
        adminAnnouncements: json['adminAnnouncements'] != false,
        sound: json['sound'] != false,
        vibration: json['vibration'] != false,
        lockScreenPrivacy: json['lockScreenPrivacy'] != false,
        quietHoursEnabled: json['quietHoursEnabled'] == true,
        quietHoursStart: json['quietHoursStart']?.toString() ?? '22:30',
        quietHoursEnd: json['quietHoursEnd']?.toString() ?? '07:00',
        classReminderMinutes:
            (json['classReminderMinutes'] as num?)?.toInt() ?? 10,
        dailyBriefingTime: json['dailyBriefingTime']?.toString() ?? '07:30',
      );
}

class ScheduledReminderItem {
  const ScheduledReminderItem({
    required this.id,
    required this.triggerAtMs,
    required this.category,
    required this.title,
    required this.body,
    required this.publicTitle,
    required this.publicBody,
    required this.targetView,
  });

  final String id;
  final int triggerAtMs;
  final String category;
  final String title;
  final String body;
  final String publicTitle;
  final String publicBody;
  final String targetView;
}
