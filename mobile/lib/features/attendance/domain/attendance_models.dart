import '../../../core/domain/ltps_calculator.dart';

class AttendanceTerms {
  const AttendanceTerms({required this.years, required this.semesters});
  final List<String> years;
  final List<String> semesters;

  factory AttendanceTerms.fromJson(Map<String, dynamic> json) => AttendanceTerms(
        years: (json['years'] as List? ?? const []).map((e) => e.toString()).toList(),
        semesters: (json['semesters'] as List? ?? const []).map((e) => e.toString()).toList(),
      );
}

class RegisterSectionMeta {
  const RegisterSectionMeta({
    required this.section,
    required this.attended,
    required this.conducted,
    required this.hasRegister,
    this.registerToken,
  });

  final String section;
  final int attended;
  final int conducted;
  final bool hasRegister;
  final String? registerToken;

  factory RegisterSectionMeta.fromJson(Map<String, dynamic> json) => RegisterSectionMeta(
        section: json['section']?.toString() ?? '',
        attended: (json['attended'] as num?)?.toInt() ?? 0,
        conducted: (json['conducted'] as num?)?.toInt() ?? 0,
        hasRegister: json['hasRegister'] == true,
        registerToken: json['registerToken']?.toString(),
      );
}

class AttendanceCourse {
  const AttendanceCourse({
    required this.code,
    required this.name,
    required this.components,
    this.registerDetails = const {},
  });

  final String code;
  final String name;
  final Map<LtpsPart, ComponentCount> components;
  final Map<LtpsPart, List<RegisterSectionMeta>> registerDetails;

  WeightedTotals get weightedTotals => LtpsCalculator.totals(components);

  factory AttendanceCourse.fromJson(Map<String, dynamic> json) {
    final rawComp = json['components'] as Map<String, dynamic>? ?? const {};
    final parsed = <LtpsPart, ComponentCount>{};
    for (final entry in rawComp.entries) {
      final part = LtpsPartX.tryParse(entry.key);
      if (part != null && entry.value is Map<String, dynamic>) {
        parsed[part] = ComponentCount.fromJson(entry.value as Map<String, dynamic>);
      }
    }

    final rawDetails = json['registerDetails'] as Map<String, dynamic>? ?? const {};
    final details = <LtpsPart, List<RegisterSectionMeta>>{};
    for (final entry in rawDetails.entries) {
      final part = LtpsPartX.tryParse(entry.key);
      if (part != null && entry.value is List) {
        details[part] = (entry.value as List)
            .whereType<Map<String, dynamic>>()
            .map(RegisterSectionMeta.fromJson)
            .toList();
      }
    }

    return AttendanceCourse(
      code: json['code']?.toString() ?? '',
      name: json['name']?.toString() ?? '',
      components: parsed,
      registerDetails: details,
    );
  }
}

class AttendanceReport {
  const AttendanceReport({
    required this.academicYear,
    required this.semester,
    required this.courses,
  });

  final String academicYear;
  final String semester;
  final List<AttendanceCourse> courses;

  factory AttendanceReport.fromJson(Map<String, dynamic> json) => AttendanceReport(
        academicYear: json['academicYear']?.toString() ?? '',
        semester: json['semester']?.toString() ?? '',
        courses: (json['courses'] as List? ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(AttendanceCourse.fromJson)
            .toList(),
      );
}

enum AttendanceRegisterStatus { present, absent, unknown }

class AttendanceRegisterRecord {
  const AttendanceRegisterRecord({
    required this.date,
    required this.hour,
    required this.status,
    required this.rawStatus,
  });

  final String date;
  final int hour;
  final AttendanceRegisterStatus status;
  final String rawStatus;

  factory AttendanceRegisterRecord.fromJson(Map<String, dynamic> json) {
    final s = json['status']?.toString().toLowerCase() ?? 'unknown';
    final status = switch (s) {
      'present' => AttendanceRegisterStatus.present,
      'absent' => AttendanceRegisterStatus.absent,
      _ => AttendanceRegisterStatus.unknown,
    };
    return AttendanceRegisterRecord(
      date: json['date']?.toString() ?? '',
      hour: (json['hour'] as num?)?.toInt() ?? 0,
      status: status,
      rawStatus: json['rawStatus']?.toString() ?? '',
    );
  }
}

class AttendanceRegisterDetail {
  const AttendanceRegisterDetail({
    required this.courseCode,
    required this.courseName,
    required this.component,
    required this.section,
    required this.academicYear,
    required this.semester,
    required this.conducted,
    required this.present,
    required this.absent,
    required this.percentage,
    this.weightedPercentage,
    required this.records,
  });

  final String courseCode;
  final String courseName;
  final String component;
  final String section;
  final String academicYear;
  final String semester;
  final int conducted;
  final int present;
  final int absent;
  final double percentage;
  final double? weightedPercentage;
  final List<AttendanceRegisterRecord> records;

  factory AttendanceRegisterDetail.fromJson(Map<String, dynamic> json) {
    final payload = json['data'] is Map<String, dynamic>
        ? json['data'] as Map<String, dynamic>
        : json;
    final rawRecords = payload['records'] as List? ?? const [];
    return AttendanceRegisterDetail(
      courseCode: payload['courseCode']?.toString() ?? '',
      courseName: payload['courseName']?.toString() ?? '',
      component: payload['component']?.toString() ?? '',
      section: payload['section']?.toString() ?? '',
      academicYear: payload['academicYear']?.toString() ?? '',
      semester: payload['semester']?.toString() ?? '',
      conducted: (payload['conducted'] as num?)?.toInt() ?? 0,
      present: (payload['present'] as num?)?.toInt() ?? 0,
      absent: (payload['absent'] as num?)?.toInt() ?? 0,
      percentage: (payload['percentage'] as num?)?.toDouble() ?? 0,
      weightedPercentage: (payload['weightedPercentage'] as num?)?.toDouble(),
      records: rawRecords
          .whereType<Map<String, dynamic>>()
          .map(AttendanceRegisterRecord.fromJson)
          .toList(),
    );
  }
}
