class CgpaCourse {
  const CgpaCourse({
    required this.code,
    required this.name,
    required this.grade,
    required this.gradePoint,
    required this.credits,
    required this.promotion,
    required this.academicYear,
    required this.semester,
  });

  final String code;
  final String name;
  final String grade;
  final double gradePoint;
  final double credits;
  final String promotion;
  final String academicYear;
  final String semester;

  factory CgpaCourse.fromJson(Map<String, dynamic> json) => CgpaCourse(
        code: json['code']?.toString() ?? '',
        name: json['name']?.toString() ?? '',
        grade: json['grade']?.toString() ?? '',
        gradePoint: (json['gradePoint'] as num?)?.toDouble() ?? 0,
        credits: (json['credits'] as num?)?.toDouble() ?? 0,
        promotion: json['promotion']?.toString() ?? '',
        academicYear: json['academicYear']?.toString() ?? '',
        semester: json['semester']?.toString() ?? '',
      );
}

class CgpaReport {
  const CgpaReport({
    required this.cgpa,
    required this.registeredCredits,
    required this.declaredCredits,
    required this.obtainedCredits,
    required this.awaitingCredits,
    required this.cumulative,
    required this.courses,
  });

  final double cgpa;
  final double registeredCredits;
  final double declaredCredits;
  final double obtainedCredits;
  final double awaitingCredits;
  final double cumulative;
  final List<CgpaCourse> courses;

  factory CgpaReport.fromJson(Map<String, dynamic> json) => CgpaReport(
        cgpa: (json['cgpa'] as num?)?.toDouble() ?? 0,
        registeredCredits: (json['registeredCredits'] as num?)?.toDouble() ?? 0,
        declaredCredits: (json['declaredCredits'] as num?)?.toDouble() ?? 0,
        obtainedCredits: (json['obtainedCredits'] as num?)?.toDouble() ?? 0,
        awaitingCredits: (json['awaitingCredits'] as num?)?.toDouble() ?? 0,
        cumulative: (json['cumulative'] as num?)?.toDouble() ?? 0,
        courses: (json['courses'] as List? ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(CgpaCourse.fromJson)
            .toList(),
      );
}
