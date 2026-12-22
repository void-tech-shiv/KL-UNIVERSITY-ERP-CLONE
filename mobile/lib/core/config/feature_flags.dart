/// Centralized feature flags for KLAttendly Flutter.
/// Set [HOSTEL_OUTPASS_ENABLED] to `true` to cleanly re-enable Hostel Outpass locally.
class FeatureFlags {
  FeatureFlags._();

  // ignore: constant_identifier_names
  static const bool HOSTEL_OUTPASS_ENABLED = false;
}

class RemoteFeatureFlags {
  const RemoteFeatureFlags({
    this.hostelOutpass = FeatureFlags.HOSTEL_OUTPASS_ENABLED,
    this.attendanceRegister = true,
    this.internalMarksBeta = true,
    this.courseHandouts = true,
    this.advertisements = false,
    this.adminAnnouncements = true,
    this.cloudSettingsSync = true,
    this.maintenanceMode = false,
    this.maintenanceMessage = '',
    this.configured = false,
  });

  final bool hostelOutpass;
  final bool attendanceRegister;
  final bool internalMarksBeta;
  final bool courseHandouts;
  final bool advertisements;
  final bool adminAnnouncements;
  final bool cloudSettingsSync;
  final bool maintenanceMode;
  final String maintenanceMessage;
  final bool configured;

  factory RemoteFeatureFlags.fromApiJson(Map<String, dynamic> json) {
    final flags = json['flags'] is Map<String, dynamic>
        ? json['flags'] as Map<String, dynamic>
        : json;
    return RemoteFeatureFlags(
      hostelOutpass: flags['hostel_outpass'] == true,
      attendanceRegister: flags['attendance_register'] != false,
      internalMarksBeta: flags['internal_marks_beta'] != false,
      courseHandouts: flags['course_handouts'] != false,
      advertisements: flags['advertisements'] == true,
      adminAnnouncements: flags['admin_announcements'] != false,
      cloudSettingsSync: flags['cloud_settings_sync'] != false,
      maintenanceMode: flags['maintenance_mode'] == true,
      maintenanceMessage: (json['maintenanceMessage']?.toString() ?? '').trim(),
      configured: json['configured'] == true,
    );
  }
}
