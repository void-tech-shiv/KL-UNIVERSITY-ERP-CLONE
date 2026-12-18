class StudentProfile {
  const StudentProfile({
    required this.universityId,
    this.photoUrl,
    this.fullName,
    this.email,
    this.dateOfBirth,
    this.admissionDate,
  });

  final String universityId;
  final String? photoUrl;
  final String? fullName;
  final String? email;
  final String? dateOfBirth;
  final String? admissionDate;

  factory StudentProfile.fromJson(Map<String, dynamic> json) {
    final p = json['profile'] as Map<String, dynamic>? ?? json;
    return StudentProfile(
      universityId: p['universityId']?.toString() ?? '',
      photoUrl: p['photoUrl']?.toString(),
      fullName: p['fullName']?.toString(),
      email: p['email']?.toString(),
      dateOfBirth: p['dateOfBirth']?.toString(),
      admissionDate: p['admissionDate']?.toString(),
    );
  }
}

class DisciplineRecord {
  const DisciplineRecord({
    required this.id,
    required this.incidentDescription,
    this.suspensionStartDate,
    this.suspensionEndDate,
    required this.academicYear,
    required this.punishmentDescription,
  });

  final String id;
  final String incidentDescription;
  final String? suspensionStartDate;
  final String? suspensionEndDate;
  final String academicYear;
  final String punishmentDescription;

  factory DisciplineRecord.fromJson(Map<String, dynamic> json) => DisciplineRecord(
        id: json['id']?.toString() ?? '',
        incidentDescription: json['incidentDescription']?.toString() ?? '',
        suspensionStartDate: json['suspensionStartDate']?.toString(),
        suspensionEndDate: json['suspensionEndDate']?.toString(),
        academicYear: json['academicYear']?.toString() ?? '',
        punishmentDescription: json['punishmentDescription']?.toString() ?? '',
      );
}

class DisciplineReport {
  const DisciplineReport({
    required this.upstreamVerified,
    required this.confirmedNoRecords,
    required this.records,
  });

  final bool upstreamVerified;
  final bool confirmedNoRecords;
  final List<DisciplineRecord> records;

  factory DisciplineReport.fromJson(Map<String, dynamic> json) => DisciplineReport(
        upstreamVerified: json['upstreamVerified'] == true,
        confirmedNoRecords: json['confirmedNoRecords'] == true,
        records: (json['records'] as List? ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(DisciplineRecord.fromJson)
            .toList(),
      );
}

class ProfileCourseComponent {
  const ProfileCourseComponent({
    required this.id,
    required this.ltps,
    required this.section,
    required this.facultyName,
    required this.year,
  });

  final String id;
  final String ltps;
  final String section;
  final String facultyName;
  final String year;

  factory ProfileCourseComponent.fromJson(Map<String, dynamic> json) =>
      ProfileCourseComponent(
        id: json['id']?.toString() ?? '',
        ltps: json['ltps']?.toString() ?? '',
        section: json['section']?.toString() ?? '',
        facultyName: json['facultyName']?.toString() ?? '',
        year: json['year']?.toString() ?? '',
      );
}

class ProfileCourseGroup {
  const ProfileCourseGroup({
    required this.groupKey,
    required this.year,
    required this.academicYear,
    required this.semester,
    required this.courseCode,
    required this.courseName,
    required this.components,
  });

  final String groupKey;
  final String year;
  final String academicYear;
  final String semester;
  final String courseCode;
  final String courseName;
  final List<ProfileCourseComponent> components;

  factory ProfileCourseGroup.fromJson(Map<String, dynamic> json) =>
      ProfileCourseGroup(
        groupKey: json['groupKey']?.toString() ?? '',
        year: json['year']?.toString() ?? '',
        academicYear: json['academicYear']?.toString() ?? '',
        semester: json['semester']?.toString() ?? '',
        courseCode: json['courseCode']?.toString() ?? '',
        courseName: json['courseName']?.toString() ?? '',
        components: (json['components'] as List? ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(ProfileCourseComponent.fromJson)
            .toList(),
      );
}

class ProfileCoursesReport {
  const ProfileCoursesReport({
    required this.currentAcademicYear,
    required this.currentSemester,
    required this.availableYears,
    required this.availableSemesters,
    required this.totalUniqueCourses,
    required this.totalLtpsRecords,
    required this.currentSemesterCourses,
    required this.academicYearsAvailable,
    required this.pagesFetched,
    required this.totalSourcePages,
    required this.groups,
  });

  final String currentAcademicYear;
  final String currentSemester;
  final List<String> availableYears;
  final List<String> availableSemesters;
  final int totalUniqueCourses;
  final int totalLtpsRecords;
  final int currentSemesterCourses;
  final int academicYearsAvailable;
  final int pagesFetched;
  final int totalSourcePages;
  final List<ProfileCourseGroup> groups;

  factory ProfileCoursesReport.fromJson(Map<String, dynamic> json) {
    final stats = json['stats'] as Map<String, dynamic>? ?? const {};
    final pag = json['pagination'] as Map<String, dynamic>? ?? const {};
    return ProfileCoursesReport(
      currentAcademicYear: json['currentAcademicYear']?.toString() ?? '',
      currentSemester: json['currentSemester']?.toString() ?? '',
      availableYears: (json['availableYears'] as List? ?? const [])
          .map((e) => e.toString())
          .toList(),
      availableSemesters: (json['availableSemesters'] as List? ?? const [])
          .map((e) => e.toString())
          .toList(),
      totalUniqueCourses: (stats['totalUniqueCourses'] as num?)?.toInt() ?? 0,
      totalLtpsRecords: (stats['totalLtpsRecords'] as num?)?.toInt() ?? 0,
      currentSemesterCourses: (stats['currentSemesterCourses'] as num?)?.toInt() ?? 0,
      academicYearsAvailable: (stats['academicYearsAvailable'] as num?)?.toInt() ?? 0,
      pagesFetched: (pag['pagesFetched'] as num?)?.toInt() ?? 0,
      totalSourcePages: (pag['totalSourcePages'] as num?)?.toInt() ?? 0,
      groups: (json['groups'] as List? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(ProfileCourseGroup.fromJson)
          .toList(),
    );
  }
}
