import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/domain/ist_clock.dart';
import '../../../core/domain/ltps_calculator.dart';
import '../../../core/domain/scheduling_engine.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/widgets/attendly_avatar.dart';
import '../../../core/widgets/attendly_card.dart';
import '../../../core/widgets/state_views.dart';
import '../../attendance/presentation/attendance_controller.dart';
import '../../auth/presentation/auth_controller.dart';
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
    Future.microtask(() {
      ref.read(profileControllerProvider.notifier).loadOverview();
      ref.read(attendanceControllerProvider.notifier).ensureLoaded();
      ref.read(timetableControllerProvider.notifier).ensureLoaded();
    });
  }

  Future<void> _refreshAll() async {
    await Future.wait([
      ref.read(profileControllerProvider.notifier).loadOverview(forceRefresh: true),
      ref.read(attendanceControllerProvider.notifier).ensureLoaded(forceRefresh: true),
      ref.read(timetableControllerProvider.notifier).ensureLoaded(forceRefresh: true),
    ]);
  }

  @override
  Widget build(BuildContext context) {
    super.build(context);
    final c = context.colors;
    final session = ref.watch(authControllerProvider);
    final nickname = ref.watch(settingsControllerProvider.select((s) => s.nickname)).trim();
    final currentSemester =
        ref.watch(settingsControllerProvider.select((s) => s.currentSemester));
    final profile = ref.watch(profileControllerProvider.select((s) => s.profile));
    final attReport = ref.watch(attendanceControllerProvider.select((s) => s.report));
    final attLoading = ref.watch(attendanceControllerProvider.select((s) => s.loadingReport));
    final targetPercent = ref.watch(attendanceControllerProvider.select((s) => s.targetPercent));
    final ttReport = ref.watch(timetableControllerProvider.select((s) => s.report));
    final ttLoading = ref.watch(timetableControllerProvider.select((s) => s.loadingReport));

    final fullName = (profile?.fullName ?? '').trim();
    final displayName = nickname.isNotEmpty
        ? nickname
        : (fullName.isNotEmpty ? fullName : 'Student');

    final maskedId = session.activeStudentId.length > 4
        ? '••••${session.activeStudentId.substring(session.activeStudentId.length - 4)}'
        : session.activeStudentId;

    // Aggregate weighted attendance summary
    double? overallPct;
    int belowTargetCount = 0;
    if (attReport != null && attReport.courses.isNotEmpty) {
      var sumA = 0.0;
      var sumT = 0.0;
      for (final course in attReport.courses) {
        final tot = course.weightedTotals;
        sumA += tot.weightedAttended;
        sumT += tot.weightedConducted;
        if (tot.percentage != null && tot.percentage! < targetPercent) {
          belowTargetCount++;
        }
      }
      if (sumT > 0) overallPct = 100.0 * sumA / sumT;
    }

    // Today's classes summary in IST
    final todayShort = IstClock.parts().weekdayShort;
    final todaySessions = ttReport != null
        ? ClassSession.groupForDay(ttReport.classes, todayShort)
        : const <ClassSession>[];

    ClassSession? activeOrNextClass;
    ScheduleEventStatus activeStatus = ScheduleEventStatus.today;
    for (final s in todaySessions) {
      final st = SchedulingEngine.classifyTimedClass(
        dayShort: s.day,
        startPeriod: s.startPeriod,
        endPeriod: s.endPeriod,
        periodsInferred: ttReport?.periodsInferred ?? true,
      );
      if (st == ScheduleEventStatus.ongoing ||
          st == ScheduleEventStatus.startingSoon ||
          st == ScheduleEventStatus.today) {
        activeOrNextClass = s;
        activeStatus = st;
        break;
      }
    }

    return RefreshIndicator(
      onRefresh: _refreshAll,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(14, 12, 14, 96),
        children: [
          if (session.isOfflineMode)
            const Padding(
              padding: EdgeInsets.only(bottom: 10),
              child: SyncStatusBanner(syncedAtMs: 0, isOfflineStale: true),
            ),
          AttendlyCard(
            color: c.sidebar,
            borderColor: c.sidebarHover,
            padding: const EdgeInsets.all(16),
            child: Row(
              children: [
                AttendlyAvatar(
                  photoUrl: profile?.photoUrl,
                  displayName: fullName.isNotEmpty ? fullName : displayName,
                  size: 56,
                ),
                const SizedBox(width: 14),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Welcome, $displayName',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          fontSize: 18,
                          fontWeight: FontWeight.w700,
                          color: Colors.white,
                        ),
                      ),
                      const SizedBox(height: 3),
                      Text(
                        'ID $maskedId${currentSemester.isNotEmpty ? ' • $currentSemester' : ''}',
                        style: TextStyle(
                          fontSize: 12.5,
                          color: Colors.white.withValues(alpha: 0.8),
                        ),
                      ),
                      const SizedBox(height: 8),
                      Wrap(
                        spacing: 6,
                        runSpacing: 6,
                        children: [
                          StatusPill(
                            label: session.isOfflineMode
                                ? 'Offline Snapshot'
                                : 'ERP Connected',
                            backgroundColor:
                                Colors.white.withValues(alpha: 0.16),
                            foregroundColor: Colors.white,
                            icon: session.isOfflineMode
                                ? Icons.offline_pin_outlined
                                : Icons.verified_user_outlined,
                          ),
                          StatusPill(
                            label: IstClock.formatAcademicDateShort(
                              IstClock.parts().dateIso,
                            ),
                            backgroundColor:
                                Colors.white.withValues(alpha: 0.14),
                            foregroundColor: Colors.white,
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 12),
          GridView.count(
            crossAxisCount: 2,
            shrinkWrap: true,
            physics: const NeverScrollableScrollPhysics(),
            mainAxisSpacing: 10,
            crossAxisSpacing: 10,
            childAspectRatio: 1.48,
            children: [
              _OverviewStatTile(
                title: 'Attendance',
                value: attLoading
                    ? '...'
                    : LtpsCalculator.formatPct(overallPct),
                subtitle: attReport == null
                    ? 'Tap to sync'
                    : (belowTargetCount > 0
                        ? '$belowTargetCount below ${targetPercent.round()}%'
                        : 'All above ${targetPercent.round()}%'),
                accentBg: c.mint,
                accentInk: c.mintInk,
                icon: Icons.check_circle_outline_rounded,
                onTap: () => widget.onNavigateTab('attendance'),
              ),
              _OverviewStatTile(
                title: "Today's Classes",
                value: ttLoading
                    ? '...'
                    : '${todaySessions.length}',
                subtitle: todaySessions.isEmpty
                    ? 'No sessions today'
                    : IstClock.weekdayFullNames[todayShort] ?? todayShort,
                accentBg: c.sky,
                accentInk: c.skyInk,
                icon: Icons.schedule_rounded,
                onTap: () => widget.onNavigateTab('timetable'),
              ),
              _OverviewStatTile(
                title: 'Bunk Planner',
                value: '${attReport?.courses.length ?? 0} courses',
                subtitle: 'Simulate future bunks',
                accentBg: c.lavender,
                accentInk: c.lavenderInk,
                icon: Icons.calculate_outlined,
                onTap: () => widget.onNavigateTab('bunk-planner'),
              ),
              _OverviewStatTile(
                title: 'Exam Seating',
                value: 'View Slots',
                subtitle: 'Dates & allotted rooms',
                accentBg: c.peach,
                accentInk: c.peachInk,
                icon: Icons.event_seat_outlined,
                onTap: () => widget.onNavigateTab('seating'),
              ),
            ],
          ),
          const SizedBox(height: 12),
          AttendlyCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Icon(Icons.bolt_rounded, color: c.accent, size: 19),
                    const SizedBox(width: 6),
                    Text(
                      'Next / Current Class (IST)',
                      style: Theme.of(context).textTheme.titleMedium,
                    ),
                    const Spacer(),
                    TextButton(
                      onPressed: () => widget.onNavigateTab('timetable'),
                      child: const Text('Full Schedule'),
                    ),
                  ],
                ),
                const SizedBox(height: 6),
                if (ttLoading && activeOrNextClass == null)
                  const LinearProgressIndicator(minHeight: 3)
                else if (activeOrNextClass == null)
                  Text(
                    'No remaining scheduled classes for ${IstClock.weekdayFullNames[todayShort] ?? todayShort}.',
                    style: Theme.of(context).textTheme.bodySmall,
                  )
                else
                  Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: c.cardSubtle,
                      borderRadius: BorderRadius.circular(14),
                      border: Border.all(color: c.borderSubtle),
                    ),
                    child: Row(
                      children: [
                        Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 10,
                            vertical: 8,
                          ),
                          decoration: BoxDecoration(
                            color: c.accentSoft,
                            borderRadius: BorderRadius.circular(10),
                          ),
                          child: Text(
                            activeOrNextClass.slotLabel,
                            style: TextStyle(
                              fontWeight: FontWeight.w800,
                              color: c.accentDark,
                              fontSize: 12,
                            ),
                          ),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                '${activeOrNextClass.courseCode ?? 'Class'}${activeOrNextClass.component != null ? ' • ${activeOrNextClass.component!.fullName}' : ''}',
                                style: const TextStyle(
                                  fontWeight: FontWeight.w700,
                                  fontSize: 14,
                                ),
                              ),
                              const SizedBox(height: 2),
                              Text(
                                [
                                  if (activeOrNextClass.timeLabel(
                                        ttReport?.periodsInferred ?? true,
                                      ) !=
                                      null)
                                    activeOrNextClass.timeLabel(
                                      ttReport?.periodsInferred ?? true,
                                    )!,
                                  if ((activeOrNextClass.room ?? '').isNotEmpty)
                                    'Room ${activeOrNextClass.room}',
                                ].join(' • '),
                                style: Theme.of(context).textTheme.bodySmall,
                              ),
                            ],
                          ),
                        ),
                        StatusPill(
                          label: activeStatus.label,
                          backgroundColor: activeStatus == ScheduleEventStatus.ongoing
                              ? c.successSoft
                              : c.sky,
                          foregroundColor: activeStatus == ScheduleEventStatus.ongoing
                              ? c.success
                              : c.skyInk,
                        ),
                      ],
                    ),
                  ),
              ],
            ),
          ),
          const SizedBox(height: 12),
          AttendlyCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'All Academic & Financial Modules',
                  style: Theme.of(context).textTheme.titleMedium,
                ),
                const SizedBox(height: 10),
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    _QuickNavChip(
                      label: 'Internal Marks (BETA)',
                      icon: Icons.assignment_outlined,
                      onTap: () => widget.onNavigateTab('internals'),
                    ),
                    _QuickNavChip(
                      label: 'CGPA & Credits',
                      icon: Icons.school_outlined,
                      onTap: () => widget.onNavigateTab('cgpa'),
                    ),
                    _QuickNavChip(
                      label: 'Fee Payments & Structure',
                      icon: Icons.account_balance_wallet_outlined,
                      onTap: () => widget.onNavigateTab('payments'),
                    ),
                    _QuickNavChip(
                      label: 'Profile & Courses',
                      icon: Icons.person_outline_rounded,
                      onTap: () => widget.onNavigateTab('profile'),
                    ),
                    _QuickNavChip(
                      label: 'Settings & Offline',
                      icon: Icons.tune_rounded,
                      onTap: () => widget.onNavigateTab('settings'),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _OverviewStatTile extends StatelessWidget {
  const _OverviewStatTile({
    required this.title,
    required this.value,
    required this.subtitle,
    required this.accentBg,
    required this.accentInk,
    required this.icon,
    required this.onTap,
  });

  final String title;
  final String value;
  final String subtitle;
  final Color accentBg;
  final Color accentInk;
  final IconData icon;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    return InkWell(
      borderRadius: BorderRadius.circular(18),
      onTap: onTap,
      child: AttendlyCard(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Row(
              children: [
                Container(
                  width: 30,
                  height: 30,
                  decoration: BoxDecoration(
                    color: accentBg,
                    borderRadius: BorderRadius.circular(9),
                  ),
                  child: Icon(icon, size: 17, color: accentInk),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    title,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w600,
                      color: c.textSecondary,
                    ),
                  ),
                ),
              ],
            ),
            Text(
              value,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(
                fontSize: 20,
                fontWeight: FontWeight.w800,
                color: c.textPrimary,
              ),
            ),
            Text(
              subtitle,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(fontSize: 11, color: c.textSecondary),
            ),
          ],
        ),
      ),
    );
  }
}

class _QuickNavChip extends StatelessWidget {
  const _QuickNavChip({
    required this.label,
    required this.icon,
    required this.onTap,
  });

  final String label;
  final IconData icon;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return ActionChip(
      avatar: Icon(icon, size: 16),
      label: Text(label, style: const TextStyle(fontSize: 12.5)),
      onPressed: onTap,
    );
  }
}
