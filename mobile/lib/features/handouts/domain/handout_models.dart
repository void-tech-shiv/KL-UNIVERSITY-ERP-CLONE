class HandoutTermOption {
  const HandoutTermOption({required this.value, required this.label});
  final String value;
  final String label;

  factory HandoutTermOption.fromJson(Map<String, dynamic> json) =>
      HandoutTermOption(
        value: json['value']?.toString() ?? '',
        label: json['label']?.toString() ?? '',
      );
}

class HandoutCourseItem {
  const HandoutCourseItem({
    required this.id,
    required this.courseCode,
    required this.courseName,
    required this.academicYear,
    required this.semester,
    required this.offeredBy,
    this.hasDetailLink = false,
    this.detailToken,
  });

  final String id;
  final String courseCode;
  final String courseName;
  final String academicYear;
  final String semester;
  final String offeredBy;
  final bool hasDetailLink;
  final String? detailToken;

  factory HandoutCourseItem.fromJson(Map<String, dynamic> json) =>
      HandoutCourseItem(
        id: json['id']?.toString() ?? '',
        courseCode: json['courseCode']?.toString() ?? '',
        courseName: json['courseName']?.toString() ?? '',
        academicYear: json['academicYear']?.toString() ?? '',
        semester: json['semester']?.toString() ?? '',
        offeredBy: json['offeredBy']?.toString() ?? '',
        hasDetailLink: json['hasDetailLink'] == true,
        detailToken: json['detailToken']?.toString(),
      );
}

class HandoutsListResponse {
  const HandoutsListResponse({
    required this.academicYear,
    required this.semester,
    required this.years,
    required this.semesters,
    required this.courses,
  });

  final String academicYear;
  final String semester;
  final List<HandoutTermOption> years;
  final List<HandoutTermOption> semesters;
  final List<HandoutCourseItem> courses;

