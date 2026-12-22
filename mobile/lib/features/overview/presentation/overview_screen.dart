import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/domain/ist_clock.dart';
import '../../../core/domain/ltps_calculator.dart';
import '../../../core/domain/scheduling_engine.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/theme/attendly_tokens.dart';
import '../../../core/utils/text_format.dart';
import '../../../core/widgets/attendly_avatar.dart';
import '../../../core/widgets/attendly_card.dart';
import '../../../core/widgets/state_views.dart';
import '../../../core/widgets/v10_primitives.dart';
import '../../academic_session/presentation/academic_session_controller.dart';
import '../../academic_session/presentation/academic_session_sheet.dart';
import '../../ads/presentation/sponsored_ad_card.dart';
import '../../attendance/presentation/attendance_controller.dart';
import '../../auth/presentation/auth_controller.dart';
import '../../exam_seating/presentation/seating_controller.dart';
import '../../profile/presentation/profile_controller.dart';
import '../../settings/presentation/settings_controller.dart';
import '../../timetable/domain/timetable_models.dart';
import '../../timetable/presentation/timetable_controller.dart';

class OverviewScreen extends ConsumerStatefulWidget {
  const OverviewScreen({
    super.key,
    required this.onNavigateTab,
  });

  final void Function(String tabId) onNavigateTab;

  @override
  ConsumerState<OverviewScreen> createState() => _OverviewScreenState();
}

