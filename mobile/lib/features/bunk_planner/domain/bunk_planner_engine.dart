import 'dart:math' as math;

import '../../../core/domain/ist_clock.dart';
import '../../../core/domain/ltps_calculator.dart';
import '../../attendance/domain/attendance_models.dart';
import '../../timetable/domain/timetable_models.dart';
import 'bunk_planner_models.dart';

/// Pure multi-day LTPS weighted bunk simulation engine.
/// Exact parity with `frontend/lib/bunk_planner_core.mjs`:
/// - Matches by courseCode + LTPS component (never display name).
/// - Uses actual session period units & component weights (L=1, T=0.5, P=0.5, S=0.25).
/// - Leaves `unplanned` sessions out of numerator/denominator changes.
class BunkPlannerEngine {
  BunkPlannerEngine._();

  static const int maxPlannerRangeDays = 45;
  static const double riskyBufferPp = 3.0;

  static ({List<String> dates, bool capped}) resolveDateRange({
    required PlannerDatePreset preset,
    String customStartIso = '',
    String customEndIso = '',
    int? nowMs,
  }) {
    final todayIso = IstClock.parts(nowMs).dateIso;
    var startIso = todayIso;
    var endIso = todayIso;
    var capped = false;

    switch (preset) {
      case PlannerDatePreset.today:
        break;
      case PlannerDatePreset.tomorrow:
        startIso = IstClock.addDaysIso(todayIso, 1);
        endIso = startIso;
      case PlannerDatePreset.next2:
        endIso = IstClock.addDaysIso(todayIso, 1);
      case PlannerDatePreset.next3:
        endIso = IstClock.addDaysIso(todayIso, 2);
      case PlannerDatePreset.next7:
        endIso = IstClock.addDaysIso(todayIso, 6);
      case PlannerDatePreset.custom:
        final validStart = IstClock.parseIsoDate(customStartIso) != null
            ? customStartIso
            : todayIso;
        final validEnd = IstClock.parseIsoDate(customEndIso) != null
            ? customEndIso
            : validStart;
        if (validStart.compareTo(validEnd) <= 0) {
          startIso = validStart;
          endIso = validEnd;
        } else {
          startIso = validEnd;
          endIso = validStart;
        }
        final span = IstClock.diffDaysInclusive(startIso, endIso);
        if (span > maxPlannerRangeDays) {
          endIso = IstClock.addDaysIso(startIso, maxPlannerRangeDays - 1);
          capped = true;
        }
    }

    final span = math.max(1, IstClock.diffDaysInclusive(startIso, endIso));
    final dates = List<String>.generate(
      span,
      (i) => IstClock.addDaysIso(startIso, i),
    );
    return (dates: dates, capped: capped);
  }