  factory HandoutsListResponse.fromJson(Map<String, dynamic> json) =>
      HandoutsListResponse(
        academicYear: json['academicYear']?.toString() ?? '',
        semester: json['semester']?.toString() ?? '',
        years: (json['years'] as List? ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(HandoutTermOption.fromJson)
            .toList(),
        semesters: (json['semesters'] as List? ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(HandoutTermOption.fromJson)
            .toList(),
        courses: (json['courses'] as List? ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(HandoutCourseItem.fromJson)
            .toList(),
      );
}

class HandoutLabelValue {
  const HandoutLabelValue({required this.label, required this.value});
  final String label;
  final String value;

  factory HandoutLabelValue.fromJson(Map<String, dynamic> json) =>
      HandoutLabelValue(
        label: json['label']?.toString() ?? '',
        value: json['value']?.toString() ?? '',
      );
}

class HandoutSyllabusUnit {
  const HandoutSyllabusUnit({
    required this.title,
    required this.items,
    required this.text,
  });

  final String title;
  final List<String> items;
  final String text;

  factory HandoutSyllabusUnit.fromJson(Map<String, dynamic> json) =>
      HandoutSyllabusUnit(
        title: json['title']?.toString() ?? '',
        items: (json['items'] as List? ?? const []).map((e) => e.toString()).toList(),
        text: json['text']?.toString() ?? '',
      );
}

class HandoutSyllabusBlock {
  const HandoutSyllabusBlock({
    required this.title,
    required this.items,
    required this.text,
    required this.units,
  });

  final String title;
  final List<String> items;
  final String text;
  final List<HandoutSyllabusUnit> units;

  factory HandoutSyllabusBlock.fromJson(Map<String, dynamic> json) =>
      HandoutSyllabusBlock(
        title: json['title']?.toString() ?? '',
        items: (json['items'] as List? ?? const []).map((e) => e.toString()).toList(),
        text: json['text']?.toString() ?? '',
        units: (json['units'] as List? ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(HandoutSyllabusUnit.fromJson)
            .toList(),
      );
}

class HandoutCourseOutcome {
  const HandoutCourseOutcome({
    required this.co,
    required this.outcome,
    required this.po,
    required this.btl,
  });

  final String co;
  final String outcome;
  final String po;
  final String btl;

  factory HandoutCourseOutcome.fromJson(Map<String, dynamic> json) =>
      HandoutCourseOutcome(
        co: json['co']?.toString() ?? '',
        outcome: json['outcome']?.toString() ?? '',
        po: json['po']?.toString() ?? '',
        btl: json['btl']?.toString() ?? '',
      );
}

class HandoutProgramOutcome {
  const HandoutProgramOutcome({required this.po, required this.description});
  final String po;
  final String description;

  factory HandoutProgramOutcome.fromJson(Map<String, dynamic> json) =>
      HandoutProgramOutcome(
        po: json['po']?.toString() ?? '',
        description: json['description']?.toString() ?? '',
      );
}

class HandoutDeliverySessionRow {
  const HandoutDeliverySessionRow({
    required this.timeMin,
    required this.topic,
    required this.btl,
    required this.teachingMethod,
    required this.activeLearningMethod,
  });

  final String timeMin;
  final String topic;
  final String btl;
  final String teachingMethod;
  final String activeLearningMethod;

  factory HandoutDeliverySessionRow.fromJson(Map<String, dynamic> json) =>
      HandoutDeliverySessionRow(
        timeMin: json['timeMin']?.toString() ?? '',
        topic: json['topic']?.toString() ?? '',
        btl: json['btl']?.toString() ?? '',
        teachingMethod: json['teachingMethod']?.toString() ?? '',
        activeLearningMethod: json['activeLearningMethod']?.toString() ?? '',
      );
}

class HandoutDeliverySessionDetail {
  const HandoutDeliverySessionDetail({
    required this.sessionOutcome,
    required this.rows,
  });

  final String sessionOutcome;
  final List<HandoutDeliverySessionRow> rows;

  factory HandoutDeliverySessionDetail.fromJson(Map<String, dynamic> json) =>
      HandoutDeliverySessionDetail(
        sessionOutcome: json['sessionOutcome']?.toString() ?? '',
        rows: (json['rows'] as List? ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(HandoutDeliverySessionRow.fromJson)
            .toList(),
      );
}

class HandoutDeliveryPlan {
  const HandoutDeliveryPlan({
    required this.kind,
    required this.available,
    this.emptyMessage = '',
    required this.columns,
    required this.rows,
    required this.sessionDetails,
  });

  final String kind;
  final bool available;
  final String emptyMessage;
  final List<String> columns;
  final List<List<String>> rows;
  final List<HandoutDeliverySessionDetail> sessionDetails;

  factory HandoutDeliveryPlan.fromJson(Map<String, dynamic> json) =>
      HandoutDeliveryPlan(
        kind: json['kind']?.toString() ?? '',
        available: json['available'] == true,
        emptyMessage: json['emptyMessage']?.toString() ?? '',
        columns: (json['columns'] as List? ?? const []).map((e) => e.toString()).toList(),
        rows: (json['rows'] as List? ?? const [])
            .whereType<List>()
            .map((r) => r.map((c) => c.toString()).toList())
            .toList(),
        sessionDetails: (json['sessionDetails'] as List? ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(HandoutDeliverySessionDetail.fromJson)
            .toList(),
      );
}

class HandoutEvaluationItem {
  const HandoutEvaluationItem({
    required this.type,
    required this.component,
    required this.weightage,
    required this.maxMarks,
    required this.date,
    required this.duration,
    required this.coMapping,
  });

  final String type;
  final String component;
  final String weightage;
  final String maxMarks;
  final String date;
  final String duration;
  final String coMapping;

  factory HandoutEvaluationItem.fromJson(Map<String, dynamic> json) =>
      HandoutEvaluationItem(
        type: json['type']?.toString() ?? '',
        component: json['component']?.toString() ?? '',
        weightage: json['weightage']?.toString() ?? '',
        maxMarks: json['maxMarks']?.toString() ?? '',
        date: json['date']?.toString() ?? '',
        duration: json['duration']?.toString() ?? '',
        coMapping: json['coMapping']?.toString() ?? '',
      );
}

class HandoutFacultyMember {
  const HandoutFacultyMember({
    required this.name,
    required this.component,
    required this.sections,
    required this.consultationDays,
    required this.consultationTimings,
    required this.roomNo,
  });

  final String name;
  final String component;
  final String sections;
  final String consultationDays;
  final String consultationTimings;
  final String roomNo;

  factory HandoutFacultyMember.fromJson(Map<String, dynamic> json) =>
      HandoutFacultyMember(
        name: json['name']?.toString() ?? '',
        component: json['component']?.toString() ?? '',
        sections: json['sections']?.toString() ?? '',
        consultationDays: json['consultationDays']?.toString() ?? '',
        consultationTimings: json['consultationTimings']?.toString() ?? '',
        roomNo: json['roomNo']?.toString() ?? '',
      );
}

class HandoutPolicy {
  const HandoutPolicy({required this.title, required this.text});
  final String title;
  final String text;

  factory HandoutPolicy.fromJson(Map<String, dynamic> json) => HandoutPolicy(
        title: json['title']?.toString() ?? '',
        text: json['text']?.toString() ?? '',
      );
}

class HandoutDetail {
  const HandoutDetail({
    required this.courseCode,
    required this.courseName,
    required this.ltps,
    required this.credits,
    required this.department,
    required this.overviewRows,
    required this.syllabusRaw,
    required this.syllabusBlocks,
    required this.referenceRows,
    required this.outcomes,
    required this.programOutcomes,
    required this.deliveryPlans,
    required this.evaluation,
    required this.policies,
    required this.faculty,
  });

  final String courseCode;
  final String courseName;
  final String ltps;
  final String credits;
  final String department;
  final List<HandoutLabelValue> overviewRows;
  final String syllabusRaw;
  final List<HandoutSyllabusBlock> syllabusBlocks;
  final List<HandoutLabelValue> referenceRows;
  final List<HandoutCourseOutcome> outcomes;
  final List<HandoutProgramOutcome> programOutcomes;
  final List<HandoutDeliveryPlan> deliveryPlans;
  final List<HandoutEvaluationItem> evaluation;
  final List<HandoutPolicy> policies;
  final List<HandoutFacultyMember> faculty;

  factory HandoutDetail.fromJson(Map<String, dynamic> json) => HandoutDetail(
        courseCode: json['courseCode']?.toString() ?? '',
        courseName: json['courseName']?.toString() ?? '',
        ltps: json['ltps']?.toString() ?? '',
        credits: json['credits']?.toString() ?? '',
        department: json['department']?.toString() ?? '',
        overviewRows: (json['overviewRows'] as List? ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(HandoutLabelValue.fromJson)
            .toList(),
        syllabusRaw: json['syllabusRaw']?.toString() ?? '',
        syllabusBlocks: (json['syllabusBlocks'] as List? ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(HandoutSyllabusBlock.fromJson)
            .toList(),
        referenceRows: (json['referenceRows'] as List? ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(HandoutLabelValue.fromJson)
            .toList(),
        outcomes: (json['outcomes'] as List? ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(HandoutCourseOutcome.fromJson)
            .toList(),
        programOutcomes: (json['programOutcomes'] as List? ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(HandoutProgramOutcome.fromJson)
            .toList(),
        deliveryPlans: (json['deliveryPlans'] as List? ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(HandoutDeliveryPlan.fromJson)
            .toList(),
        evaluation: (json['evaluation'] as List? ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(HandoutEvaluationItem.fromJson)
            .toList(),
        policies: (json['policies'] as List? ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(HandoutPolicy.fromJson)
            .toList(),
        faculty: (json['faculty'] as List? ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(HandoutFacultyMember.fromJson)
            .toList(),
      );
}
