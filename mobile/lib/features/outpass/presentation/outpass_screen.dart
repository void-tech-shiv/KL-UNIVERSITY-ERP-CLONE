import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/domain/ist_clock.dart';
import '../../../core/network/api_client.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/widgets/attendly_card.dart';
import '../../../core/widgets/skeleton_loader.dart';
import '../../../core/widgets/state_views.dart';
import '../../auth/presentation/auth_controller.dart';
import '../domain/outpass_engine.dart';
import '../domain/outpass_models.dart';
import 'outpass_controller.dart';

class OutpassScreen extends ConsumerStatefulWidget {
  const OutpassScreen({
    super.key,
    this.initialSubTab = 0,
    this.onSubTabChanged,
  });

  final int initialSubTab;
  final void Function(int subTab)? onSubTabChanged;

  @override
  ConsumerState<OutpassScreen> createState() => _OutpassScreenState();
}

class _OutpassScreenState extends ConsumerState<OutpassScreen>
    with AutomaticKeepAliveClientMixin, WidgetsBindingObserver {
  final TextEditingController _searchCtrl = TextEditingController();
  final TextEditingController _hourlyReasonCtrl = TextEditingController();
  final TextEditingController _multiReasonCtrl = TextEditingController();
  bool _launchingPortal = false;
  bool _showHourlyValidation = false;
  bool _showMultiValidation = false;

  @override
  bool get wantKeepAlive => true;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    Future.microtask(() {
      if (!mounted) return;
      final ctrl = ref.read(outpassControllerProvider.notifier);
      final targetSub = _subViewFromIndex(widget.initialSubTab);
      if (targetSub != OutpassSubView.dashboard) {
        ctrl.setSubView(targetSub);
      }
      ctrl.ensureLoaded();
    });
  }

  @override
  void didUpdateWidget(covariant OutpassScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.initialSubTab != widget.initialSubTab) {
      Future.microtask(() {
        if (!mounted) return;
        ref
            .read(outpassControllerProvider.notifier)
            .setSubView(_subViewFromIndex(widget.initialSubTab));
      });
    }
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed && mounted) {
      final today = ref.read(outpassControllerProvider).activeDate;
      ref.read(outpassControllerProvider.notifier).checkEligibility(
            dateIso: today,
            forceRefresh: true,
          );
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _searchCtrl.dispose();
    _hourlyReasonCtrl.dispose();
    _multiReasonCtrl.dispose();
    super.dispose();
  }

  static OutpassSubView _subViewFromIndex(int idx) => switch (idx) {
        1 => OutpassSubView.applyHours,
        2 => OutpassSubView.applyDays,
        3 => OutpassSubView.history,
        4 => OutpassSubView.details,
        _ => OutpassSubView.dashboard,
      };

  static int _indexFromSubView(OutpassSubView v) => switch (v) {
        OutpassSubView.dashboard => 0,
        OutpassSubView.applyHours => 1,
        OutpassSubView.applyDays => 2,
        OutpassSubView.history => 3,
        OutpassSubView.details => 4,
      };

  void _switchSubView(OutpassSubView next, {OutpassRequest? request}) {
    if (ref.read(outpassControllerProvider).submitting) return;
    ref.read(outpassControllerProvider.notifier).setSubView(next, request: request);
    widget.onSubTabChanged?.call(_indexFromSubView(next));
  }

  bool get _canConnect {
    final session = ref.watch(authControllerProvider);
    return session.isAuthenticated && !session.isOfflineMode && !session.isReauthRequired;
  }

  Future<void> _launchOfficialErp(String url) async {
    if (_launchingPortal) return;
    _launchingPortal = true;
    try {
      final ok = await ref.read(outpassRepositoryProvider).openOfficialErpUrl(url);
      if (!mounted) return;
      if (!ok) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Could not open the official KL ERP portal.')),
        );
      }
    } finally {
      Future.delayed(const Duration(milliseconds: 900), () {
        _launchingPortal = false;
      });
    }
  }

  Future<String?> _pickDateIso(String initialIso) async {
    final initDt = IstClock.parseIsoDate(initialIso) ??
        IstClock.parseIsoDate(IstClock.parts().dateIso)!;
    final todayDt = IstClock.parseIsoDate(IstClock.parts().dateIso)!;
    final picked = await showDatePicker(
      context: context,
      initialDate: initDt.isBefore(todayDt) ? todayDt : initDt,
      firstDate: todayDt,
      lastDate: todayDt.add(const Duration(days: 120)),
    );
    if (picked == null) return null;
    final y = picked.year.toString().padLeft(4, '0');
    final m = picked.month.toString().padLeft(2, '0');
    final d = picked.day.toString().padLeft(2, '0');
    return '$y-$m-$d';
  }

  Future<void> _showSlotPicker({
    required String title,
    required List<OutpassTimeSlot> slots,
    required String current,
    required ValueChanged<String> onSelected,
  }) async {
    final c = context.colors;
    await showModalBottomSheet<void>(
      context: context,
      backgroundColor: c.cardBg,
      showDragHandle: true,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(22)),
      ),
      builder: (ctx) => SafeArea(
        top: false,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 4, 16, 10),
              child: Text(title, style: Theme.of(ctx).textTheme.titleMedium),
            ),
            if (slots.isEmpty)
              const Padding(
                padding: EdgeInsets.all(20),
                child: Text(OutpassEngine.noValidReturnTimeMessage),
              )
            else
              Flexible(
                child: ListView.builder(
                  shrinkWrap: true,
                  itemCount: slots.length,
                  itemBuilder: (itemCtx, idx) {
                    final slot = slots[idx];
                    final selected = slot.label == current;
                    return ListTile(
                      leading: Icon(
                        Icons.schedule_rounded,
                        color: selected ? c.accent : c.textSecondary,
                      ),
                      title: Text(
                        slot.label,
                        style: TextStyle(
                          fontWeight: selected ? FontWeight.w700 : FontWeight.w500,
                        ),
                      ),
                      trailing: selected
                          ? Icon(Icons.check_circle_rounded, color: c.accent)
                          : null,
                      onTap: () {
                        Navigator.of(ctx).pop();
                        onSelected(slot.label);
                      },
                    );
                  },
                ),
              ),
          ],
        ),
      ),
    );
  }

  Future<void> _showReviewBottomSheet({
    required String heading,
    required List<MapEntry<String, String>> fields,
    required String portalUrl,
    required bool canContinue,
    bool directSubmissionVerified = false,
    VoidCallback? onDirectSubmitRequested,
  }) async {
    final c = context.colors;
    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      backgroundColor: c.cardBg,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (ctx) => SafeArea(
        top: false,
        child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(16, 4, 16, 20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(heading, style: Theme.of(ctx).textTheme.titleLarge),
              const SizedBox(height: 10),
              for (final f in fields)
                Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: AttendlyCard(
                    color: c.cardSubtle,
                    padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          f.key.toUpperCase(),
                          style: TextStyle(
                            fontSize: 10.5,
                            fontWeight: FontWeight.w700,
                            color: c.textSecondary,
                          ),
                        ),
                        const SizedBox(height: 2),
                        Text(f.value, style: Theme.of(ctx).textTheme.bodyMedium),
                      ],
                    ),
                  ),
                ),
              AttendlyCard(
                color: c.sky,
                borderColor: c.accent.withValues(alpha: 0.35),
                padding: const EdgeInsets.all(10),
                child: Text(
                  directSubmissionVerified
                      ? 'Submitting sends a permission request using your authenticated student session. Official approval remains with the hostel warden.'
                      : 'Finish your request in KL ERP. Your draft has not been sent.',
                  style: TextStyle(fontSize: 12, color: c.textPrimary),
                ),
              ),
              const SizedBox(height: 12),
              Wrap(
                spacing: 10,
                runSpacing: 8,
                alignment: WrapAlignment.end,
                children: [
                  OutlinedButton(
                    onPressed: () => Navigator.of(ctx).pop(),
                    child: const Text('Edit Request'),
                  ),
                  if (directSubmissionVerified && onDirectSubmitRequested != null)
                    FilledButton.icon(
                      onPressed: canContinue
                          ? () {
                              Navigator.of(ctx).pop();
                              onDirectSubmitRequested();
                            }
                          : null,
                      icon: const Icon(Icons.send_rounded, size: 17),
                      label: const Text('Submit Outpass Request'),
                    )
                  else
                    FilledButton.icon(
                      onPressed: canContinue
                          ? () {
                              Navigator.of(ctx).pop();
                              _launchOfficialErp(portalUrl);
                            }
                          : null,
                      icon: const Icon(Icons.open_in_new_rounded, size: 17),
                      label: const Text('Continue to Official ERP'),
                    ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }

  ({Color bg, Color fg}) _approvalColors(AttendlyColors c, OutpassApprovalStatus s) {
    return switch (s) {
      OutpassApprovalStatus.approved => (bg: c.mint, fg: c.mintInk),
      OutpassApprovalStatus.pending => (bg: c.warningSoft, fg: c.warning),
      OutpassApprovalStatus.rejected => (bg: c.dangerSoft, fg: c.danger),
      OutpassApprovalStatus.cancelled => (bg: c.cardSubtle, fg: c.textSecondary),
      OutpassApprovalStatus.unknown => (bg: c.cardSubtle, fg: c.textSecondary),
    };
  }

  @override
  Widget build(BuildContext context) {
    super.build(context);
    final c = context.colors;
    final state = ref.watch(outpassControllerProvider);
    final ctrl = ref.read(outpassControllerProvider.notifier);

    return RefreshIndicator(
      onRefresh: () => ctrl.refreshAll(forceRefresh: true),
      child: ListView(
        padding: const EdgeInsets.fromLTRB(14, 12, 14, 96),
        children: [
          Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Hostel Outpass',
                      style: Theme.of(context).textTheme.headlineSmall,
                    ),
                    Text(
                      'Hourly, multi-day outings & official approval tracking',
                      style: Theme.of(context).textTheme.bodySmall?.copyWith(
                            color: c.textSecondary,
                          ),
                    ),
                  ],
                ),
              ),
              IconButton(
                tooltip: 'Refresh outpass records',
                onPressed: state.loadingInitial
                    ? null
                    : () => ctrl.refreshAll(forceRefresh: true),
                icon: const Icon(Icons.refresh_rounded),
              ),
            ],
          ),
          const SizedBox(height: 10),
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: SegmentedButton<OutpassSubView>(
              showSelectedIcon: false,
              segments: const [
                ButtonSegment(value: OutpassSubView.dashboard, label: Text('Overview')),
                ButtonSegment(value: OutpassSubView.applyHours, label: Text('Local')),
                ButtonSegment(value: OutpassSubView.applyDays, label: Text('Home')),
                ButtonSegment(value: OutpassSubView.history, label: Text('History')),
              ],
              selected: {
                state.subView == OutpassSubView.details
                    ? OutpassSubView.history
                    : state.subView,
              },
              onSelectionChanged: (sel) => _switchSubView(sel.first),
            ),
          ),
          const SizedBox(height: 12),
          if (state.subView != OutpassSubView.history &&
              state.subView != OutpassSubView.details)
            _buildEligibilityBanner(context, state, ctrl),
          if (state.subView == OutpassSubView.dashboard) ...[
            if (state.historyError != null && state.records.isEmpty)
              Padding(
                padding: const EdgeInsets.only(bottom: 12),
                child: ErrorStateView(
                  message: state.historyError is ApiException
                      ? (state.historyError! as ApiException).message
                      : state.historyError.toString(),
                  onRetry: () => ctrl.refreshAll(forceRefresh: true),
                ),
              ),
            ..._buildDashboard(context, state, ctrl),
          ] else if (state.subView == OutpassSubView.applyHours)
            ..._buildHourlyForm(context, state, ctrl)
          else if (state.subView == OutpassSubView.applyDays)
            ..._buildMultiDayForm(context, state, ctrl)
          else if (state.subView == OutpassSubView.history)
            ..._buildHistory(context, state, ctrl)
          else
            _buildDetails(context, state, ctrl),
        ],
      ),
    );
  }

  Widget _buildEligibilityBanner(
    BuildContext context,
    OutpassState state,
    OutpassController ctrl,
  ) {
    final c = context.colors;
    if (state.loadingEligibility && state.eligibilityResp == null) {
      return Padding(
        padding: const EdgeInsets.only(bottom: 10),
        child: AttendlyCard(
          color: c.cardSubtle,
          padding: const EdgeInsets.all(10),
          child: const Row(
            children: [
              SizedBox(
                width: 16,
                height: 16,
                child: CircularProgressIndicator(strokeWidth: 2),
              ),
              SizedBox(width: 10),
              Expanded(child: Text('Verifying daily hostel outpass eligibility...')),
            ],
          ),
        ),
      );
    }

    final elig = state.dailyEligibility;
    if (elig.kind == OutpassEligibilityStateKind.error) {
      return Padding(
        padding: const EdgeInsets.only(bottom: 10),
        child: AttendlyCard(
          color: c.dangerSoft,
          borderColor: c.danger,
          padding: const EdgeInsets.all(12),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'Eligibility verification failed',
                style: TextStyle(fontWeight: FontWeight.w700, color: c.danger),
              ),
              const SizedBox(height: 4),
              Text(elig.message, style: const TextStyle(fontSize: 12.5)),
              const SizedBox(height: 8),
              OutlinedButton.icon(
                onPressed: () => ctrl.refreshAll(forceRefresh: true),
                icon: const Icon(Icons.refresh_rounded, size: 16),
                label: const Text('Retry Verification'),
              ),
            ],
          ),
        ),
      );
    }

    if (!elig.canApply) {
      return Padding(
        padding: const EdgeInsets.only(bottom: 10),
        child: AttendlyCard(
          color: c.warningSoft,
          borderColor: c.warning,
          padding: const EdgeInsets.all(12),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Icon(Icons.warning_amber_rounded, size: 18, color: c.warning),
                  const SizedBox(width: 6),
                  Expanded(
                    child: Text(
                      elig.kind == OutpassEligibilityStateKind.ineligible
                          ? 'Outpass Unavailable'
                          : 'One Outpass Per Day Limit',
                      style: TextStyle(fontWeight: FontWeight.w700, color: c.textPrimary),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 4),
              Text(elig.message, style: const TextStyle(fontSize: 12.5)),
              if (elig.blockingRequest != null) ...[
                const SizedBox(height: 8),
                Wrap(
                  spacing: 8,
                  runSpacing: 6,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  children: [
                    Text(
                      '${elig.blockingRequest!.outingDate} • ${elig.blockingRequest!.approvalLabel}',
                      style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
                    ),
                    OutlinedButton.icon(
                      onPressed: () =>
                          _switchSubView(OutpassSubView.details, request: elig.blockingRequest),
                      icon: const Icon(Icons.visibility_outlined, size: 15),
                      label: const Text('View Existing Request'),
                    ),
                  ],
                ),
              ],
            ],
          ),
        ),
      );
    }

    return const SizedBox.shrink();
  }

  List<Widget> _buildDashboard(
    BuildContext context,
    OutpassState state,
    OutpassController ctrl,
  ) {
    final c = context.colors;
    if (state.loadingInitial && state.records.isEmpty) {
      return [
        const SizedBox(
          height: 240,
          child: SkeletonLoader(itemCount: 2, height: 100),
        ),
      ];
    }

    final summary = state.summary;
    final activePass = OutpassEngine.findCurrentlyValidApproved(state.records);
    final upcomingPass = activePass == null
        ? OutpassEngine.findNextUpcomingApproved(state.records)
        : null;
    final recentList = OutpassEngine.recentRequests(state.records, limit: 5);
    final pendingLatest = recentList
        .where((r) => r.approvalStatus == OutpassApprovalStatus.pending)
        .firstOrNull;
    final denseText = MediaQuery.textScalerOf(context).scale(1) > 1.2;
    final historyAvailable = state.historyError == null || state.records.isNotEmpty;
    final elig = state.dailyEligibility;

    Widget statusCard;
    if (!historyAvailable) {
      statusCard = AttendlyCard(
        color: c.dangerSoft,
        borderColor: c.danger.withValues(alpha: 0.35),
        padding: const EdgeInsets.all(14),
        child: Row(
          children: [
            Icon(Icons.info_outline_rounded, size: 18, color: c.danger),
            const SizedBox(width: 8),
            const Expanded(
              child: Text(
                'Status temporarily unavailable. Pull to refresh or retry.',
                style: TextStyle(fontSize: 13),
              ),
            ),
          ],
        ),
      );
    } else if (activePass != null) {
      statusCard = AttendlyCard(
        color: c.mint,
        borderColor: c.mintInk.withValues(alpha: 0.4),
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            StatusPill(
              label: 'Active Approved Outpass',
              backgroundColor: c.cardBg,
              foregroundColor: c.mintInk,
              icon: Icons.verified_user_outlined,
            ),
            const SizedBox(height: 8),
            Text(
              '${activePass.outingCategory.label} Outing • ${activePass.outingDate}',
              style: TextStyle(fontWeight: FontWeight.w700, color: c.mintInk),
            ),
            const SizedBox(height: 4),
            Text(
              'Out: ${OutpassEngine.formatTime24h(activePass.outTime).isNotEmpty ? OutpassEngine.formatTime24h(activePass.outTime) : '—'}  |  In: ${OutpassEngine.formatTime24h(activePass.inTime).isNotEmpty ? OutpassEngine.formatTime24h(activePass.inTime) : '—'}',
              style: TextStyle(fontSize: 12.5, color: c.mintInk),
            ),
            const SizedBox(height: 6),
            Text(activePass.reason, style: TextStyle(color: c.mintInk)),
            const SizedBox(height: 8),
            OutlinedButton(
              onPressed: () =>
                  _switchSubView(OutpassSubView.details, request: activePass),
              child: const Text('View Details'),
            ),
          ],
        ),
      );
    } else if (upcomingPass != null) {
      statusCard = AttendlyCard(
        color: c.sky,
        borderColor: c.accent.withValues(alpha: 0.35),
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            StatusPill(
              label: 'Upcoming Approved Outpass',
              backgroundColor: c.cardBg,
              foregroundColor: c.skyInk,
              icon: Icons.event_available_rounded,
            ),
            const SizedBox(height: 8),
            Text(
              '${upcomingPass.outingCategory.label} Outing • ${upcomingPass.outingDate}',
              style: TextStyle(fontWeight: FontWeight.w700, color: c.skyInk),
            ),
            const SizedBox(height: 4),
            Text(
              'Out: ${OutpassEngine.formatTime24h(upcomingPass.outTime).isNotEmpty ? OutpassEngine.formatTime24h(upcomingPass.outTime) : '—'}  |  In: ${OutpassEngine.formatTime24h(upcomingPass.inTime).isNotEmpty ? OutpassEngine.formatTime24h(upcomingPass.inTime) : '—'}',
              style: TextStyle(fontSize: 12.5, color: c.skyInk),
            ),
            const SizedBox(height: 8),
            OutlinedButton(
              onPressed: () =>
                  _switchSubView(OutpassSubView.details, request: upcomingPass),
              child: const Text('View Details'),
            ),
          ],
        ),
      );
    } else if (pendingLatest != null) {
      statusCard = AttendlyCard(
        color: c.warningSoft,
        borderColor: c.warning.withValues(alpha: 0.35),
        padding: const EdgeInsets.all(14),
        child: Row(
          children: [
            Icon(Icons.hourglass_top_rounded, size: 18, color: c.warning),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'Pending Warden Approval',
                    style: TextStyle(
                      fontWeight: FontWeight.w700,
                      fontSize: 13.5,
                      color: c.textPrimary,
                    ),
                  ),
                  Text(
                    '${pendingLatest.outingCategory.label} Outing • ${pendingLatest.outingDate}',
                    style: TextStyle(fontSize: 12.5, color: c.textSecondary),
                  ),
                ],
              ),
            ),
            TextButton(
              onPressed: () =>
                  _switchSubView(OutpassSubView.details, request: pendingLatest),
              child: const Text('Details'),
            ),
          ],
        ),
      );
    } else {
      statusCard = AttendlyCard(
        color: c.cardSubtle,
        padding: const EdgeInsets.all(12),
        child: Row(
          children: [
            Icon(Icons.shield_outlined, size: 18, color: c.textSecondary),
            const SizedBox(width: 8),
            const Expanded(
              child: Text(
                'No active outpass',
                style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600),
              ),
            ),
            if (elig.kind == OutpassEligibilityStateKind.eligible)
              StatusPill(
                label: 'Eligible today',
                backgroundColor: c.mint,
                foregroundColor: c.mintInk,
              ),
          ],
        ),
      );
    }

    final statsBusy = state.loadingInitial || state.loadingMore;

    return [
      Padding(
        padding: const EdgeInsets.only(bottom: 10),
        child: statusCard,
      ),
      if (state.historyError == null || state.records.isNotEmpty) ...[
        GridView.count(
          crossAxisCount: 2,
          shrinkWrap: true,
          physics: const NeverScrollableScrollPhysics(),
          mainAxisSpacing: 8,
          crossAxisSpacing: 8,
          childAspectRatio: denseText ? 1.25 : 1.75,
          children: [
            _SummaryTile(
              'Total Requests',
              statsBusy ? '…' : '${summary.totalKnown}',
              c.sky,
              c.skyInk,
            ),
            _SummaryTile(
              'Approved',
              statsBusy ? '…' : '${summary.approved}',
              c.mint,
              c.mintInk,
            ),
            _SummaryTile(
              'Pending',
              statsBusy ? '…' : '${summary.pending}',
              c.warningSoft,
              c.warning,
            ),
            _SummaryTile(
              'Rejected',
              statsBusy ? '…' : '${summary.rejected}',
              c.dangerSoft,
              c.danger,
            ),
            _SummaryTile(
              'Cancelled',
              statsBusy ? '…' : '${summary.cancelled}',
              c.cardSubtle,
              c.textSecondary,
            ),
          ],
        ),
        if (state.partialPageError != null)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Text(
              'Showing verified records from loaded pages; some additional pages could not be refreshed.',
              style: TextStyle(fontSize: 12, color: c.textSecondary),
            ),
          ),
      ],
      const SizedBox(height: 12),
      AttendlyCard(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    'Recent Outpass History',
                    style: Theme.of(context).textTheme.titleMedium,
                  ),
                ),
                TextButton(
                  onPressed: () => _switchSubView(OutpassSubView.history),
                  child: const Text('View All'),
                ),
              ],
            ),
            const SizedBox(height: 6),
            if (recentList.isEmpty)
              Text(
                historyAvailable
                    ? 'No outpass requests yet.'
                    : 'Unable to load recent requests.',
                style: TextStyle(fontSize: 13, color: c.textSecondary),
              )
            else
              for (final req in recentList)
                InkWell(
                  borderRadius: BorderRadius.circular(10),
                  onTap: () => _switchSubView(OutpassSubView.details, request: req),
                  child: Padding(
                    padding: const EdgeInsets.symmetric(vertical: 8),
                    child: Row(
                      children: [
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                '${req.outingCategory.label} • ${req.outingDate}',
                                style: const TextStyle(
                                  fontSize: 13.5,
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                              Text(
                                '${OutpassEngine.formatTime24h(req.outTime).isNotEmpty ? OutpassEngine.formatTime24h(req.outTime) : '—'} → ${OutpassEngine.formatTime24h(req.inTime).isNotEmpty ? OutpassEngine.formatTime24h(req.inTime) : '—'} · ${req.reason}',
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: TextStyle(
                                  fontSize: 12,
                                  color: c.textSecondary,
                                ),
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(width: 8),
                        StatusPill(
                          label: req.approvalLabel,
                          backgroundColor: _approvalColors(c, req.approvalStatus).bg,
                          foregroundColor: _approvalColors(c, req.approvalStatus).fg,
                        ),
                      ],
                    ),
                  ),
                ),
          ],
        ),
      ),
    ];
  }

  Future<void> _confirmOuting(OutpassController ctrl, {required bool home}) async {
    final account = ref.read(authControllerProvider).activeStudentId;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dCtx) => AlertDialog(
        title: const Text('Confirm Outpass Submission'),
        content: const Text(OutpassEngine.confirmSubmissionPrompt),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(dCtx).pop(false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.of(dCtx).pop(true),
            child: const Text('Confirm & Submit'),
          ),
        ],
      ),
    );
    if (!mounted || confirmed != true || !identical(ctrl, ref.read(outpassControllerProvider.notifier))) return;
    final session = ref.read(authControllerProvider);
    if (!session.isAuthenticated || session.activeStudentId != account) return;
    final ok = await ctrl.submitRequest(
      home: home,
      submissionKey: OutpassEngine.createSubmissionKey(),
    );
    if (ok && mounted) {
      if (home) {
        _multiReasonCtrl.clear();
        _switchSubView(OutpassSubView.history);
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text(OutpassEngine.submissionSuccessMessage)),
        );
      } else {
        _hourlyReasonCtrl.clear();
      }
    }
  }

  List<Widget> _buildHourlyForm(
    BuildContext context,
    OutpassState state,
    OutpassController ctrl,
  ) {
    final c = context.colors;

    if (state.submissionSuccess != null) {
      final result = state.submissionSuccess!;
      final approvalColors = _approvalColors(c, result.approvalStatus);
      return [
        AttendlyCard(
          padding: const EdgeInsets.all(14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  Icon(Icons.check_circle_rounded, color: c.success, size: 22),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      'Outpass Request Submitted',
                      style: Theme.of(context).textTheme.titleMedium,
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              Text(
                OutpassEngine.submissionSuccessMessage,
                style: TextStyle(fontSize: 13.5, color: c.textPrimary),
              ),
              const SizedBox(height: 12),
              if (result.requestId != null && result.requestId!.isNotEmpty)
                _DetailRow('Reference', result.requestId!),
              _DetailRow(
                'Applied Date',
                IstClock.formatAcademicDateFull(result.appliedDateIso),
              ),
              _DetailRow(
                'Out Time -> In Time',
                '${OutpassEngine.formatTime24h(result.outTime)} -> ${OutpassEngine.formatTime24h(result.inTime)}',
              ),
              Row(
                children: [
                  Text(
                    'Official Status: ',
                    style: TextStyle(
                      fontSize: 12.5,
                      fontWeight: FontWeight.w600,
                      color: c.textSecondary,
                    ),
                  ),
                  StatusPill(
                    label: result.approvalLabel,
                    backgroundColor: approvalColors.bg,
                    foregroundColor: approvalColors.fg,
                  ),
                ],
              ),
              const SizedBox(height: 14),
              FilledButton.icon(
                onPressed: () {
                  ctrl.clearSubmissionFeedback();
                  _switchSubView(OutpassSubView.history);
                },
                icon: const Icon(Icons.history_rounded, size: 17),
                label: const Text('View Request History'),
              ),
              const SizedBox(height: 8),
              OutlinedButton(
                onPressed: () {
                  ctrl.clearSubmissionFeedback();
                  _switchSubView(OutpassSubView.dashboard);
                },
                child: const Text('Back to Overview'),
              ),
            ],
          ),
        ),
      ];
    }

    final caps = state.eligibilityResp?.capabilities;
    final now = IstClock.parts();
    final depSlots = OutpassEngine.availableDepartureSlots(state.appliedDateIso)
        .where((slot) => (state.appliedDateIso != now.dateIso || slot.minutes > now.totalMinutes) &&
            (caps?.departureTimes?.contains(slot.label) ?? true))
        .toList();
    final outMins = IstClock.parseClockTimeMinutes(state.hourlyOutTime);
    final retSlots = outMins != null
        ? OutpassEngine.availableReturnSlots(outMins)
            .where((slot) => caps?.returnTimes?.contains(slot.label) ?? true)
            .toList()
        : const <OutpassTimeSlot>[];
    final validation = OutpassEngine.validateHourlyDraft(
      appliedDateIso: state.appliedDateIso,
      outTime: state.hourlyOutTime,
      inTime: state.hourlyInTime,
      reason: state.hourlyReason,
    );

    return [
      if (state.submitError != null)
        Padding(
          padding: const EdgeInsets.only(bottom: 10),
          child: AttendlyCard(
            color: c.dangerSoft,
            borderColor: c.danger.withValues(alpha: 0.35),
            padding: const EdgeInsets.all(12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  state.submitError!,
                  style: TextStyle(
                    fontSize: 12.5,
                    fontWeight: FontWeight.w600,
                    color: c.danger,
                  ),
                ),
                if (state.submitUncertain) ...[
                  const SizedBox(height: 8),
                  OutlinedButton(
                    onPressed: () => _switchSubView(OutpassSubView.history),
                    child: const Text('Check Request History'),
                  ),
                ],
              ],
            ),
          ),
        ),
      AttendlyCard(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text('Apply Outpass for Hours', style: Theme.of(context).textTheme.titleMedium),
            const SizedBox(height: 10),
            OutlinedButton.icon(
              onPressed: () async {
                final picked = await _pickDateIso(state.appliedDateIso);
                if (picked != null) ctrl.setHourlyDate(picked);
              },
              icon: const Icon(Icons.calendar_today_outlined, size: 17),
              label: Text(
                'Applied Date: ${IstClock.formatAcademicDateFull(state.appliedDateIso)}',
              ),
            ),
            if (_showHourlyValidation && validation.errors['appliedDateIso'] != null)
              Padding(
                padding: const EdgeInsets.only(top: 4),
                child: Text(
                  validation.errors['appliedDateIso']!,
                  style: TextStyle(color: c.danger, fontSize: 12),
                ),
              ),
            const SizedBox(height: 10),
            Row(
              children: [
                Expanded(
                  child: OutlinedButton(
                    onPressed: () => _showSlotPicker(
                      title: 'Select Out Time (24h IST)',
                      slots: depSlots,
                      current: state.hourlyOutTime,
                      onSelected: ctrl.setHourlyOutTime,
                    ),
                    child: Text(
                      state.hourlyOutTime.isEmpty
                          ? 'Out Time'
                          : 'Out: ${OutpassEngine.formatTime24h(state.hourlyOutTime)}',
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: OutlinedButton(
                    onPressed: state.hourlyOutTime.isEmpty || retSlots.isEmpty
                        ? null
                        : () => _showSlotPicker(
                              title: 'Select In Time (24h IST)',
                              slots: retSlots,
                              current: state.hourlyInTime,
                              onSelected: ctrl.setHourlyInTime,
                            ),
                    child: Text(
                      state.hourlyOutTime.isNotEmpty && retSlots.isEmpty
                          ? 'No Return'
                          : state.hourlyInTime.isEmpty
                              ? 'In Time'
                              : 'In: ${OutpassEngine.formatTime24h(state.hourlyInTime)}',
                    ),
                  ),
                ),
              ],
            ),
            if (state.hourlyOutTime.isNotEmpty && retSlots.isEmpty)
              Padding(
                padding: const EdgeInsets.only(top: 6),
                child: Text(
                  OutpassEngine.noValidReturnTimeMessage,
                  style: TextStyle(color: c.danger, fontSize: 12),
                ),
              )
            else if (_showHourlyValidation &&
                (validation.errors['outTime'] != null ||
                    validation.errors['inTime'] != null))
              Padding(
                padding: const EdgeInsets.only(top: 4),
                child: Text(
                  validation.errors['outTime'] ?? validation.errors['inTime']!,
                  style: TextStyle(color: c.danger, fontSize: 12),
                ),
              ),
            const SizedBox(height: 10),
            Text(
              'Duration: ${validation.durationLabel ?? 'Select out and in slots'}',
              style: TextStyle(fontSize: 12.5, color: c.textSecondary, fontWeight: FontWeight.w600),
            ),
            const SizedBox(height: 8),
            TextField(
              controller: _hourlyReasonCtrl,
              maxLength: 300,
              maxLines: 2,
              decoration: InputDecoration(
                labelText: 'Outing Reason',
                errorText:
                    _showHourlyValidation ? validation.errors['reason'] : null,
              ),
              onChanged: ctrl.setHourlyReason,
            ),
            const SizedBox(height: 8),
            Text('Meal Preferences', style: Theme.of(context).textTheme.titleSmall),
            const SizedBox(height: 6),
            _MealRow('Breakfast', state.hourlyMeals.breakfast,
                (v) => ctrl.setHourlyMeals(state.hourlyMeals.copyWith(breakfast: v))),
            _MealRow('Lunch', state.hourlyMeals.lunch,
                (v) => ctrl.setHourlyMeals(state.hourlyMeals.copyWith(lunch: v))),
            _MealRow('Snack', state.hourlyMeals.snack,
                (v) => ctrl.setHourlyMeals(state.hourlyMeals.copyWith(snack: v))),
            _MealRow('Dinner', state.hourlyMeals.dinner,
                (v) => ctrl.setHourlyMeals(state.hourlyMeals.copyWith(dinner: v))),
            const SizedBox(height: 12),
            FilledButton(
              onPressed: !state.dailyEligibility.canApply || state.submitting || state.submitUncertain ||
                  !_canConnect
                  ? null
                  : () {
                      setState(() => _showHourlyValidation = true);
                      if (!validation.valid ||
                          !depSlots.any((s) => s.label == state.hourlyOutTime) ||
                          !retSlots.any((s) => s.label == state.hourlyInTime)) {
                        return;
                      }
                      _showReviewBottomSheet(
                        heading: 'Review Hourly Outpass',
                        portalUrl: kErpOutpassHourlyUrl,
                        canContinue: state.dailyEligibility.canApply,
                        directSubmissionVerified: state.directSubmissionVerified,
                        onDirectSubmitRequested: () {
                          _confirmOuting(ctrl, home: false);
                        },
                        fields: [
                          MapEntry('Applied Date', IstClock.formatAcademicDateFull(state.appliedDateIso)),
                          MapEntry('Out Time', OutpassEngine.formatTime24h(state.hourlyOutTime)),
                          MapEntry('In Time', OutpassEngine.formatTime24h(state.hourlyInTime)),
                          MapEntry('Duration', validation.durationLabel ?? '—'),
                          MapEntry('Reason', state.hourlyReason.trim()),
                          MapEntry(
                            'Meals',
                            'Breakfast: ${state.hourlyMeals.breakfast.label} • Lunch: ${state.hourlyMeals.lunch.label} • Snack: ${state.hourlyMeals.snack.label} • Dinner: ${state.hourlyMeals.dinner.label}',
                          ),
                        ],
                      );
                    },
              child: const Text('Review Request'),
            ),
          ],
        ),
      ),
    ];
  }

  List<Widget> _buildMultiDayForm(
    BuildContext context,
    OutpassState state,
    OutpassController ctrl,
  ) {
    final c = context.colors;
    final validation = OutpassEngine.validateMultiDayDraft(
      departureDateIso: state.multiDepDateIso,
      departureTime: state.multiDepTime,
      returnDateIso: state.multiRetDateIso,
      returnTime: state.multiRetTime,
      reason: state.multiReason,
    );

    return [
      if (state.submitError != null)
        Text(state.submitError!, style: TextStyle(color: c.danger)),
      if (state.submitUncertain)
        TextButton(onPressed: () => _switchSubView(OutpassSubView.history),
            child: const Text('Check request history')),
      AttendlyCard(
        color: c.sky,
        padding: const EdgeInsets.all(10),
        child: Text(
          state.directHomeVerified ? 'Home outings require warden approval.' :
              'Review your dates here and finish the request on KL ERP.',
          style: TextStyle(fontSize: 12, color: c.skyInk),
        ),
      ),
      const SizedBox(height: 10),
      AttendlyCard(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text('Apply Outpass for Days', style: Theme.of(context).textTheme.titleMedium),
            const SizedBox(height: 10),
            Row(
              children: [
                Expanded(
                  child: OutlinedButton(
                    onPressed: () async {
                      final picked = await _pickDateIso(state.multiDepDateIso);
                      if (picked != null) ctrl.setMultiDepDate(picked);
                    },
                    child: Text('Dep: ${IstClock.formatAcademicDateShort(state.multiDepDateIso)}'),
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: OutlinedButton(
                    onPressed: () => _showSlotPicker(
                      title: 'Departure Time (24h IST)',
                      slots: OutpassEngine.availableDepartureSlots(state.multiDepDateIso),
                      current: state.multiDepTime,
                      onSelected: ctrl.setMultiDepTime,
                    ),
                    child: Text(OutpassEngine.formatTime24h(state.multiDepTime)),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 8),
            Row(
              children: [
                Expanded(
                  child: OutlinedButton(
                    onPressed: () async {
                      final picked = await _pickDateIso(state.multiRetDateIso);
                      if (picked != null) ctrl.setMultiRetDate(picked);
                    },
                    child: Text('Ret: ${IstClock.formatAcademicDateShort(state.multiRetDateIso)}'),
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: OutlinedButton(
                    onPressed: () => _showSlotPicker(
                      title: 'Return Time (24h IST)',
                      slots: OutpassEngine.generateThirtyMinuteSlots(),
                      current: state.multiRetTime,
                      onSelected: ctrl.setMultiRetTime,
                    ),
                    child: Text(OutpassEngine.formatTime24h(state.multiRetTime)),
                  ),
                ),
              ],
            ),
            if (_showMultiValidation && validation.errors.isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(top: 6),
                child: Text(
                  validation.errors.values.first,
                  style: TextStyle(color: c.danger, fontSize: 12),
                ),
              ),
            const SizedBox(height: 10),
            Text(
              'Duration: ${validation.durationLabel ?? 'Verify departure and return date/time'}',
              style: TextStyle(fontSize: 12.5, color: c.textSecondary, fontWeight: FontWeight.w600),
            ),
            const SizedBox(height: 8),
            TextField(
              controller: _multiReasonCtrl,
              maxLength: 300,
              maxLines: 2,
              decoration: InputDecoration(
                labelText: 'Outing Reason',
                errorText: _showMultiValidation ? validation.errors['reason'] : null,
              ),
              onChanged: ctrl.setMultiReason,
            ),
            const SizedBox(height: 10),
            FilledButton(
              onPressed: !state.dailyEligibility.canApply || state.submitUncertain || state.submitting ||
                  !_canConnect
                  ? null
                  : () {
                      setState(() => _showMultiValidation = true);
                      if (!validation.valid) return;
                      _showReviewBottomSheet(
                        heading: 'Review Multi-Day Outpass',
                        portalUrl: kErpOutpassListUrl,
                        directSubmissionVerified: state.directHomeVerified,
                        onDirectSubmitRequested: () => _confirmOuting(ctrl, home: true),
                        canContinue: state.dailyEligibility.canApply,
                        fields: [
                          MapEntry(
                            'Departure',
                            '${IstClock.formatAcademicDateFull(state.multiDepDateIso)}, ${OutpassEngine.formatTime24h(state.multiDepTime)}',
                          ),
                          MapEntry(
                            'Return',
                            '${IstClock.formatAcademicDateFull(state.multiRetDateIso)}, ${OutpassEngine.formatTime24h(state.multiRetTime)}',
                          ),
                          MapEntry('Calculated Duration', validation.durationLabel ?? '—'),
                          MapEntry('Reason', state.multiReason.trim()),
                        ],
                      );
                    },
              child: const Text('Review Request'),
            ),
          ],
        ),
      ),
    ];
  }

  List<Widget> _buildHistory(
    BuildContext context,
    OutpassState state,
    OutpassController ctrl,
  ) {
    final c = context.colors;
    final filtered = state.filteredHistory;

    return [
      TextField(
        controller: _searchCtrl,
        decoration: InputDecoration(
          prefixIcon: const Icon(Icons.search_rounded),
          hintText: 'Search reason or request reference...',
          suffixIcon: state.search.isNotEmpty
              ? IconButton(
                  tooltip: 'Clear search',
                  onPressed: () {
                    _searchCtrl.clear();
                    ctrl.setSearch('');
                  },
                  icon: const Icon(Icons.close_rounded),
                )
              : null,
        ),
        onChanged: ctrl.setSearch,
      ),
      const SizedBox(height: 8),
      SingleChildScrollView(
        scrollDirection: Axis.horizontal,
        child: Row(
          children: [
            ChoiceChip(
              label: const Text('All'),
              selected: state.statusFilter == null,
              onSelected: (_) => ctrl.setStatusFilter(null),
            ),
            const SizedBox(width: 6),
            for (final st in const [
              OutpassApprovalStatus.pending,
              OutpassApprovalStatus.approved,
              OutpassApprovalStatus.rejected,
              OutpassApprovalStatus.cancelled,
            ]) ...[
              ChoiceChip(
                label: Text(st.defaultLabel),
                selected: state.statusFilter == st,
                onSelected: (_) => ctrl.setStatusFilter(st),
              ),
              const SizedBox(width: 6),
            ],
            ActionChip(
              avatar: const Icon(Icons.swap_vert_rounded, size: 16),
              label: Text(state.newestFirst ? 'Newest' : 'Oldest'),
              onPressed: ctrl.toggleSort,
            ),
          ],
        ),
      ),
      const SizedBox(height: 8),
      if (state.partialPageError != null)
        Padding(
          padding: const EdgeInsets.only(bottom: 8),
          child: ErrorStateView(
            message: state.partialPageError!,
            onRetry: () => ctrl.loadNextPage(),
          ),
        ),
      if (state.loadingInitial && state.records.isEmpty) ...[
        const SizedBox(
          height: 240,
          child: SkeletonLoader(itemCount: 2, height: 100),
        ),
      ] else if (filtered.isEmpty)
        EmptyStateView(
          icon: Icons.meeting_room_outlined,
          title: 'No matching outpass requests',
          subtitle: 'Adjust your filters or pull to refresh from ERP.',
          action: OutlinedButton.icon(
            onPressed: () => ctrl.refreshAll(forceRefresh: true),
            icon: const Icon(Icons.refresh_rounded, size: 17),
            label: const Text('Refresh'),
          ),
        )
      else ...[
        for (final req in filtered)
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: AttendlyCard(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          req.outingCategory == OutpassCategory.multiday
                              ? 'Multi-Day Outing'
                              : 'Local Outing',
                          style: Theme.of(context).textTheme.titleMedium,
                        ),
                      ),
                      StatusPill(
                        label: req.approvalLabel,
                        backgroundColor: _approvalColors(c, req.approvalStatus).bg,
                        foregroundColor: _approvalColors(c, req.approvalStatus).fg,
                      ),
                    ],
                  ),
                  const SizedBox(height: 6),
                  Wrap(
                    spacing: 8,
                    runSpacing: 4,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: [
                      Text(
                        req.outingDate,
                        style: const TextStyle(fontWeight: FontWeight.w600),
                      ),
                      StatusPill(
                        label: OutpassEngine.classifySchedule(req).label,
                        backgroundColor: c.cardSubtle,
                        foregroundColor: c.textSecondary,
                      ),
                    ],
                  ),
                  const SizedBox(height: 6),
                  Text(
                    'Out: ${OutpassEngine.formatTime24h(req.outTime).isNotEmpty ? OutpassEngine.formatTime24h(req.outTime) : '—'}   |   In: ${OutpassEngine.formatTime24h(req.inTime).isNotEmpty ? OutpassEngine.formatTime24h(req.inTime) : '—'}',
                    style: TextStyle(fontSize: 12.5, color: c.textSecondary),
                  ),
                  if (req.durationLabel != null) ...[
                    const SizedBox(height: 2),
                    Text(
                      'Duration: ${req.durationLabel}',
                      style: TextStyle(fontSize: 12.5, color: c.textSecondary),
                    ),
                  ],
                  const SizedBox(height: 6),
                  Text(req.reason, maxLines: 2, overflow: TextOverflow.ellipsis),
                  const SizedBox(height: 8),
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          'Warden: ${req.wardenName ?? 'Assigned Warden'}',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(fontSize: 12, color: c.textSecondary),
                        ),
                      ),
                      TextButton(
                        onPressed: () =>
                            _switchSubView(OutpassSubView.details, request: req),
                        child: const Text('View Details'),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ),
        if (state.hasNextPage)
          Padding(
            padding: const EdgeInsets.only(top: 4),
            child: OutlinedButton(
              onPressed: state.loadingMore ? null : () => ctrl.loadNextPage(),
              child: Text(
                state.loadingMore
                    ? 'Loading page ${state.nextPage}...'
                    : 'Load More (${(state.totalItems - state.records.length).clamp(0, 99999)} remaining)',
              ),
            ),
          ),
      ],
    ];
  }

  Widget _buildDetails(
    BuildContext context,
    OutpassState state,
    OutpassController ctrl,
  ) {
    final c = context.colors;
    final req = state.selectedRequest;
    if (req == null) {
      return const EmptyStateView(
        icon: Icons.meeting_room_outlined,
        title: 'No request selected',
        subtitle: 'Choose a request from History to view full details.',
      );
    }

    final colors = _approvalColors(c, req.approvalStatus);
    final sched = OutpassEngine.classifySchedule(req);

    return AttendlyCard(
      padding: const EdgeInsets.all(14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  'Request Details',
                  style: Theme.of(context).textTheme.titleLarge,
                ),
              ),
              TextButton.icon(
                onPressed: () => _switchSubView(OutpassSubView.history),
                icon: const Icon(Icons.arrow_back_rounded, size: 17),
                label: const Text('History'),
              ),
            ],
          ),
          const SizedBox(height: 8),
          Wrap(
            spacing: 8,
            runSpacing: 6,
            children: [
              StatusPill(
                label: 'Approval: ${req.approvalLabel}',
                backgroundColor: colors.bg,
                foregroundColor: colors.fg,
              ),
              StatusPill(
                label: 'Schedule: ${sched.label}',
                backgroundColor: c.cardSubtle,
                foregroundColor: c.textSecondary,
              ),
            ],
          ),
          const SizedBox(height: 12),
          _DetailRow('Request Reference', req.requestId),
          _DetailRow('Outing Date', req.outingDate),
          _DetailRow(
            'Departure',
            OutpassEngine.formatDateTime24h(req.outDateTime ?? req.outTime).isNotEmpty
                ? OutpassEngine.formatDateTime24h(req.outDateTime ?? req.outTime)
                : 'Not provided',
          ),
          _DetailRow(
            'Return',
            OutpassEngine.formatDateTime24h(req.inDateTime ?? req.inTime).isNotEmpty
                ? OutpassEngine.formatDateTime24h(req.inDateTime ?? req.inTime)
                : 'Not provided',
          ),
          _DetailRow('Duration', req.durationLabel ?? 'Not available'),
          _DetailRow('Reason', req.reason),
          _DetailRow('Warden Name', req.wardenName ?? 'Not assigned'),
          if (req.approvedBy != null) _DetailRow('Approved By', req.approvedBy!),
          if (req.cancellationStatus != null)
            _DetailRow('Cancellation Status', req.cancellationStatus!),
          if (req.cancelledAt != null)
            _DetailRow('Cancellation Date', req.cancelledAt!),
          const SizedBox(height: 8),
          AttendlyCard(
            color: c.cardSubtle,
            padding: const EdgeInsets.all(10),
            child: const Text(
              'Official ERP verification shows history fields only. Student cancellation and QR gate-pass contracts remain unverified.',
              style: TextStyle(fontSize: 12),
            ),
          ),
        ],
      ),
    );
  }
}

