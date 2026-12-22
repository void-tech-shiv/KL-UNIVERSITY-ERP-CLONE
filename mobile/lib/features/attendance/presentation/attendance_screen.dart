import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/domain/ltps_calculator.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/widgets/attendly_card.dart';
import '../../../core/widgets/skeleton_loader.dart';
import '../../../core/widgets/state_views.dart';
import '../../academic_session/presentation/academic_session_sheet.dart';
import '../../ads/presentation/sponsored_ad_card.dart';
import '../../cloud_sync/presentation/cloud_v8_providers.dart';
import '../../notifications/presentation/notifications_controller.dart';
import '../domain/attendance_models.dart';
import 'attendance_controller.dart';
import 'attendance_register_sheet.dart';

class AttendanceScreen extends ConsumerStatefulWidget {
  const AttendanceScreen({super.key});

  @override
  ConsumerState<AttendanceScreen> createState() => _AttendanceScreenState();
}

class _AttendanceScreenState extends ConsumerState<AttendanceScreen>
    with AutomaticKeepAliveClientMixin {
  String? _lastNotifSyncKey;

  @override
  bool get wantKeepAlive => true;

  @override
  void initState() {
    super.initState();
    Future.microtask(() {
      if (mounted) {
        ref.read(attendanceControllerProvider.notifier).ensureLoaded();
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    super.build(context);
    final c = context.colors;
    final state = ref.watch(attendanceControllerProvider);
    final ctrl = ref.read(attendanceControllerProvider.notifier);

    if (state.report != null) {
      final syncKey = '${identityHashCode(state.report)}|${state.targetPercent}';
      if (_lastNotifSyncKey != syncKey) {
        _lastNotifSyncKey = syncKey;
        final courses = state.report!.courses;
        final target = state.targetPercent;
        Future.microtask(() {
          if (!mounted) return;
          ref.read(notificationsControllerProvider.notifier).syncFromAcademicData(
                attendanceCourses: courses,
                targetPercent: target,
              );
        });
      }
    }

    if (state.isBusy && state.report == null) {
      return const SkeletonLoader(itemCount: 5, height: 112);
    }

    if (state.error != null && state.report == null) {
      return ErrorStateView.fromError(
        state.error!,
        onRetry: () => ctrl.loadTermsAndSync(forceRefresh: true),
      );
    }

    final report = state.report;
    final q = state.search.trim().toLowerCase();
    final filtered = (report?.courses ?? const <AttendanceCourse>[])
        .where((course) =>
            q.isEmpty ||
            course.name.toLowerCase().contains(q) ||
            course.code.toLowerCase().contains(q))
        .toList();

    var sumA = 0.0;
    var sumT = 0.0;
    for (final course in report?.courses ?? const <AttendanceCourse>[]) {
      final tot = course.weightedTotals;
      sumA += tot.weightedAttended;
      sumT += tot.weightedConducted;
    }
    final overallPct = sumT > 0 ? 100.0 * sumA / sumT : null;

    return RefreshIndicator(
      onRefresh: () => ctrl.loadTermsAndSync(forceRefresh: true),
      child: ListView.builder(
        padding: const EdgeInsets.fromLTRB(14, 10, 14, 96),
        itemCount: filtered.isEmpty ? 4 : filtered.length + 3,
        itemBuilder: (context, index) {
          if (index == 0) {
            return Column(
              children: [
                if (state.error != null)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 10),
                    child: AttendlyCard(
                      color: c.dangerSoft,
                      borderColor: c.danger.withValues(alpha: 0.45),
                      padding: const EdgeInsets.all(10),
                      child: Row(
                        children: [
                          Icon(Icons.error_outline_rounded, size: 18, color: c.danger),
                          const SizedBox(width: 8),
                          Expanded(
                            child: Text(
                              state.error.toString(),
                              style: TextStyle(fontSize: 12.5, color: c.danger, fontWeight: FontWeight.w600),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                if (state.syncedAtMs != null)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 10),
                    child: SyncStatusBanner(
                      syncedAtMs: state.syncedAtMs!,
                      isOfflineStale: state.isOfflineStale,
                      onRefresh: () => ctrl.loadTermsAndSync(forceRefresh: true),
                    ),
                  ),
                const Padding(
                  padding: EdgeInsets.only(bottom: 10),
                  child: SponsoredAdCard(placement: 'attendance_card'),
                ),
                if (state.terms != null)
                  AttendlyCard(
                    padding: const EdgeInsets.all(12),
                    child: Column(
                      children: [
                        const AcademicSessionPill(compact: true),
                        const SizedBox(height: 10),
                        Row(
                          children: [
                            Expanded(
                              child: DropdownButtonFormField<String>(
                                key: ValueKey('att_yr_${state.selectedYear}'),
                                initialValue: state.selectedYear.isEmpty
                                    ? null
                                    : state.selectedYear,
                                isExpanded: true,
                                decoration: const InputDecoration(
                                  labelText: 'Year',
                                  isDense: true,
                                ),
                                items: state.terms!.years
                                    .map((y) => DropdownMenuItem(
                                          value: y,
                                          child: Text(y, overflow: TextOverflow.ellipsis),
                                        ))
                                    .toList(),
                                onChanged: state.isBusy
                                    ? null
                                    : (v) {
                                        if (v != null && state.selectedSemester.isNotEmpty) {
                                          ctrl.syncAttendance(
                                            academicYear: v,
                                            semester: state.selectedSemester,
                                          );
                                        }
                                      },
                              ),
                            ),
                            const SizedBox(width: 8),
                            Expanded(
                              child: DropdownButtonFormField<String>(
                                key: ValueKey('att_sem_${state.selectedSemester}'),
                                initialValue: state.selectedSemester.isEmpty
                                    ? null
                                    : state.selectedSemester,
                                isExpanded: true,
                                decoration: const InputDecoration(
                                  labelText: 'Semester',
                                  isDense: true,
                                ),
                                items: state.terms!.semesters
                                    .map((s) => DropdownMenuItem(
                                          value: s,
                                          child: Text(s, overflow: TextOverflow.ellipsis),
                                        ))
                                    .toList(),
                                onChanged: state.isBusy
                                    ? null
                                    : (v) {
                                        if (v != null && state.selectedYear.isNotEmpty) {
                                          ctrl.syncAttendance(
                                            academicYear: state.selectedYear,
                                            semester: v,
                                          );
                                        }
                                      },
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 10),
                        Row(
                          children: [
                            Text(
                              'Target: ${state.targetPercent.round()}%',
                              style: TextStyle(
                                fontWeight: FontWeight.w700,
                                fontSize: 13,
                                color: c.textPrimary,
                              ),
                            ),
                            Expanded(
                              child: Slider(
                                min: 65,
                                max: 95,
                                divisions: 6,
                                value: state.targetPercent.clamp(65.0, 95.0),
                                label: '${state.targetPercent.round()}%',
                                onChanged: ctrl.setTargetPercent,
                              ),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                const SizedBox(height: 10),
              ],
            );
          }

          if (index == 1) {
            final safeColor = overallPct == null
                ? c.accent
                : (overallPct >= state.targetPercent ? c.success : c.danger);
            return Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: AttendlyCard(
                padding: const EdgeInsets.all(14),
                child: Row(
                  children: [
                    SizedBox(
                      width: 64,
                      height: 64,
                      child: Stack(
                        alignment: Alignment.center,
                        children: [
                          CircularProgressIndicator(
                            value: overallPct == null
                                ? 0
                                : (overallPct / 100.0).clamp(0.0, 1.0),
                            strokeWidth: 7,
                            backgroundColor: c.borderSubtle,
                            color: safeColor,
                          ),
                          Text(
                            overallPct == null
                                ? '—'
                                : '${overallPct.toStringAsFixed(0)}%',
                            style: TextStyle(
                              fontWeight: FontWeight.w800,
                              fontSize: 14,
                              color: c.textPrimary,
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(width: 14),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'Weighted LTPS Attendance',
                            style: Theme.of(context).textTheme.titleMedium,
                          ),
                          const SizedBox(height: 3),
                          Text(
                            '${LtpsCalculator.formatPct(overallPct)} overall across ${report?.courses.length ?? 0} courses',
                            style: Theme.of(context).textTheme.bodySmall,
                          ),
                          const SizedBox(height: 4),
                          Text(
                            'Weights: L 100% • T 50% • P 50% • S 25%',
                            style: TextStyle(fontSize: 11, color: c.textSecondary),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
            );
          }

          if (index == 2) {
            return Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: TextField(
                decoration: const InputDecoration(
                  hintText: 'Search courses by code or name...',
                  prefixIcon: Icon(Icons.search_rounded),
                  isDense: true,
                ),
                onChanged: ctrl.setSearch,
              ),
            );
          }

          if (filtered.isEmpty) {
            return const EmptyStateView(
              icon: Icons.menu_book_outlined,
              title: 'No Courses Found',
              subtitle: 'Try clearing search filters or selecting another academic term.',
            );
          }

          final course = filtered[index - 3];
          final registerEnabled =
              ref.watch(remoteFeatureFlagsProvider).attendanceRegister;
          return Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: _SubjectAttendanceCard(
              course: course,
              academicYear: state.selectedYear,
              semester: state.selectedSemester,
              targetPercent: state.targetPercent,
              registerEnabled: registerEnabled,
            ),
          );
        },
      ),
    );
  }
}

class _SubjectAttendanceCard extends StatefulWidget {
  const _SubjectAttendanceCard({
    required this.course,
    required this.academicYear,
    required this.semester,
    required this.targetPercent,
    required this.registerEnabled,
  });

  final AttendanceCourse course;
  final String academicYear;
  final String semester;
  final double targetPercent;
  final bool registerEnabled;

  @override
  State<_SubjectAttendanceCard> createState() => _SubjectAttendanceCardState();
}

class _SubjectAttendanceCardState extends State<_SubjectAttendanceCard> {
  bool _expanded = false;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final totals = widget.course.weightedTotals;
    final pct = totals.percentage;
    final above = pct != null && pct >= widget.targetPercent - 1e-9;
    final proj = LtpsCalculator.projection(
      weightedAttended: totals.weightedAttended,
      weightedConducted: totals.weightedConducted,
      targetPercent: widget.targetPercent,
      part: widget.course.components.containsKey(LtpsPart.l)
          ? LtpsPart.l
          : widget.course.components.keys.firstOrNull ?? LtpsPart.l,
    );

    return AttendlyCard(
      padding: EdgeInsets.zero,
      child: InkWell(
        borderRadius: BorderRadius.circular(18),
        onTap: () => setState(() => _expanded = !_expanded),
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          widget.course.name,
                          style: const TextStyle(
                            fontWeight: FontWeight.w700,
                            fontSize: 14.5,
                          ),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          widget.course.code,
                          style: TextStyle(
                            fontSize: 12,
                            color: c.textSecondary,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(width: 8),
                  StatusPill(
                    label: LtpsCalculator.formatPct(pct),
                    backgroundColor: pct == null
                        ? c.borderSubtle
                        : (above ? c.successSoft : c.dangerSoft),
                    foregroundColor: pct == null
                        ? c.textSecondary
                        : (above ? c.success : c.danger),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              ClipRRect(
                borderRadius: BorderRadius.circular(6),
                child: LinearProgressIndicator(
                  minHeight: 6,
                  value: pct == null ? 0 : (pct / 100.0).clamp(0.0, 1.0),
                  backgroundColor: c.borderSubtle,
                  color: above ? c.success : c.danger,
                ),
              ),
              const SizedBox(height: 8),
              Row(
                children: [
                  Expanded(
                    child: Text(
                      above
                          ? 'Can miss up to ${proj.canMiss} lecture unit(s) at ${widget.targetPercent.round()}%'
                          : (proj.mustAttend != null
                              ? 'Attend next ${proj.mustAttend} lecture unit(s) for ${widget.targetPercent.round()}%'
                              : 'No conducted classes yet'),
                      style: TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w600,
                        color: above ? c.success : c.danger,
                      ),
                    ),
                  ),
                  Icon(
                    _expanded
                        ? Icons.keyboard_arrow_up_rounded
                        : Icons.keyboard_arrow_down_rounded,
                    color: c.textSecondary,
                  ),
                ],
              ),
              if (_expanded) ...[
                const Divider(height: 16),
                for (final part in LtpsPart.values)
                  if (widget.course.components.containsKey(part))
                    ...() {
                      final sections = widget.course.registerDetails[part];
                      if (sections != null && sections.length > 1) {
                        return sections.map(
                          (sec) => _ComponentRegisterRow(
                            label: '${part.code} • ${part.fullName} (${sec.section})',
                            countText: '${sec.attended} / ${sec.conducted}',
                            weightText: 'Wt ${part.weight}',
                            onTap: widget.registerEnabled
                                ? () => showAttendanceRegisterSheet(
                                      context,
                                      academicYear: widget.academicYear,
                                      semester: widget.semester,
                                      course: widget.course,
                                      part: part,
                                      section: sec.section,
                                      registerToken: sec.registerToken,
                                      targetPercent: widget.targetPercent,
                                    )
                                : null,
                          ),
                        );
                      }
                      final single = sections?.firstOrNull;
                      return [
                        _ComponentRegisterRow(
                          label: single != null && single.section.isNotEmpty
                              ? '${part.code} • ${part.fullName} (${single.section})'
                              : '${part.code} • ${part.fullName}',
                          countText:
                              '${widget.course.components[part]!.attended} / ${widget.course.components[part]!.conducted}',
                          weightText: 'Wt ${part.weight}',
                          onTap: widget.registerEnabled
                              ? () => showAttendanceRegisterSheet(
                                    context,
                                    academicYear: widget.academicYear,
                                    semester: widget.semester,
                                    course: widget.course,
                                    part: part,
                                    section: single?.section ?? '',
                                    registerToken: single?.registerToken,
                                    targetPercent: widget.targetPercent,
                                  )
                              : null,
                        ),
                      ];
                    }(),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

class _ComponentRegisterRow extends StatelessWidget {
  const _ComponentRegisterRow({
    required this.label,
    required this.countText,
    required this.weightText,
    required this.onTap,
  });

  final String label;
  final String countText;
  final String weightText;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 2),
      child: InkWell(
        borderRadius: BorderRadius.circular(10),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 7),
          child: Row(
            children: [
              Expanded(
                flex: 5,
                child: Text(
                  label,
                  style: TextStyle(
                    fontSize: 12.5,
                    fontWeight: FontWeight.w600,
                    color: c.textSecondary,
                  ),
                  overflow: TextOverflow.ellipsis,
                ),
              ),
              const SizedBox(width: 8),
              Text(
                countText,
                style: const TextStyle(
                  fontSize: 13,
                  fontWeight: FontWeight.w700,
                ),
              ),
              const SizedBox(width: 8),
              Text(
                weightText,
                style: TextStyle(fontSize: 11.5, color: c.textSecondary),
              ),
              if (onTap != null) ...[
                const SizedBox(width: 4),
                Icon(
                  Icons.chevron_right_rounded,
                  size: 18,
                  color: c.textSecondary,
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
