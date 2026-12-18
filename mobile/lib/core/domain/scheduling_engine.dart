import 'ist_clock.dart';

enum ScheduleEventStatus {
  upcoming,
  today,
  startingSoon,
  ongoing,
  completed,
  cancelled,
  timeUnavailable,
}

enum ExamDateCategory { today, upcoming, past, unknown }

extension ScheduleEventStatusX on ScheduleEventStatus {
  String get label => switch (this) {
        ScheduleEventStatus.upcoming => 'Upcoming',
        ScheduleEventStatus.today => 'Today',
        ScheduleEventStatus.startingSoon => 'Starting Soon',
        ScheduleEventStatus.ongoing => 'Ongoing',
        ScheduleEventStatus.completed => 'Completed',
        ScheduleEventStatus.cancelled => 'Cancelled',
        ScheduleEventStatus.timeUnavailable => 'Time unavailable',
      };
}

class ReferenceSlotTiming {
  const ReferenceSlotTiming(this.start, this.end);
  final String start;
  final String end;
}

class SchedulingEngine {
  SchedulingEngine._();

  static const int startingSoonMinutes = 15;

  /// Verified KLU reference period clock timings (used when verified period numbers match).
  static const Map<int, ReferenceSlotTiming> referenceSlotMap = {
    1: ReferenceSlotTiming('7:10 AM', '8:00 AM'),
    2: ReferenceSlotTiming('8:00 AM', '8:50 AM'),
    3: ReferenceSlotTiming('9:20 AM', '10:10 AM'),
    4: ReferenceSlotTiming('10:10 AM', '11:00 AM'),
    5: ReferenceSlotTiming('11:10 AM', '12:00 PM'),
    6: ReferenceSlotTiming('12:00 PM', '12:50 PM'),
    7: ReferenceSlotTiming('1:00 PM', '1:50 PM'),
    8: ReferenceSlotTiming('1:50 PM', '2:40 PM'),
    9: ReferenceSlotTiming('2:40 PM', '3:30 PM'),
    10: ReferenceSlotTiming('3:40 PM', '4:20 PM'),
    11: ReferenceSlotTiming('4:20 PM', '5:30 PM'),
  };

  static ScheduleEventStatus classifyTimedClass({
    required String dayShort,
    required int startPeriod,
    required int endPeriod,
    required bool periodsInferred,
    bool cancelled = false,
    int? nowMs,
  }) {
    if (cancelled) return ScheduleEventStatus.cancelled;
    if (periodsInferred) return ScheduleEventStatus.timeUnavailable;

    final startSlot = referenceSlotMap[startPeriod];
    final endSlot = referenceSlotMap[endPeriod];
    if (startSlot == null || endSlot == null) {
      return ScheduleEventStatus.timeUnavailable;
    }

    final parts = IstClock.parts(nowMs);
    if (parts.weekdayShort.toLowerCase() != dayShort.toLowerCase()) {
      return ScheduleEventStatus.upcoming;
    }

    final startMin = IstClock.parseClockTimeMinutes(startSlot.start);
    final endMin = IstClock.parseClockTimeMinutes(endSlot.end);
    if (startMin == null || endMin == null) {
      return ScheduleEventStatus.timeUnavailable;
    }

    final nowMin = parts.totalMinutes;
    if (nowMin >= endMin) return ScheduleEventStatus.completed;
    if (nowMin >= startMin) return ScheduleEventStatus.ongoing;
    if (startMin - nowMin <= startingSoonMinutes) {
      return ScheduleEventStatus.startingSoon;
    }
    return ScheduleEventStatus.today;
  }

  /// Mutually exclusive Asia/Kolkata date-based exam classification (matching Web & APK).
  /// Never merges Today into Upcoming; never fabricates AM/PM exam timestamps.
  static ExamDateCategory classifyExamByDate(String rawDate, [int? nowMs]) {
    final normalized = IstClock.normalizeExamDateIso(rawDate);
    if (normalized == null) return ExamDateCategory.unknown;
    final todayIso = IstClock.parts(nowMs).dateIso;
    final cmp = normalized.compareTo(todayIso);
    if (cmp == 0) return ExamDateCategory.today;
    if (cmp > 0) return ExamDateCategory.upcoming;
    return ExamDateCategory.past;
  }
}
