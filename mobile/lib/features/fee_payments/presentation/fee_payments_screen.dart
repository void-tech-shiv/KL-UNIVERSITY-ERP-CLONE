import 'dart:convert';

import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/domain/currency_format.dart';
import '../../../core/network/api_client.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/widgets/attendly_card.dart';
import '../../../core/widgets/skeleton_loader.dart';
import '../../../core/widgets/state_views.dart';
import '../../auth/presentation/auth_controller.dart';
import '../domain/payments_models.dart';
import 'fee_payments_controller.dart';
import 'fee_structure_tab.dart';

class FeePaymentsScreen extends ConsumerStatefulWidget {
  const FeePaymentsScreen({super.key, this.initialSubTab = 0});

  final int initialSubTab;

  @override
  ConsumerState<FeePaymentsScreen> createState() => _FeePaymentsScreenState();
}

class _FeePaymentsScreenState extends ConsumerState<FeePaymentsScreen>
    with SingleTickerProviderStateMixin, AutomaticKeepAliveClientMixin {
  late final TabController _tabCtrl;

  @override
  bool get wantKeepAlive => true;

  @override
  void initState() {
    super.initState();
    _tabCtrl = TabController(
      length: 2,
      vsync: this,
      initialIndex: widget.initialSubTab.clamp(0, 1),
    );
    _tabCtrl.addListener(() {
      if (_tabCtrl.indexIsChanging) return;
      if (_tabCtrl.index == 0) {
        ref.read(feePaymentsControllerProvider.notifier).loadHistory();
      } else if (_tabCtrl.index == 1) {
        ref.read(feePaymentsControllerProvider.notifier).loadFeeStructure();
      }
    });
    Future.microtask(() {
      if (widget.initialSubTab == 1) {
        ref.read(feePaymentsControllerProvider.notifier).loadFeeStructure();
      } else {
        ref.read(feePaymentsControllerProvider.notifier).loadHistory();
      }
    });
  }

  @override
  void didUpdateWidget(covariant FeePaymentsScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.initialSubTab != widget.initialSubTab) {
      final target = widget.initialSubTab.clamp(0, 1);
      if (_tabCtrl.index != target) {
        _tabCtrl.animateTo(target);
      }
      if (target == 0) {
        ref.read(feePaymentsControllerProvider.notifier).loadHistory();
      } else {
        ref.read(feePaymentsControllerProvider.notifier).loadFeeStructure();
      }
    }
  }

  @override
  void dispose() {
    _tabCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    super.build(context);
    final c = context.colors;
    final state = ref.watch(feePaymentsControllerProvider);
    final ctrl = ref.read(feePaymentsControllerProvider.notifier);

    return Column(
      children: [
        Container(
          color: c.cardBg,
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
          child: Row(
            children: [
              Expanded(
                child: TabBar(
                  controller: _tabCtrl,
                  labelColor: c.accent,
                  unselectedLabelColor: c.textSecondary,
                  indicatorColor: c.accent,
                  tabs: const [
                    Tab(text: 'Payment History'),
                    Tab(text: 'Fee Structure'),
                  ],
                ),
              ),
              IconButton(
                tooltip: state.hideAmounts ? 'Show amounts' : 'Hide amounts',
                onPressed: ctrl.toggleHideAmounts,
                icon: Icon(
                  state.hideAmounts
                      ? Icons.visibility_outlined
                      : Icons.visibility_off_outlined,
                ),
              ),
            ],
          ),
        ),
        Expanded(
          child: TabBarView(
            controller: _tabCtrl,
            children: const [
              _PaymentHistoryTab(),
              FeeStructureTab(),
            ],
          ),
        ),
      ],
    );
  }
}

class _PaymentHistoryTab extends ConsumerWidget {
  const _PaymentHistoryTab();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final c = context.colors;
    final state = ref.watch(feePaymentsControllerProvider);
    final ctrl = ref.read(feePaymentsControllerProvider.notifier);

    if (state.loadingHistory && state.history == null) {
      return const SkeletonLoader(itemCount: 4, height: 112);
    }

    if (state.historyError != null && state.history == null) {
      return ErrorStateView.fromError(
        state.historyError!,
        onRetry: () => ctrl.loadHistory(forceRefresh: true),
      );
    }