class _OverviewScreenState extends ConsumerState<OverviewScreen>
    with AutomaticKeepAliveClientMixin {
  @override
  bool get wantKeepAlive => true;

  @override
  void initState() {
    super.initState();
    Future.microtask(_loadOverviewSequentially);
  }

  Future<void> _loadOverviewSequentially({bool forceRefresh = false}) async {
    await ref.read(profileControllerProvider.notifier).loadOverview(
          forceRefresh: forceRefresh,
        );
    if (!mounted) return;
    await ref.read(attendanceControllerProvider.notifier).ensureLoaded(
          forceRefresh: forceRefresh,
        );
    if (!mounted) return;
    await ref.read(timetableControllerProvider.notifier).ensureLoaded(
          forceRefresh: forceRefresh,
        );
  }

  Future<void> _refreshAll() => _loadOverviewSequentially(forceRefresh: true);

  @override
  Widget build(BuildContext context) {
    super.build(context);
    final c = context.colors;
    final session = ref.watch(authControllerProvider);
    final nickname = ref.watch(settingsControllerProvider.select((s) => s.nickname)).trim();
    final academicSession = ref.watch(academicSessionProvider);
    final profile = ref.watch(profileControllerProvider.select((s) => s.profile));
    final attReport = ref.watch(attendanceControllerProvider.select((s) => s.report));
    final attLoading = ref.watch(attendanceControllerProvider.select((s) => s.loadingReport || s.loadingTerms));
    final attSyncedAtMs = ref.watch(attendanceControllerProvider.select((s) => s.syncedAtMs));
    final targetPercent = ref.watch(attendanceControllerProvider.select((s) => s.targetPercent));
    final ttReport = ref.watch(timetableControllerProvider.select((s) => s.report));
    final ttLoading = ref.watch(timetableControllerProvider.select((s) => s.loadingReport || s.loadingTerms));
    final ttError = ref.watch(timetableControllerProvider.select((s) => s.error));
    final ttSyncedAtMs = ref.watch(timetableControllerProvider.select((s) => s.syncedAtMs));
    final seatingReport = ref.watch(seatingControllerProvider.select((s) => s.report));

    final fullName = (profile?.fullName ?? '').trim();
    final displayName = AttendlyTextFormat.formatGreetingName(nickname, fullName);

    double? overallPct;
    double sumAttended = 0;
    double sumConducted = 0;
    int belowTargetCount = 0;
    final subjectNames = <String, String>{};
    final sortedCourses = <({String name, String code, double? pct})>[];

    if (attReport != null && attReport.courses.isNotEmpty) {
      for (final course in attReport.courses) {
        subjectNames[course.code.trim().toUpperCase()] = course.name;
        final tot = course.weightedTotals;
        sumAttended += tot.weightedAttended;
        sumConducted += tot.weightedConducted;
        sortedCourses.add((name: course.name, code: course.code, pct: tot.percentage));
        if (tot.percentage != null && tot.percentage! < targetPercent) {
          belowTargetCount++;
        }
      }
      if (sumConducted > 0) overallPct = 100.0 * sumAttended / sumConducted;
      sortedCourses.sort((a, b) => (a.pct ?? 999).compareTo(b.pct ?? 999));
    }

    final marginPct = overallPct != null ? (overallPct - targetPercent).abs().toStringAsFixed(2) : null;
    final overallPlan = sumConducted > 0
        ? LtpsCalculator.projection(
            weightedAttended: sumAttended,
            weightedConducted: sumConducted,
            targetPercent: targetPercent,
            part: LtpsPart.l,
          )
        : null;

    final todayShort = IstClock.parts().weekdayShort;
    final todaySessions = ttReport != null
        ? ClassSession.groupForDay(ttReport.classes, todayShort)
        : const <ClassSession>[];

    final seatingSummary = seatingReport != null
        ? SeatingController.summarize(seatingReport.records)
        : null;

    final latestSyncMs = (attSyncedAtMs ?? 0) > (ttSyncedAtMs ?? 0)
        ? attSyncedAtMs
        : ttSyncedAtMs;

    final isDanger = overallPct != null && overallPct < targetPercent;

    return RefreshIndicator(
      onRefresh: _refreshAll,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(16, 14, 16, 96),
        children: [
          // Section A — Personalized Greeting & Session Switcher
          Row(
            children: [
              AttendlyAvatar(
                photoUrl: profile?.photoUrl,
                displayName: fullName.isNotEmpty ? fullName : displayName,
                size: 40,
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Welcome, $displayName',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: Theme.of(context).textTheme.headlineMedium,
                    ),
                    const SizedBox(height: 2),
                    Text(
                      '${IstClock.formatAcademicDateShort(IstClock.parts().dateIso)}${academicSession != null ? ' • ${academicSession.academicYear}' : ''}',
                      style: Theme.of(context).textTheme.bodySmall,
                    ),
                  ],
                ),
              ),
              IconButton(
                tooltip: 'Refresh Overview',
                onPressed: _refreshAll,
                icon: const Icon(Icons.refresh_rounded, size: 20),
              ),
            ],
          ),
          const SizedBox(height: 10),
          const AcademicSessionPill(),
          if (session.isOfflineMode) ...[
            const SizedBox(height: 10),
            SyncStatusBanner(
              syncedAtMs: latestSyncMs ?? 0,
              isOfflineStale: true,
            ),
          ],
          const SizedBox(height: 12),
          const SponsoredAdCard(placement: 'mobile_dashboard'),
          const SizedBox(height: 12),

          // Section B1 — Primary Attendance Hero Card
          RepaintBoundary(
            child: AttendlyCard(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          'Overall Attendance',
                          style: TextStyle(
                            fontSize: 13,
                            fontWeight: FontWeight.w500,
                            color: c.textSecondary,
                          ),
                        ),
                      ),
                      if (overallPct != null)
                        isDanger
                            ? StatusPill.danger(context, 'Needs attention')
                            : StatusPill.success(context, 'Above target'),
                    ],
                  ),
                  const SizedBox(height: 6),
                  Wrap(
                    spacing: 10,
                    runSpacing: 4,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: [
                      Text(
                        attLoading && attReport == null
                            ? '...'
                            : LtpsCalculator.formatPct(overallPct),
                        style: AttendlyType.stat(context, color: c.textPrimary),
                      ),
                      Text(
                        'Target ${targetPercent.round()}%',
                        style: Theme.of(context).textTheme.bodySmall,
                      ),
                    ],
                  ),
                  const SizedBox(height: 12),
                  ClipRRect(
                    borderRadius: BorderRadius.circular(999),
                    child: LinearProgressIndicator(
                      value: ((overallPct ?? 0) / 100).clamp(0.0, 1.0),
                      minHeight: 8,
                      backgroundColor: c.borderSubtle,
                      valueColor: AlwaysStoppedAnimation(
                        isDanger ? c.danger : c.accent,
                      ),
                    ),
                  ),
                  const SizedBox(height: 10),
                  if (overallPct != null && marginPct != null) ...[
                    Text(
                      overallPct >= targetPercent
                          ? '$marginPct percentage points above target.'
                          : '$marginPct percentage points below target.',
                      style: TextStyle(fontSize: 13, color: c.textSecondary),
                    ),
                    const SizedBox(height: 3),
                    Text(
                      belowTargetCount > 0
                          ? '$belowTargetCount ${belowTargetCount == 1 ? 'subject needs' : 'subjects need'} attention. Overall estimate only; subject limits vary.'
                          : (overallPlan != null && overallPlan.canMiss > 0
                              ? '${overallPlan.canMiss} lecture classes available overall. Overall estimate only.'
                              : 'All subjects meet your target.'),
                      style: TextStyle(fontSize: 13, fontWeight: FontWeight.w500, color: c.textPrimary),
                    ),
                  ] else
                    Text(
                      attLoading ? 'Loading your attendance records...' : 'Pull down or sync to view attendance details.',
                      style: Theme.of(context).textTheme.bodySmall,
                    ),
                  const SizedBox(height: 14),
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [
                      FilledButton.icon(
                        onPressed: () => widget.onNavigateTab('bunk-planner'),
                        icon: const Icon(Icons.calculate_outlined, size: 17),
                        label: const Text('Bunk Planner'),
                      ),
                      OutlinedButton(
                        onPressed: () => widget.onNavigateTab('attendance'),
                        child: const Text('Details'),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 12),

          // Section B2 — Today's Schedule Timeline
          RepaintBoundary(
            child: AttendlyCard(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  AttendlySectionHeader(
                    title: "Today's Schedule",
                    subtitle: ttReport == null
                        ? (ttError != null ? 'Unavailable' : 'Current session')
                        : '${IstClock.weekdayFullNames[todayShort] ?? todayShort} • ${todaySessions.length} classes',
                    trailing: TextButton(
                      onPressed: () => widget.onNavigateTab('timetable'),
                      child: const Text('Full Schedule'),
                    ),
                  ),
                  const SizedBox(height: 8),
                  if (ttLoading && ttReport == null)
                    const LinearProgressIndicator(minHeight: 3)
                  else if (ttError != null && ttReport == null)
                    AttendlyInlineBanner(
                      tone: AttendlyBannerTone.warning,
                      message: 'Unavailable • Open Timetable to choose session or retry.',
                      actionLabel: 'Open',
                      onAction: () => widget.onNavigateTab('timetable'),
                    )
                  else if (todaySessions.isEmpty)
                    Text(
                      'No classes scheduled today.',
                      style: Theme.of(context).textTheme.bodySmall,
                    )
                  else ...[
                    for (final item in todaySessions.take(4)) ...[
                      Builder(
                        builder: (context) {
                          final status = SchedulingEngine.classifyTimedClass(
                            dayShort: item.day,
                            startPeriod: item.startPeriod,
                            endPeriod: item.endPeriod,
                            periodsInferred: ttReport?.periodsInferred ?? true,
                          );
                          final rawName = subjectNames[(item.courseCode ?? '').toUpperCase()] ??
                              item.courseCode ??
                              'Class';
                          final name = AttendlyTextFormat.formatCourseTitle(rawName);
                          final timeText = item.timeLabel(ttReport?.periodsInferred ?? true) ?? 'Time unavailable';
                          return Container(
                            margin: const EdgeInsets.only(bottom: 8),
                            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                            decoration: BoxDecoration(
                              color: c.cardSubtle,
                              borderRadius: BorderRadius.circular(10),
                              border: Border.all(color: c.borderSubtle),
                            ),
                            child: Row(
                              children: [
                                Container(
                                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 5),
                                  decoration: BoxDecoration(
                                    color: c.accentSoft,
                                    borderRadius: BorderRadius.circular(8),
                                  ),
                                  child: Text(
                                    item.slotLabel,
                                    style: TextStyle(
                                      fontSize: 11.5,
                                      fontWeight: FontWeight.w700,
                                      fontFeatures: AttendlyType.tabular,
                                      color: c.accent,
                                    ),
                                  ),
                                ),
                                const SizedBox(width: 10),
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      Text(
                                        name,
                                        maxLines: 1,
                                        overflow: TextOverflow.ellipsis,
                                        style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600),
                                      ),
                                      Text(
                                        [
                                          timeText,
                                          if ((item.room ?? '').isNotEmpty) 'Room ${item.room}',
                                        ].join(' · '),
                                        style: Theme.of(context).textTheme.bodySmall,
                                      ),
                                    ],
                                  ),
                                ),
                                const SizedBox(width: 6),
                                if (status != ScheduleEventStatus.timeUnavailable)
                                  status == ScheduleEventStatus.ongoing
                                      ? StatusPill.success(context, status.label)
                                      : StatusPill.info(context, status.label),
                              ],
                            ),
                          );
                        },
                      ),
                    ],
                  ],
                ],
              ),
            ),
          ),
          const SizedBox(height: 12),

          // Section C — Compact Academic Summary Row (intrinsic sizing)
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: AttendlyStatTile(
                  label: 'Exam Seating',
                  value: seatingSummary == null
                      ? 'View'
                      : '${seatingSummary.today + seatingSummary.upcoming}',
                  subtitle: seatingSummary == null
                      ? 'Check exam rooms'
                      : (seatingSummary.nearest != null
                          ? 'Room ${seatingSummary.nearest!.roomNo}'
                          : 'No upcoming exams'),
                  icon: Icons.event_seat_outlined,
                  onTap: () => widget.onNavigateTab('seating'),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: AttendlyStatTile(
                  label: 'Modules',
                  value: attReport == null ? '—' : '${attReport.courses.length}',
                  subtitle: 'Courses synced',
                  icon: Icons.school_outlined,
                  onTap: () => widget.onNavigateTab('cgpa'),
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),

          // Section D — Subject-Wise Attendance / Subjects Requiring Attention
          if (sortedCourses.isNotEmpty)
            AttendlyCard(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  AttendlySectionHeader(
                    title: belowTargetCount > 0
                        ? 'Subjects Requiring Attention'
                        : 'Subject-Wise Attendance',
                    subtitle: belowTargetCount > 0
                        ? '$belowTargetCount ${belowTargetCount == 1 ? 'subject' : 'subjects'} below ${targetPercent.round()}%'
                        : 'All subjects meet your ${targetPercent.round()}% target',
                    trailing: TextButton(
                      onPressed: () => widget.onNavigateTab('attendance'),
                      child: const Text('View All'),
                    ),
                  ),
                  const SizedBox(height: 8),
                  for (final row in (belowTargetCount > 0
                          ? sortedCourses.where((r) => (r.pct ?? 100) < targetPercent)
                          : sortedCourses)
                      .take(5))
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 6),
                      child: Row(
                        children: [
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  AttendlyTextFormat.formatCourseTitle(row.name),
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w500),
                                ),
                                Text(
                                  row.code,
                                  style: Theme.of(context).textTheme.bodySmall,
                                ),
                              ],
                            ),
                          ),
                          const SizedBox(width: 10),
                          Text(
                            LtpsCalculator.formatPct(row.pct),
                            style: TextStyle(
                              fontSize: 14,
                              fontWeight: FontWeight.w700,
                              fontFeatures: AttendlyType.tabular,
                              color: (row.pct ?? 100) < targetPercent ? c.danger : c.success,
                            ),
                          ),
                        ],
                      ),
                    ),
                ],
              ),
            ),

          const SizedBox(height: 12),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              ActionChip(
                avatar: const Icon(Icons.assignment_outlined, size: 16),
                label: const Text('Internal Marks'),
                onPressed: () => widget.onNavigateTab('internals'),
              ),
              ActionChip(
                avatar: const Icon(Icons.school_outlined, size: 16),
                label: const Text('CGPA & Credits'),
                onPressed: () => widget.onNavigateTab('cgpa'),
              ),
              ActionChip(
                avatar: const Icon(Icons.account_balance_wallet_outlined, size: 16),
                label: const Text('Fee Payments'),
                onPressed: () => widget.onNavigateTab('payments'),
              ),
              ActionChip(
                avatar: const Icon(Icons.person_outline_rounded, size: 16),
                label: const Text('Profile'),
                onPressed: () => widget.onNavigateTab('profile'),
              ),
            ],
          ),
        ],
      ),
    );
  }
}
