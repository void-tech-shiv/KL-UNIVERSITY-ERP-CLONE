import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/domain/ist_clock.dart';
import '../../../core/domain/ltps_calculator.dart';
import '../../../core/domain/scheduling_engine.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/widgets/attendly_card.dart';
import '../../../core/widgets/skeleton_loader.dart';
import '../../../core/widgets/state_views.dart';
import '../../academic_session/presentation/academic_session_sheet.dart';
import '../../attendance/presentation/attendance_controller.dart';
import '../../notifications/presentation/notifications_controller.dart';
import '../domain/timetable_models.dart';
import 'timetable_controller.dart';

class TimetableScreen extends ConsumerStatefulWidget {
  const TimetableScreen({super.key});

  @override
  ConsumerState<TimetableScreen> createState() => _TimetableScreenState();
}

class _TimetableScreenState extends ConsumerState<TimetableScreen>
    with AutomaticKeepAliveClientMixin {
  TimetableReport? _lastNotifReport;

  @override
  bool get wantKeepAlive => true;

  @override
  void initState() {
    super.initState();
    Future.microtask(() {
      if (mounted) {
        ref.read(timetableControllerProvider.notifier).ensureLoaded();
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    super.build(context);
    final c = context.colors;
    final state = ref.watch(timetableControllerProvider);
    final ctrl = ref.read(timetableControllerProvider.notifier);
    final attCourses = ref.watch(attendanceControllerProvider).report?.courses ?? const [];

    if (state.report != null && !identical(_lastNotifReport, state.report)) {
      _lastNotifReport = state.report;
      final ttReport = state.report;
      Future.microtask(() {
        if (!mounted) return;
        ref.read(notificationsControllerProvider.notifier).syncFromAcademicData(
              timetable: ttReport,
              attendanceCourses: attCourses,
            );
      });
    }

    if (state.loadingTerms && state.terms == null) {
      return const SkeletonLoader(itemCount: 4, height: 108);
    }

    if (state.error != null && state.terms == null) {
      return ErrorStateView.fromError(
        state.error!,
        onRetry: () => ctrl.loadTermsAndReport(forceRefresh: true),
      );
    }

    final report = state.report;
    final days = ctrl.resolvedDisplayDays();
    final nameByCode = {
      for (final ac in attCourses) ac.code.trim().toUpperCase(): ac.name,
    };
    final sessionsByDay = report == null
        ? const <String, List<ClassSession>>{}
        : {
            for (final day in days)
              day: ClassSession.groupForDay(report.classes, day),
          };

    return RefreshIndicator(
      onRefresh: () => ctrl.loadTermsAndReport(forceRefresh: true),
      child: ListView(
        padding: const EdgeInsets.fromLTRB(14, 10, 14, 96),
        children: [
          if (state.syncedAtMs != null)
            Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: SyncStatusBanner(
                syncedAtMs: state.syncedAtMs!,
                isOfflineStale: state.isOfflineStale,
                onRefresh: () => ctrl.loadTermsAndReport(forceRefresh: true),
              ),
            ),
          if (state.terms != null)
            AttendlyCard(
              padding: const EdgeInsets.all(12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const AcademicSessionPill(compact: true),
                  const SizedBox(height: 10),
                  Row(
                    children: [
                      Expanded(
                        child: DropdownButtonFormField<String>(
                          key: ValueKey('tt_yr_${state.selectedYearValue}'),
                          initialValue: state.selectedYearValue.isEmpty
                              ? null
                              : state.selectedYearValue,
                          isExpanded: true,
                          decoration: const InputDecoration(
                            labelText: 'Academic Year',
                            isDense: true,
                          ),
                          items: state.terms!.years
                              .map((y) => DropdownMenuItem(
                                    value: y.value,
                                    child: Text(y.label, overflow: TextOverflow.ellipsis),
                                  ))
                              .toList(),
                          onChanged: state.isBusy
                              ? null
                              : (v) {
                                  if (v != null && state.selectedSemesterValue.isNotEmpty) {
                                    ctrl.fetchReport(
                                      yearValue: v,
                                      semesterValue: state.selectedSemesterValue,
                                    );
                                  }
                                },
                        ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: DropdownButtonFormField<String>(
                          key: ValueKey('tt_sem_${state.selectedSemesterValue}'),
                          initialValue: state.selectedSemesterValue.isEmpty
                              ? null
                              : state.selectedSemesterValue,
                          isExpanded: true,
                          decoration: const InputDecoration(
                            labelText: 'Semester',
                            isDense: true,
                          ),
                          items: state.terms!.semesters
                              .map((s) => DropdownMenuItem(
                                    value: s.value,
                                    child: Text(s.label, overflow: TextOverflow.ellipsis),
                                  ))
                              .toList(),
                          onChanged: state.isBusy
                              ? null
                              : (v) {
                                  if (v != null && state.selectedYearValue.isNotEmpty) {
                                    ctrl.fetchReport(
                                      yearValue: state.selectedYearValue,
                                      semesterValue: v,
                                    );
                                  }
                                },
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          const SizedBox(height: 10),
          if (state.loadingReport)
            const Padding(
              padding: EdgeInsets.only(bottom: 10),
              child: LinearProgressIndicator(minHeight: 3),
            ),
          if (report != null)
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: [
                  _DayChip(
                    label: 'Today',
                    selected: state.selectedDay == 'TODAY',
                    onTap: () => ctrl.setSelectedDay('TODAY'),
                  ),
                  const SizedBox(width: 6),
                  _DayChip(
                    label: 'All Days',
                    selected: state.selectedDay == 'ALL',
                    onTap: () => ctrl.setSelectedDay('ALL'),
                  ),
                  for (final day in report.days) ...[
                    const SizedBox(width: 6),
                    _DayChip(
                      label: day,
                      selected: state.selectedDay == day,
                      onTap: () => ctrl.setSelectedDay(day),
                    ),
                  ],
                ],
              ),
            ),
          const SizedBox(height: 10),
          if (state.loadingReport && report == null)
            const SkeletonLoader(itemCount: 3, height: 92)
          else if (state.error != null && report == null)
            AttendlyCard(
              padding: const EdgeInsets.all(14),
              child: ErrorStateView.fromError(
                state.error!,
                onRetry: () => ctrl.fetchReport(
                  yearValue: state.selectedYearValue,
                  semesterValue: state.selectedSemesterValue,
                  forceRefresh: true,
                ),
              ),
            )
          else if (report == null)
            const EmptyStateView(
              icon: Icons.calendar_today_outlined,
              title: 'Select Session',
              subtitle: 'Choose an academic year and semester above to load your weekly timetable.',
            )
          else if (days.isEmpty)
            const EmptyStateView(
              icon: Icons.event_available_rounded,
              title: 'No Classes Scheduled',
              subtitle: 'No classes found for the selected day filter.',
            )
          else
            for (final day in days) ...[
              Padding(
                padding: const EdgeInsets.only(top: 6, bottom: 8),
                child: Row(
                  children: [
                    Text(
                      IstClock.weekdayFullNames[day] ?? day,
                      style: Theme.of(context).textTheme.titleMedium,
                    ),
                    const Spacer(),
                    Text(
                      '${(sessionsByDay[day] ?? const []).length} sessions',
                      style: Theme.of(context).textTheme.bodySmall,
                    ),
                  ],
                ),
              ),
              for (final session in sessionsByDay[day] ?? const <ClassSession>[])
                Padding(
                  padding: const EdgeInsets.only(bottom: 10),
                  child: RepaintBoundary(
                    child: _SessionCard(
                      session: session,
                      subjectName: nameByCode[(session.courseCode ?? '').toUpperCase()],
                      periodsInferred: report.periodsInferred,
                      c: c,
                    ),
                  ),
                ),
            ],
        ],
      ),
    );
  }
}

class _DayChip extends StatelessWidget {
  const _DayChip({
    required this.label,
    required this.selected,
    required this.onTap,
  });

  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return ChoiceChip(
      label: Text(label),
      selected: selected,
      onSelected: (_) => onTap(),
    );
  }
}

class _SessionCard extends StatelessWidget {
  const _SessionCard({
    required this.session,
    required this.subjectName,
    required this.periodsInferred,
    required this.c,
  });

  final ClassSession session;
  final String? subjectName;
  final bool periodsInferred;
  final AttendlyColors c;

  @override
  Widget build(BuildContext context) {
    final status = SchedulingEngine.classifyTimedClass(
      dayShort: session.day,
      startPeriod: session.startPeriod,
      endPeriod: session.endPeriod,
      periodsInferred: periodsInferred,
    );

    final (bg, fg) = switch (status) {
      ScheduleEventStatus.ongoing => (c.successSoft, c.success),
      ScheduleEventStatus.startingSoon => (c.warningSoft, c.warning),
      ScheduleEventStatus.completed => (c.borderSubtle, c.textSecondary),
      ScheduleEventStatus.today => (c.sky, c.skyInk),
      ScheduleEventStatus.upcoming => (c.accentSoft, c.accentDark),
      _ => (c.borderSubtle, c.textSecondary),
    };

    final timeLabel = session.timeLabel(periodsInferred);

    return AttendlyCard(
      padding: const EdgeInsets.all(13),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            width: 58,
            padding: const EdgeInsets.symmetric(vertical: 8, horizontal: 6),
            decoration: BoxDecoration(
              color: c.accentSoft,
              borderRadius: BorderRadius.circular(12),
            ),
            child: Column(
              children: [
                Text(
                  session.slotLabel,
                  textAlign: TextAlign.center,
                  style: TextStyle(
                    fontWeight: FontWeight.w800,
                    fontSize: 12,
                    color: c.accentDark,
                  ),
                ),
                if (session.component != null) ...[
                  const SizedBox(height: 3),
                  Text(
                    session.component!.code,
                    style: TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.w700,
                      color: c.textSecondary,
                    ),
                  ),
                ],
              ],
            ),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  subjectName != null
                      ? '$subjectName (${session.courseCode ?? ''})'
                      : (session.courseCode ?? session.raw),
                  style: const TextStyle(
                    fontWeight: FontWeight.w700,
                    fontSize: 14,
                  ),
                ),
                const SizedBox(height: 4),
                Wrap(
                  spacing: 8,
                  runSpacing: 4,
                  children: [
                    if (timeLabel != null)
                      Text(timeLabel, style: Theme.of(context).textTheme.bodySmall),
                    if ((session.room ?? '').isNotEmpty)
                      Text(
                        'Room ${session.room}',
                        style: Theme.of(context).textTheme.bodySmall,
                      ),
                    if ((session.section ?? '').isNotEmpty)
                      Text(
                        session.section!,
                        style: Theme.of(context).textTheme.bodySmall,
                      ),
                  ],
                ),
                const SizedBox(height: 6),
                StatusPill(label: status.label, backgroundColor: bg, foregroundColor: fg),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