    final report = state.history;
    if (report == null) {
      return EmptyStateView(
        icon: Icons.receipt_long_outlined,
        title: 'Payment History Unavailable',
        subtitle: 'Tap Retry to load your verified fee orders.',
        action: FilledButton.icon(
          onPressed: () => ctrl.loadHistory(forceRefresh: true),
          icon: const Icon(Icons.refresh_rounded, size: 18),
          label: const Text('Retry'),
        ),
      );
    }

    final q = state.search.trim().toLowerCase();
    final filtered = report.records.where((r) {
      if (state.statusFilter != 'all' && r.statusCategory != state.statusFilter) {
        return false;
      }
      if (state.yearFilter != 'ALL' && r.academicYear != state.yearFilter) {
        return false;
      }
      if (state.semesterFilter != 'ALL' && r.semester != state.semesterFilter) {
        return false;
      }
      return q.isEmpty ||
          r.orderNumber.toLowerCase().contains(q) ||
          r.head.toLowerCase().contains(q) ||
          r.subHead.toLowerCase().contains(q) ||
          r.gatewayRefNo.toLowerCase().contains(q);
    }).toList();

    final summary = report.summary;

    return RefreshIndicator(
      onRefresh: () => ctrl.loadHistory(forceRefresh: true),
      child: ListView.builder(
        padding: const EdgeInsets.fromLTRB(14, 10, 14, 96),
        itemCount: filtered.isEmpty ? 3 : filtered.length + 2,
        itemBuilder: (context, index) {
          if (index == 0) {
            return Column(
              children: [
                if (!report.complete)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 10),
                    child: AttendlyCard(
                      color: c.warningSoft,
                      borderColor: c.warning.withValues(alpha: 0.45),
                      padding: const EdgeInsets.all(10),
                      child: Row(
                        children: [
                          Icon(Icons.warning_amber_rounded, size: 18, color: c.warning),
                          const SizedBox(width: 8),
                          Expanded(
                            child: Text(
                              report.partialError?.isNotEmpty == true
                                  ? report.partialError!
                                  : 'Some payment pages could not be fetched. Totals shown may be partial.',
                              style: TextStyle(
                                fontSize: 12,
                                fontWeight: FontWeight.w600,
                                color: c.textPrimary,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                if (summary != null)
                  GridView.count(
                    crossAxisCount: 2,
                    shrinkWrap: true,
                    physics: const NeverScrollableScrollPhysics(),
                    mainAxisSpacing: 8,
                    crossAxisSpacing: 8,
                    childAspectRatio:
                        MediaQuery.textScalerOf(context).scale(1) > 1.2 ? 1.5 : 2.0,
                    children: [
                      _PayStatCard(
                        'Total Paid',
                        CurrencyFormat.formatMinor(
                          summary.totalPaidMinor,
                          currency: summary.primaryCurrency,
                          masked: state.hideAmounts,
                        ),
                        c.successSoft,
                        c.success,
                      ),
                      _PayStatCard(
                        'Current Year Paid',
                        CurrencyFormat.formatMinor(
                          summary.currentAcademicYearPaidMinor,
                          currency: summary.primaryCurrency,
                          masked: state.hideAmounts,
                        ),
                        c.accentSoft,
                        c.accentDark,
                      ),
                      _PayStatCard(
                        'Successful',
                        '${summary.successfulCount}',
                        c.mint,
                        c.mintInk,
                      ),
                      _PayStatCard(
                        'Pending / Aborted',
                        '${summary.pendingCount} / ${summary.failedOrAbortedCount}',
                        c.warningSoft,
                        c.warning,
                      ),
                    ],
                  ),
                const SizedBox(height: 10),
              ],
            );
          }

          if (index == 1) {
            return Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: Column(
                children: [
                  TextField(
                    decoration: const InputDecoration(
                      hintText: 'Search order #, fee head, or gateway ref...',
                      prefixIcon: Icon(Icons.search_rounded),
                      isDense: true,
                    ),
                    onChanged: ctrl.setSearch,
                  ),
                  const SizedBox(height: 8),
                  SingleChildScrollView(
                    scrollDirection: Axis.horizontal,
                    child: Row(
                      children: [
                        for (final st in const ['all', 'success', 'pending', 'abort', 'failed']) ...[
                          ChoiceChip(
                            label: Text(st == 'all' ? 'All' : st.toUpperCase()),
                            selected: state.statusFilter == st,
                            onSelected: (_) => ctrl.setStatusFilter(st),
                          ),
                          const SizedBox(width: 6),
                        ],
                      ],
                    ),
                  ),
                ],
              ),
            );
          }

          if (filtered.isEmpty) {
            return const EmptyStateView(
              icon: Icons.receipt_outlined,
              title: 'No Transactions Found',
              subtitle: 'No fee orders match your active filter criteria.',
            );
          }

          final tx = filtered[index - 2];
          return Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: _PaymentTransactionCard(tx: tx, masked: state.hideAmounts),
          );
        },
      ),
    );
  }
}

class _PayStatCard extends StatelessWidget {
  const _PayStatCard(this.label, this.value, this.bg, this.fg);
  final String label;
  final String value;
  final Color bg;
  final Color fg;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    return AttendlyCard(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Text(
            label,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(fontSize: 11.5, color: c.textSecondary, fontWeight: FontWeight.w600),
          ),
          const SizedBox(height: 4),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
            decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(8)),
            child: Text(
              value,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(fontWeight: FontWeight.w800, fontSize: 15, color: fg),
            ),
          ),
        ],
      ),
    );
  }
}