  static PlannerSimulationResult simulate({
    required List<AttendanceCourse> attendanceCourses,
    required TimetableReport timetable,
    required List<String> dates,
    required bool rangeCapped,
    required Map<String, PlanAction> actionsByItemId,
    required double targetPercent,
  }) {
    final byCode = <String, AttendanceCourse>{
      for (final c in attendanceCourses) c.code.trim().toUpperCase(): c,
    };

    // Group timetable slots once per weekday
    final sessionsByDay = <String, List<ClassSession>>{};
    for (final day in timetable.days) {
      sessionsByDay[day] = ClassSession.groupForDay(timetable.classes, day);
    }

    // Track cumulative deltas per course code across selected multi-day horizon
    final attendedDeltaW = <String, double>{};
    final conductedDeltaW = <String, double>{};
    final attendCountByCode = <String, int>{};
    final bunkCountByCode = <String, int>{};

    // First pass: accumulate multi-day plan totals per course
    final rawItemsByDate = <String, List<({String code, PlannedClassItem draft, double deltaW})>>{};

    for (final dateIso in dates) {
      final weekday = IstClock.weekdayForIso(dateIso);
      final daySessions = sessionsByDay[weekday] ?? const [];
      final dayList = <({String code, PlannedClassItem draft, double deltaW})>[];

      for (final s in daySessions) {
        final code = (s.courseCode ?? '').trim().toUpperCase();
        if (code.isEmpty) continue;
        final attCourse = byCode[code];
        final part = s.component;
        final weight = part?.weight ?? 0.0;
        final sessionDeltaW = s.periodCount * weight;
        final itemId = '$dateIso|$code|${part?.code ?? 'U'}|${s.startPeriod}';
        final action = actionsByItemId[itemId] ?? PlanAction.unplanned;

        final baseTotals = attCourse?.weightedTotals;
        final curPct = baseTotals?.percentage;
        double? singleAttendPct;
        double? singleBunkPct;
        if (baseTotals != null && sessionDeltaW > 0) {
          final newDen = baseTotals.weightedConducted + sessionDeltaW;
          singleAttendPct = newDen > 0
              ? 100.0 * (baseTotals.weightedAttended + sessionDeltaW) / newDen
              : null;
          singleBunkPct =
              newDen > 0 ? 100.0 * baseTotals.weightedAttended / newDen : null;
        }

        if (action == PlanAction.attend && sessionDeltaW > 0) {
          attendedDeltaW[code] = (attendedDeltaW[code] ?? 0) + sessionDeltaW;
          conductedDeltaW[code] = (conductedDeltaW[code] ?? 0) + sessionDeltaW;
          attendCountByCode[code] = (attendCountByCode[code] ?? 0) + 1;
        } else if (action == PlanAction.bunk && sessionDeltaW > 0) {
          conductedDeltaW[code] = (conductedDeltaW[code] ?? 0) + sessionDeltaW;
          bunkCountByCode[code] = (bunkCountByCode[code] ?? 0) + 1;
        }

        dayList.add((
          code: code,
          deltaW: sessionDeltaW,
          draft: PlannedClassItem(
            id: itemId,
            dateIso: dateIso,
            weekdayShort: weekday,
            courseCode: code,
            courseName: attCourse?.name ?? code,
            component: part,
            startPeriod: s.startPeriod,
            endPeriod: s.endPeriod,
            periodCount: s.periodCount,
            slotLabel: s.slotLabel,
            timeLabel: s.timeLabel(timetable.periodsInferred),
            room: s.room,
            section: s.section,
            currentPct: curPct,
            attendPct: singleAttendPct,
            bunkPct: singleBunkPct,
            action: action,
          ),
        ));
      }
      rawItemsByDate[dateIso] = dayList;
    }

    final itemsByDate = <String, List<PlannedClassItem>>{
      for (final e in rawItemsByDate.entries)
        e.key: e.value.map((x) => x.draft).toList(),
    };

    var totalBaseA = 0.0;
    var totalBaseT = 0.0;
    var totalProjA = 0.0;
    var totalProjT = 0.0;

    final summaries = <SimulatedSubjectSummary>[];
    for (final c in attendanceCourses) {
      final code = c.code.trim().toUpperCase();
      final base = c.weightedTotals;
      final addA = attendedDeltaW[code] ?? 0.0;
      final addT = conductedDeltaW[code] ?? 0.0;

      totalBaseA += base.weightedAttended;
      totalBaseT += base.weightedConducted;
      totalProjA += base.weightedAttended + addA;
      totalProjT += base.weightedConducted + addT;

      final projT = base.weightedConducted + addT;
      final projPct =
          projT > 0 ? 100.0 * (base.weightedAttended + addA) / projT : null;

      SubjectRiskStatus status = SubjectRiskStatus.unknown;
      if (projPct != null) {
        if (projPct < targetPercent - 1e-9) {
          status = SubjectRiskStatus.belowTarget;
        } else if (projPct < targetPercent + riskyBufferPp - 1e-9) {
          status = SubjectRiskStatus.risky;
        } else {
          status = SubjectRiskStatus.withinTarget;
        }
      }

      summaries.add(SimulatedSubjectSummary(
        courseCode: code,
        courseName: c.name,
        currentPct: base.percentage,
        projectedPct: projPct,
        attendedPlannedCount: attendCountByCode[code] ?? 0,
        bunkedPlannedCount: bunkCountByCode[code] ?? 0,
        riskStatus: status,
      ));
    }

    return PlannerSimulationResult(
      dateRange: dates,
      rangeCapped: rangeCapped,
      itemsByDate: itemsByDate,
      subjectSummaries: summaries,
      overallCurrentPct: totalBaseT > 0 ? 100.0 * totalBaseA / totalBaseT : null,
      overallProjectedPct: totalProjT > 0 ? 100.0 * totalProjA / totalProjT : null,
    );
  }
}
