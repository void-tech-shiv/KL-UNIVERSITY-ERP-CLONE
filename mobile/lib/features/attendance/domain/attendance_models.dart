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

class AttendanceCourse {
  const AttendanceCourse({
    required this.code,
    required this.name,
    required this.components,
  });

  final String code;
  final String name;
  final Map<LtpsPart, ComponentCount> components;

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
    return AttendanceCourse(
      code: json['code']?.toString() ?? '',
      name: json['name']?.toString() ?? '',
      components: parsed,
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
