import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/domain/ist_clock.dart';
import '../../../core/domain/ltps_calculator.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/widgets/attendly_card.dart';
import '../../../core/widgets/skeleton_loader.dart';
import '../../../core/widgets/state_views.dart';
import '../../academic_session/presentation/academic_session_sheet.dart';
import '../../attendance/presentation/attendance_controller.dart';
import '../../timetable/presentation/timetable_controller.dart';
import '../domain/bunk_planner_models.dart';
import 'bunk_planner_controller.dart';

class BunkPlannerScreen extends ConsumerStatefulWidget {
  const BunkPlannerScreen({super.key});

  @override
  ConsumerState<BunkPlannerScreen> createState() => _BunkPlannerScreenState();
}

class _BunkPlannerScreenState extends ConsumerState<BunkPlannerScreen>
    with AutomaticKeepAliveClientMixin {
  @override
  bool get wantKeepAlive => true;

  @override
  void initState() {
    super.initState();
    Future.microtask(() {
      ref.read(attendanceControllerProvider.notifier).ensureLoaded();
      ref.read(timetableControllerProvider.notifier).ensureLoaded();
    });
  }

  Future<void> _pickCustomRange() async {
    final nowIst = DateTime.now();
    final picked = await showDateRangePicker(
      context: context,
      firstDate: nowIst.subtract(const Duration(days: 7)),
      lastDate: nowIst.add(const Duration(days: 90)),
    );
    if (picked != null) {
      String fmt(DateTime dt) =>
          '${dt.year.toString().padLeft(4, '0')}-${dt.month.toString().padLeft(2, '0')}-${dt.day.toString().padLeft(2, '0')}';
      ref
          .read(bunkPlannerControllerProvider.notifier)
          .setCustomRange(fmt(picked.start), fmt(picked.end));
    }
  }

  @override
  Widget build(BuildContext context) {
    super.build(context);
    final c = context.colors;
    final attState = ref.watch(attendanceControllerProvider);
    final ttState = ref.watch(timetableControllerProvider);
    final plannerState = ref.watch(bunkPlannerControllerProvider);
    final ctrl = ref.read(bunkPlannerControllerProvider.notifier);
    final sim = ref.watch(bunkSimulationProvider);

    if ((attState.isBusy && attState.report == null) ||
        (ttState.isBusy && ttState.report == null)) {
      return const SkeletonLoader(itemCount: 4, height: 112);
    }

    if (attState.error != null && attState.report == null) {
      return ErrorStateView.fromError(
        attState.error!,
        onRetry: () {
          ref.read(attendanceControllerProvider.notifier).ensureLoaded(forceRefresh: true);
          ref.read(timetableControllerProvider.notifier).ensureLoaded(forceRefresh: true);
        },
      );
    }

    if (ttState.error != null && ttState.report == null) {
      return ErrorStateView.fromError(
        ttState.error!,
        onRetry: () => ref
            .read(timetableControllerProvider.notifier)
            .ensureLoaded(forceRefresh: true),
      );
    }

    if (sim == null) {
      return const EmptyStateView(
        icon: Icons.calculate_outlined,
        title: 'Sync Attendance & Timetable First',
        subtitle:
            'Smart Bunk Planner simulates attendance from your live Attendance and Timetable data.',
      );
    }

    return ListView(
      padding: const EdgeInsets.fromLTRB(14, 10, 14, 96),
      children: [
        const Padding(
          padding: EdgeInsets.only(bottom: 10),
          child: AcademicSessionPill(compact: true),
        ),
        AttendlyCard(
          padding: const EdgeInsets.all(14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('Current Overall', style: Theme.of(context).textTheme.bodySmall),
                        Text(
                          LtpsCalculator.formatPct(sim.overallCurrentPct),
                          style: TextStyle(
                            fontSize: 22,
                            fontWeight: FontWeight.w800,
                            color: c.textPrimary,
                          ),
                        ),
                      ],
                    ),
                  ),
                  Icon(Icons.arrow_forward_rounded, color: c.textSecondary),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.end,
                      children: [
                        Text(
                          'Projected (${attState.targetPercent.round()}% target)',
                          style: Theme.of(context).textTheme.bodySmall,
                        ),
                        Text(
                          LtpsCalculator.formatPct(sim.overallProjectedPct),
                          style: TextStyle(
                            fontSize: 22,
                            fontWeight: FontWeight.w800,
                            color: (sim.overallProjectedPct ?? 0) >= attState.targetPercent
                                ? c.success
                                : c.danger,
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              Text(
                'Simulation only — never modifies your official ERP attendance.',
                style: TextStyle(fontSize: 11.5, color: c.textSecondary),
              ),
              if (plannerState.actionsByItemId.isNotEmpty) ...[
                const SizedBox(height: 8),
                Align(
                  alignment: Alignment.centerRight,
                  child: TextButton.icon(
                    onPressed: ctrl.resetAll,
                    icon: const Icon(Icons.restart_alt_rounded, size: 17),
                    label: const Text('Reset All'),
                  ),
                ),
              ],
            ],
          ),
        ),
        const SizedBox(height: 10),
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          child: Row(
            children: [
              _PresetChip('Today', PlannerDatePreset.today, plannerState.preset, ctrl.setPreset),
              const SizedBox(width: 6),
              _PresetChip('Tomorrow', PlannerDatePreset.tomorrow, plannerState.preset, ctrl.setPreset),
              const SizedBox(width: 6),
              _PresetChip('Next 2 Days', PlannerDatePreset.next2, plannerState.preset, ctrl.setPreset),
              const SizedBox(width: 6),
              _PresetChip('Next 3 Days', PlannerDatePreset.next3, plannerState.preset, ctrl.setPreset),
              const SizedBox(width: 6),
              _PresetChip('Next 7 Days', PlannerDatePreset.next7, plannerState.preset, ctrl.setPreset),
              const SizedBox(width: 6),
              ChoiceChip(
                label: const Text('Custom Calendar'),
                selected: plannerState.preset == PlannerDatePreset.custom,
                onSelected: (_) => _pickCustomRange(),
              ),
            ],
          ),
        ),
        if (sim.rangeCapped)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Text(
              'Custom date ranges are capped to 45 days for smooth performance.',
              style: TextStyle(fontSize: 11.5, color: c.warning, fontWeight: FontWeight.w600),
            ),
          ),
        const SizedBox(height: 12),
        for (final dateIso in sim.dateRange) ...[
          _DayPlanSection(
            dateIso: dateIso,
            items: sim.itemsByDate[dateIso] ?? const [],
            onActionItem: ctrl.setItemAction,
            onActionDay: ctrl.setDayAction,
          ),
          const SizedBox(height: 12),
        ],
        AttendlyCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'Subject Impact Summary',
                style: Theme.of(context).textTheme.titleMedium,
              ),
              const SizedBox(height: 10),
              for (final s in sim.subjectSummaries)
                Padding(
                  padding: const EdgeInsets.only(bottom: 10),
                  child: Row(
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              '${s.courseName} (${s.courseCode})',
                              style: const TextStyle(
                                fontWeight: FontWeight.w600,
                                fontSize: 13,
                              ),
                            ),
                            Text(
                              'Now ${LtpsCalculator.formatPct(s.currentPct)} → Projected ${LtpsCalculator.formatPct(s.projectedPct)}',
                              style: Theme.of(context).textTheme.bodySmall,
                            ),
                          ],
                        ),
                      ),
                      StatusPill(
                        label: s.riskStatus.label,
                        backgroundColor: switch (s.riskStatus) {
                          SubjectRiskStatus.withinTarget => c.successSoft,
                          SubjectRiskStatus.risky => c.warningSoft,
                          SubjectRiskStatus.belowTarget => c.dangerSoft,
                          SubjectRiskStatus.unknown => c.borderSubtle,
                        },
                        foregroundColor: switch (s.riskStatus) {
                          SubjectRiskStatus.withinTarget => c.success,
                          SubjectRiskStatus.risky => c.warning,
                          SubjectRiskStatus.belowTarget => c.danger,
                          SubjectRiskStatus.unknown => c.textSecondary,
                        },
                      ),
                    ],
                  ),
                ),
            ],
          ),
        ),
      ],
    );
  }
}

