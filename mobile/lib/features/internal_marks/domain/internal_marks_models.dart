class InternalMarksTermOption {
  const InternalMarksTermOption({required this.value, required this.label});
  final String value;
  final String label;

  factory InternalMarksTermOption.fromJson(Map<String, dynamic> json) =>
      InternalMarksTermOption(
        value: json['value']?.toString() ?? '',
        label: json['label']?.toString() ?? '',
      );
}

class InternalMarksTermsResponse {
  const InternalMarksTermsResponse({
    required this.years,
    required this.semesters,
  });

  final List<InternalMarksTermOption> years;
  final List<InternalMarksTermOption> semesters;

  factory InternalMarksTermsResponse.fromJson(Map<String, dynamic> json) =>
      InternalMarksTermsResponse(
        years: (json['years'] as List? ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(InternalMarksTermOption.fromJson)
            .toList(),
        semesters: (json['semesters'] as List? ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(InternalMarksTermOption.fromJson)
            .toList(),
      );
}

class EvaluationComponent {
  const EvaluationComponent({
    required this.id,
    required this.componentName,
    this.obtainedMarks,
    this.maximumMarks,
    this.isProvisional = false,
    required this.publicationStatus,
    this.hasDetailLink = false,
    this.detailToken,
  });

  final String id;
  final String componentName;
  final double? obtainedMarks;
  final double? maximumMarks;
  final bool isProvisional;
  final String publicationStatus;
  final bool hasDetailLink;
  final String? detailToken;

  bool get hasMarks => obtainedMarks != null && (maximumMarks != null || isProvisional);

  factory EvaluationComponent.fromJson(Map<String, dynamic> json) =>
      EvaluationComponent(
        id: json['id']?.toString() ?? '',
        componentName: json['componentName']?.toString() ?? '',
        obtainedMarks: (json['obtainedMarks'] as num?)?.toDouble(),
        maximumMarks: (json['maximumMarks'] as num?)?.toDouble(),
        isProvisional: json['isProvisional'] == true,
        publicationStatus: json['publicationStatus']?.toString() ?? 'unknown',
        hasDetailLink: json['hasDetailLink'] == true,
        detailToken: json['detailToken']?.toString(),
      );
}

class InternalMarksCourse {
  const InternalMarksCourse({
    required this.id,
    required this.courseCode,
    required this.courseName,
    required this.academicYear,
    required this.semester,
    required this.components,
  });

  final String id;
  final String courseCode;
  final String courseName;
  final String academicYear;
  final String semester;
  final List<EvaluationComponent> components;

  factory InternalMarksCourse.fromJson(Map<String, dynamic> json) =>
      InternalMarksCourse(
        id: json['id']?.toString() ?? '',
        courseCode: json['courseCode']?.toString() ?? '',
        courseName: json['courseName']?.toString() ?? '',
        academicYear: json['academicYear']?.toString() ?? '',
        semester: json['semester']?.toString() ?? '',
        components: (json['evaluationComponents'] as List? ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(EvaluationComponent.fromJson)
            .toList(),
      );
}

class InternalMarksReport {
  const InternalMarksReport({
    required this.reportState,
    required this.academicYear,
    required this.semester,
    required this.availableYears,
    required this.availableSemesters,
    required this.courses,
  });

  final String reportState;
  final String academicYear;
  final String semester;
  final List<String> availableYears;
  final List<String> availableSemesters;
  final List<InternalMarksCourse> courses;

  factory InternalMarksReport.fromJson(Map<String, dynamic> json) =>
      InternalMarksReport(
        reportState: json['reportState']?.toString() ?? 'available',
        academicYear: json['academicYear']?.toString() ?? '',
        semester: json['semester']?.toString() ?? '',
        availableYears: (json['availableYears'] as List? ?? const [])
            .map((e) => e.toString())
            .toList(),
        availableSemesters: (json['availableSemesters'] as List? ?? const [])
            .map((e) => e.toString())
            .toList(),
        courses: (json['courses'] as List? ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(InternalMarksCourse.fromJson)
            .toList(),
      );
}

class AssessmentDetail {
  const AssessmentDetail({
    required this.detailState,
    required this.courseCode,
    required this.componentName,
    this.obtainedMarks,
    this.maximumMarks,
    this.isProvisional = false,
    this.statusMessage,
  });

  final String detailState;
  final String courseCode;
  final String componentName;
  final double? obtainedMarks;
  final double? maximumMarks;
  final bool isProvisional;
  final String? statusMessage;

  factory AssessmentDetail.fromJson(Map<String, dynamic> json) => AssessmentDetail(
        detailState: json['detailState']?.toString() ?? 'unavailable',
        courseCode: json['courseCode']?.toString() ?? '',
        componentName: json['componentName']?.toString() ?? '',
        obtainedMarks: (json['obtainedMarks'] as num?)?.toDouble(),
        maximumMarks: (json['maximumMarks'] as num?)?.toDouble(),
        isProvisional: json['isProvisional'] == true,
        statusMessage: json['statusMessage']?.toString(),
      );
}