class _SummaryTile extends StatelessWidget {
  const _SummaryTile(this.label, this.value, this.bg, this.ink);
  final String label;
  final String value;
  final Color bg;
  final Color ink;

  @override
  Widget build(BuildContext context) {
    return AttendlyCard(
      color: bg,
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          FittedBox(
            fit: BoxFit.scaleDown,
            child: Text(
              value,
              style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800, color: ink),
            ),
          ),
          const SizedBox(height: 2),
          Text(
            label,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: ink),
          ),
        ],
      ),
    );
  }
}

class _MealRow extends StatelessWidget {
  const _MealRow(this.label, this.value, this.onChanged);
  final String label;
  final MealPreference value;
  final ValueChanged<MealPreference> onChanged;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 6),
      child: Wrap(
        spacing: 8,
        runSpacing: 4,
        alignment: WrapAlignment.spaceBetween,
        crossAxisAlignment: WrapCrossAlignment.center,
        children: [
          Text(label, style: const TextStyle(fontWeight: FontWeight.w600)),
          SegmentedButton<MealPreference>(
            showSelectedIcon: false,
            segments: const [
              ButtonSegment(value: MealPreference.required, label: Text('Required')),
              ButtonSegment(value: MealPreference.notRequired, label: Text('Not Req.')),
            ],
            selected: {value},
            onSelectionChanged: (sel) => onChanged(sel.first),
          ),
        ],
      ),
    );
  }
}

class _DetailRow extends StatelessWidget {
  const _DetailRow(this.label, this.value);
  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            label,
            style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700, color: c.textSecondary),
          ),
          const SizedBox(height: 2),
          Text(value, style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w500)),
        ],
      ),
    );
  }
}