class _PresetChip extends StatelessWidget {
  const _PresetChip(this.label, this.preset, this.active, this.onSelect);

  final String label;
  final PlannerDatePreset preset;
  final PlannerDatePreset active;
  final void Function(PlannerDatePreset) onSelect;

  @override
  Widget build(BuildContext context) {
    return ChoiceChip(
      label: Text(label),
      selected: active == preset,
      onSelected: (_) => onSelect(preset),
    );
  }
}

class _DayPlanSection extends StatelessWidget {
  const _DayPlanSection({
    required this.dateIso,
    required this.items,
    required this.onActionItem,
    required this.onActionDay,
  });

  final String dateIso;
  final List<PlannedClassItem> items;
  final void Function(String itemId, PlanAction action) onActionItem;
  final void Function(List<PlannedClassItem> items, PlanAction action) onActionDay;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final weekday = IstClock.weekdayForIso(dateIso);
    final label = '${IstClock.weekdayFullNames[weekday] ?? weekday} • ${IstClock.formatAcademicDateShort(dateIso)}';

    return AttendlyCard(
      padding: const EdgeInsets.all(13),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Wrap(
            crossAxisAlignment: WrapCrossAlignment.center,
            alignment: WrapAlignment.spaceBetween,
            spacing: 4,
            children: [
              Text(label, style: Theme.of(context).textTheme.titleMedium),
              if (items.isNotEmpty)
                Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    TextButton(
                      onPressed: () => onActionDay(items, PlanAction.attend),
                      child: const Text('Attend All'),
                    ),
                    TextButton(
                      onPressed: () => onActionDay(items, PlanAction.bunk),
                      child: const Text('Bunk Day'),
                    ),
                  ],
                ),
            ],
          ),
          if (items.isEmpty)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 8),
              child: Text(
                'No recurring classes scheduled on $weekday.',
                style: Theme.of(context).textTheme.bodySmall,
              ),
            )
          else
            for (final item in items) ...[
              const Divider(height: 16),
              Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          '${item.courseName} (${item.courseCode})',
                          style: const TextStyle(
                            fontWeight: FontWeight.w700,
                            fontSize: 13.5,
                          ),
                        ),
                      ),
                      if (item.predictedImpactPp != null && item.action != PlanAction.unplanned)
                        StatusPill(
                          label:
                              '${item.predictedImpactPp! >= 0 ? '+' : ''}${item.predictedImpactPp!.toStringAsFixed(2)} pp',
                          backgroundColor:
                              item.predictedImpactPp! >= 0 ? c.successSoft : c.dangerSoft,
                          foregroundColor:
                              item.predictedImpactPp! >= 0 ? c.success : c.danger,
                        ),
                    ],
                  ),
                  const SizedBox(height: 3),
                  Text(
                    [
                      item.slotLabel,
                      if (item.timeLabel != null) item.timeLabel!,
                      if (item.component != null) item.component!.fullName,
                      if ((item.room ?? '').isNotEmpty) 'Room ${item.room}',
                    ].join(' • '),
                    style: Theme.of(context).textTheme.bodySmall,
                  ),
                  const SizedBox(height: 4),
                  Text(
                    'Current ${LtpsCalculator.formatPct(item.currentPct)} • If attend ${LtpsCalculator.formatPct(item.attendPct)} • If bunk ${LtpsCalculator.formatPct(item.bunkPct)}',
                    style: TextStyle(fontSize: 11.5, color: c.textSecondary),
                  ),
                  const SizedBox(height: 8),
                  SingleChildScrollView(
                    scrollDirection: Axis.horizontal,
                    child: SegmentedButton<PlanAction>(
                      segments: const [
                        ButtonSegment(value: PlanAction.attend, label: Text('Attend')),
                        ButtonSegment(value: PlanAction.bunk, label: Text('Bunk')),
                        ButtonSegment(value: PlanAction.unplanned, label: Text('Unplanned')),
                      ],
                      selected: {item.action},
                      onSelectionChanged: (s) => onActionItem(item.id, s.first),
                    ),
                  ),
                ],
              ),
            ],
        ],
      ),
    );
  }
}
