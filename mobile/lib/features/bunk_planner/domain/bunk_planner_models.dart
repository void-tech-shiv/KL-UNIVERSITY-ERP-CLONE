import '../../../core/domain/ltps_calculator.dart';

enum PlannerDatePreset { today, tomorrow, next2, next3, next7, custom }

enum PlanAction { attend, bunk, unplanned }

enum SubjectRiskStatus { withinTarget, risky, belowTarget, unknown }

extension SubjectRiskStatusX on SubjectRiskStatus {
  String get label => switch (this) {
        SubjectRiskStatus.withinTarget => 'WITHIN TARGET',
        SubjectRiskStatus.risky => 'RISKY',
        SubjectRiskStatus.belowTarget => 'BELOW TARGET',
        SubjectRiskStatus.unknown => 'UNKNOWN',
      };
}

class PlannedClassItem {
  const PlannedClassItem({
    required this.id,
    required this.dateIso,
    required this.weekdayShort,
    required this.courseCode,
    required this.courseName,
    required this.component,
    required this.startPeriod,
    required this.endPeriod,
    required this.periodCount,
    required this.slotLabel,
    this.timeLabel,
    this.room,
    this.section,
    required this.currentPct,
    required this.attendPct,
    required this.bunkPct,
    required this.action,
  });

  final String id;
  final String dateIso;
  final String weekdayShort;
  final String courseCode;
  final String courseName;
  final LtpsPart? component;
  final int startPeriod;
  final int endPeriod;
  final int periodCount;
  final String slotLabel;
  final String? timeLabel;
  final String? room;
  final String? section;
  final double? currentPct;
  final double? attendPct;
  final double? bunkPct;
  final PlanAction action;

  double? get predictedImpactPp {
    if (currentPct == null) return null;
    if (action == PlanAction.attend && attendPct != null) {
      return attendPct! - currentPct!;
    }
    if (action == PlanAction.bunk && bunkPct != null) {
      return bunkPct! - currentPct!;
    }
    return 0;
  }
}

class SimulatedSubjectSummary {
  const SimulatedSubjectSummary({
    required this.courseCode,
    required this.courseName,
    required this.currentPct,
    required this.projectedPct,
    required this.attendedPlannedCount,
    required this.bunkedPlannedCount,
    required this.riskStatus,
  });

  final String courseCode;
  final String courseName;
  final double? currentPct;
  final double? projectedPct;
  final int attendedPlannedCount;
  final int bunkedPlannedCount;
  final SubjectRiskStatus riskStatus;
}

class PlannerSimulationResult {
  const PlannerSimulationResult({
    required this.dateRange,
    required this.rangeCapped,
    required this.itemsByDate,
    required this.subjectSummaries,
    required this.overallCurrentPct,
    required this.overallProjectedPct,
  });

  final List<String> dateRange;
  final bool rangeCapped;
  final Map<String, List<PlannedClassItem>> itemsByDate;
  final List<SimulatedSubjectSummary> subjectSummaries;
  final double? overallCurrentPct;
  final double? overallProjectedPct;
}
