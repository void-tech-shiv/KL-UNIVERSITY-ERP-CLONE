import '../../../core/domain/ltps_calculator.dart';
import '../../../core/domain/scheduling_engine.dart';

class TermOption {
  const TermOption({required this.value, required this.label});
  final String value;
  final String label;

  factory TermOption.fromJson(Map<String, dynamic> json) => TermOption(
        value: json['value']?.toString() ?? '',
        label: json['label']?.toString() ?? '',
      );
}

class TimetableTerms {
  const TimetableTerms({required this.years, required this.semesters});
  final List<TermOption> years;
  final List<TermOption> semesters;

  factory TimetableTerms.fromJson(Map<String, dynamic> json) => TimetableTerms(
        years: (json['years'] as List? ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(TermOption.fromJson)
            .toList(),
        semesters: (json['semesters'] as List? ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(TermOption.fromJson)
            .toList(),
      );
}

class TimetableSlot {
  const TimetableSlot({
    required this.day,
    required this.period,
    required this.raw,
    this.courseCode,
    this.component,
    this.section,
    this.room,
  });

  final String day;
  final int period;
  final String raw;
  final String? courseCode;
  final LtpsPart? component;
  final String? section;
  final String? room;

  factory TimetableSlot.fromJson(Map<String, dynamic> json) => TimetableSlot(
        day: json['day']?.toString() ?? '',
        period: (json['period'] as num?)?.toInt() ?? 0,
        raw: json['raw']?.toString() ?? '',
        courseCode: json['courseCode']?.toString(),
        component: LtpsPartX.tryParse(json['component']?.toString()),
        section: json['section']?.toString(),
        room: json['room']?.toString(),
      );
}

class ClassSession {
  const ClassSession({
    required this.day,
    required this.startPeriod,
    required this.endPeriod,
    required this.periodCount,
    required this.raw,
    this.courseCode,
    this.component,
    this.section,
    this.room,
  });

  final String day;
  final int startPeriod;
  final int endPeriod;
  final int periodCount;
  final String raw;
  final String? courseCode;
  final LtpsPart? component;
  final String? section;
  final String? room;

  String get slotLabel =>
      startPeriod == endPeriod ? 'S$startPeriod' : 'S$startPeriod – S$endPeriod';

  String? timeLabel(bool periodsInferred) {
    if (periodsInferred) return null;
    final start = SchedulingEngine.referenceSlotMap[startPeriod];
    final end = SchedulingEngine.referenceSlotMap[endPeriod];
    if (start == null || end == null) return null;
    return '${start.start} – ${end.end}';
  }

  /// Groups only strictly adjacent periods holding identical lesson metadata.
  static List<ClassSession> groupForDay(List<TimetableSlot> slots, String day) {
    String norm(String? v) =>
        (v ?? '').replaceAll(RegExp(r'\s+'), ' ').trim().toLowerCase();

    final forDay = slots.where((s) => s.day == day && s.period >= 1).toList()
      ..sort((a, b) => a.period.compareTo(b.period));

    final result = <ClassSession>[];
    for (final slot in forDay) {
      if (result.isNotEmpty) {
        final last = result.last;
        final same = slot.period == last.endPeriod + 1 &&
            norm(last.courseCode) == norm(slot.courseCode) &&
            last.component == slot.component &&
            norm(last.section) == norm(slot.section) &&
            norm(last.room) == norm(slot.room) &&
            norm(last.raw) == norm(slot.raw);
        if (same) {
          result[result.length - 1] = ClassSession(
            day: last.day,
            startPeriod: last.startPeriod,
            endPeriod: slot.period,
            periodCount: last.periodCount + 1,
            raw: last.raw,
            courseCode: last.courseCode,
            component: last.component,
            section: last.section,
            room: last.room,
          );
          continue;
        }
      }
      result.add(ClassSession(
        day: slot.day,
        startPeriod: slot.period,
        endPeriod: slot.period,
        periodCount: 1,
        raw: slot.raw,
        courseCode: slot.courseCode,
        component: slot.component,
        section: slot.section,
        room: slot.room,
      ));
    }
    return result;
  }
}

class TimetableReport {
  const TimetableReport({
    required this.academicYear,
    required this.semester,
    required this.days,
    required this.periods,
    required this.classes,
    required this.periodsInferred,
  });

  final String academicYear;
  final String semester;
  final List<String> days;
  final List<int> periods;
  final List<TimetableSlot> classes;
  final bool periodsInferred;

  factory TimetableReport.fromJson(Map<String, dynamic> json) => TimetableReport(
        academicYear: json['academicYear']?.toString() ?? '',
        semester: json['semester']?.toString() ?? '',
        days: (json['days'] as List? ?? const []).map((e) => e.toString()).toList(),
        periods: (json['periods'] as List? ?? const [])
            .whereType<num>()
            .map((e) => e.toInt())
            .toList(),
        classes: (json['classes'] as List? ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(TimetableSlot.fromJson)
            .toList(),
        periodsInferred: json['periodsInferred'] == true,
      );
}