class _PaymentTransactionCard extends ConsumerWidget {
  const _PaymentTransactionCard({required this.tx, required this.masked});

  final PaymentTransaction tx;
  final bool masked;

  Future<void> _showDetails(BuildContext context, WidgetRef ref, bool liveStatus) async {
    final token = liveStatus ? tx.actions.statusToken : tx.actions.detailsToken;
    if (token == null || token.isEmpty) return;

    final rootNav = Navigator.of(context, rootNavigator: true);
    var dialogOpen = true;
    showDialog<void>(
      context: context,
      barrierDismissible: true,
      builder: (_) => const Center(child: CircularProgressIndicator()),
    ).then((_) => dialogOpen = false);

    try {
      final repo = ref.read(feePaymentsRepositoryProvider);
      if (liveStatus) {
        final res = await repo.fetchLiveStatus(token);
        if (dialogOpen) {
          dialogOpen = false;
          rootNav.pop();
        }
        if (!context.mounted) return;
        _showEntriesDialog(context, 'Live Status • ${res.statusLabel}', res.entries);
      } else {
        final res = await repo.fetchDetails(token);
        if (dialogOpen) {
          dialogOpen = false;
          rootNav.pop();
        }
        if (!context.mounted) return;
        _showEntriesDialog(context, res.title, res.entries);
      }
    } catch (e) {
      if (dialogOpen) {
        dialogOpen = false;
        rootNav.pop();
      }
      if (e is ApiException && e.triggersLogout) {
        await ref.read(authControllerProvider.notifier).handleSessionExpired(e.message);
        return;
      }
      if (!context.mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.toString())),
      );
    }
  }

  Future<void> _openReceipt(BuildContext context, WidgetRef ref) async {
    final token = tx.actions.receiptToken;
    if (token == null || token.isEmpty) return;
    final rootNav = Navigator.of(context, rootNavigator: true);
    var dialogOpen = true;
    showDialog<void>(
      context: context,
      barrierDismissible: true,
      builder: (_) => const Center(child: CircularProgressIndicator()),
    ).then((_) => dialogOpen = false);

    try {
      final bytes = await ref.read(feePaymentsRepositoryProvider).downloadReceiptBytes(token);
      if (dialogOpen) {
        dialogOpen = false;
        rootNav.pop();
      }
      if (!context.mounted) return;

      final isPdf = bytes.length >= 4 &&
          bytes[0] == 0x25 &&
          bytes[1] == 0x50 &&
          bytes[2] == 0x44 &&
          bytes[3] == 0x46;
      final headPreview = !isPdf && bytes.isNotEmpty
          ? utf8.decode(bytes.take(256).toList(), allowMalformed: true).trimLeft().toLowerCase()
          : '';
      final isHtml = headPreview.startsWith('<!doctype') ||
          headPreview.startsWith('<html') ||
          headPreview.startsWith('<div') ||
          headPreview.startsWith('<table');

      showDialog<void>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: Text('Receipt • ${tx.orderNumber}'),
          content: isPdf
              ? Text(
                  'Verified PDF receipt retrieved (${(bytes.length / 1024).toStringAsFixed(1)} KB). Sensitive receipt bytes remain in session memory only.',
                )
              : isHtml
                  ? Text(
                      'Verified HTML receipt retrieved (${(bytes.length / 1024).toStringAsFixed(1)} KB) for order ${tx.orderNumber}. Sensitive receipt bytes remain in session memory only.',
                    )
                  : InteractiveViewer(
                      child: Image.memory(
                        bytes,
                        fit: BoxFit.contain,
                        errorBuilder: (_, _, _) => const Text(
                          'Verified receipt retrieved, but preview format is unsupported.',
                        ),
                      ),
                    ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(ctx).pop(),
              child: const Text('Close'),
            ),
          ],
        ),
      );
    } catch (e) {
      if (dialogOpen) {
        dialogOpen = false;
        rootNav.pop();
      }
      if (e is ApiException && e.triggersLogout) {
        await ref.read(authControllerProvider.notifier).handleSessionExpired(e.message);
        return;
      }
      if (!context.mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  void _showEntriesDialog(
    BuildContext context,
    String title,
    List<PaymentDetailEntry> entries,
  ) {
    showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(title),
        content: SizedBox(
          width: double.maxFinite,
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                for (final e in entries)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 4),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Expanded(
                          flex: 2,
                          child: Text(
                            e.label,
                            style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 12),
                          ),
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          flex: 3,
                          child: Text(e.value, style: const TextStyle(fontSize: 12.5)),
                        ),
                      ],
                    ),
                  ),
              ],
            ),
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(),
            child: const Text('Close'),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final c = context.colors;
    final (bg, fg) = switch (tx.statusCategory) {
      'success' => (c.successSoft, c.success),
      'pending' => (c.warningSoft, c.warning),
      'abort' || 'failed' => (c.dangerSoft, c.danger),
      _ => (c.borderSubtle, c.textSecondary),
    };

    return AttendlyCard(
      padding: const EdgeInsets.all(13),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  tx.head.isNotEmpty ? tx.head : tx.orderNumber,
                  style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14),
                ),
              ),
              StatusPill(label: tx.statusLabel, backgroundColor: bg, foregroundColor: fg),
            ],
          ),
          const SizedBox(height: 3),
          Text(
            '${tx.subHead.isNotEmpty ? '${tx.subHead} • ' : ''}${tx.academicYear} ${tx.semester}',
            style: Theme.of(context).textTheme.bodySmall,
          ),
          const SizedBox(height: 8),
          Row(
            children: [
              Text(
                tx.amountMinor != null
                    ? CurrencyFormat.formatMinor(
                        tx.amountMinor,
                        currency: tx.currency,
                        masked: masked,
                      )
                    : (masked ? '••••' : tx.amountRaw),
                style: TextStyle(
                  fontSize: 17,
                  fontWeight: FontWeight.w800,
                  fontFeatures: const [FontFeature.tabularFigures()],
                  color: c.textPrimary,
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  'Order #${tx.orderNumber} • ${tx.orderDate}',
                  textAlign: TextAlign.end,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: Theme.of(context).textTheme.bodySmall,
                ),
              ),
            ],
          ),
          if (tx.actions.hasDetails || tx.actions.hasStatus || tx.actions.hasReceipt) ...[
            const SizedBox(height: 8),
            Wrap(
              spacing: 8,
              runSpacing: 6,
              children: [
                if (tx.actions.hasDetails)
                  OutlinedButton(
                    onPressed: () => _showDetails(context, ref, false),
                    child: const Text('Details', style: TextStyle(fontSize: 12)),
                  ),
                if (tx.actions.hasStatus)
                  OutlinedButton(
                    onPressed: () => _showDetails(context, ref, true),
                    child: const Text('Live Status', style: TextStyle(fontSize: 12)),
                  ),
                if (tx.actions.hasReceipt)
                  FilledButton.tonal(
                    onPressed: () => _openReceipt(context, ref),
                    child: const Text('Receipt', style: TextStyle(fontSize: 12)),
                  ),
              ],
            ),
          ],
        ],
      ),
    );
  }
}
