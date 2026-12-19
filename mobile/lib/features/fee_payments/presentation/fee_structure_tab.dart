import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/domain/currency_format.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/widgets/attendly_card.dart';
import '../../../core/widgets/skeleton_loader.dart';
import '../../../core/widgets/state_views.dart';
import 'fee_payments_controller.dart';

enum FeeStructureSection { overview, semester, hostel, transport, fines }

class FeeStructureTab extends ConsumerStatefulWidget {
  const FeeStructureTab({super.key});

  @override
  ConsumerState<FeeStructureTab> createState() => _FeeStructureTabState();
}

class _FeeStructureTabState extends ConsumerState<FeeStructureTab> {
  FeeStructureSection _section = FeeStructureSection.overview;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final state = ref.watch(feePaymentsControllerProvider);
    final ctrl = ref.read(feePaymentsControllerProvider.notifier);

    if (state.loadingStructure && state.structure == null) {
      return const SkeletonLoader(itemCount: 4, height: 108);
    }

    if (state.structureError != null && state.structure == null) {
      return ErrorStateView.fromError(
        state.structureError!,
        onRetry: () => ctrl.loadFeeStructure(forceRefresh: true),
      );
    }

    final structure = state.structure;
    if (structure == null) {
      return EmptyStateView(
        icon: Icons.account_balance_outlined,
        title: 'Fee Structure Not Loaded',
        subtitle: 'Tap Retry below to retrieve your semester fee breakdown.',
        action: FilledButton.icon(
          onPressed: () => ctrl.loadFeeStructure(forceRefresh: true),
          icon: const Icon(Icons.refresh_rounded, size: 18),
          label: const Text('Retry'),
        ),
      );
    }

    final sum = structure.summary;

    return RefreshIndicator(
      onRefresh: () => ctrl.loadFeeStructure(forceRefresh: true),
      child: ListView(
        padding: const EdgeInsets.fromLTRB(14, 10, 14, 96),
        children: [
          GridView.count(
            crossAxisCount: 2,
            shrinkWrap: true,
            physics: const NeverScrollableScrollPhysics(),
            mainAxisSpacing: 8,
            crossAxisSpacing: 8,
            childAspectRatio:
                MediaQuery.textScalerOf(context).scale(1) > 1.2 ? 1.5 : 2.0,
            children: [
              _SumCard(
                'Total Payable',
                CurrencyFormat.formatMinor(
                  sum.totalPayableMinor,
                  currency: sum.currency,
                  masked: state.hideAmounts,
                ),
                c.sky,
                c.skyInk,
              ),
              _SumCard(
                'Total Paid',
                CurrencyFormat.formatMinor(
                  sum.totalPaidMinor,
                  currency: sum.currency,
                  masked: state.hideAmounts,
                ),
                c.successSoft,
                c.success,
              ),
              _SumCard(
                'Outstanding',
                CurrencyFormat.formatMinor(
                  sum.totalOutstandingMinor,
                  currency: sum.currency,
                  masked: state.hideAmounts,
                ),
                sum.totalOutstandingMinor == null
                    ? c.borderSubtle
                    : (sum.totalOutstandingMinor! > 0 ? c.dangerSoft : c.mint),
                sum.totalOutstandingMinor == null
                    ? c.textSecondary
                    : (sum.totalOutstandingMinor! > 0 ? c.danger : c.mintInk),
              ),
              _SumCard(
                'Concession / Waiver',
                CurrencyFormat.formatMinor(
                  sum.totalConcessionMinor,
                  currency: sum.currency,
                  masked: state.hideAmounts,
                ),
                c.lavender,
                c.lavenderInk,
              ),
            ],
          ),
          const SizedBox(height: 10),
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Row(
              children: [
                for (final sec in FeeStructureSection.values) ...[
                  ChoiceChip(
                    label: Text(switch (sec) {
                      FeeStructureSection.overview => 'Overview',
                      FeeStructureSection.semester => 'Semester Fees',
                      FeeStructureSection.hostel => 'Hostel Fees',
                      FeeStructureSection.transport => 'Transport Fees',
                      FeeStructureSection.fines => 'Fines',
                    }),
                    selected: _section == sec,
                    onSelected: (_) => setState(() => _section = sec),
                  ),
                  const SizedBox(width: 6),
                ],
              ],
            ),
          ),
          const SizedBox(height: 10),
          if (_section == FeeStructureSection.overview) ...[
            AttendlyCard(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('Overall Dues', style: Theme.of(context).textTheme.titleMedium),
                  const SizedBox(height: 10),
                  for (final due in structure.overallDues)
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 5),
                      child: Row(
                        children: [
                          Expanded(child: Text(due.label)),
                          Text(
                            CurrencyFormat.formatMinor(
                              due.dueMinor,
                              currency: due.currency,
                              masked: state.hideAmounts,
                            ),
                            style: TextStyle(
                              fontWeight: FontWeight.w800,
                              color: due.dueMinor == null
                                  ? c.textSecondary
                                  : (due.dueMinor! > 0 ? c.danger : c.success),
                            ),
                          ),
                        ],
                      ),
                    ),
                ],
              ),
            ),
          ] else if (_section == FeeStructureSection.semester) ...[
            if (structure.semesterFees.isEmpty)
              const EmptyStateView(
                icon: Icons.school_outlined,
                title: 'No Semester Fee Records',
                subtitle: 'Your ERP returned zero semester fee lines.',
              )
            else
              for (final f in structure.semesterFees)
                Padding(
                  padding: const EdgeInsets.only(bottom: 10),
                  child: _FeeRowCard(
                    title: '${f.academicYear} • ${f.semester} (Year ${f.yearOfStudy})',
                    toPay: CurrencyFormat.formatMinor(f.toPayMinor, currency: f.currency, masked: state.hideAmounts),
                    paid: CurrencyFormat.formatMinor(f.paidMinor, currency: f.currency, masked: state.hideAmounts),
                    due: CurrencyFormat.formatMinor(f.dueMinor, currency: f.currency, masked: state.hideAmounts),
                    extra: [
                      'Gross: ${CurrencyFormat.formatMinor(f.totalWithoutConcessionMinor, currency: f.currency, masked: state.hideAmounts)}',
                      'Concession: ${CurrencyFormat.formatMinor(f.totalConcessionMinor, currency: f.currency, masked: state.hideAmounts)}',
                      if (f.receiptDetails.isNotEmpty) 'Receipts: ${f.receiptDetails}',
                    ],
                  ),
                ),
          ] else if (_section == FeeStructureSection.hostel) ...[
            if (structure.hostelFees.isEmpty)
              const EmptyStateView(
                icon: Icons.hotel_outlined,
                title: 'No Hostel Fee Records',
                subtitle: 'No hostel fee lines were returned by ERP.',
              )
            else
              for (final h in structure.hostelFees)
                Padding(
                  padding: const EdgeInsets.only(bottom: 10),
                  child: _FeeRowCard(
                    title: '${h.academicYear} • ${h.semester} • ${h.campusName}',
                    toPay: CurrencyFormat.formatMinor(h.toPayMinor, currency: h.currency, masked: state.hideAmounts),
                    paid: CurrencyFormat.formatMinor(h.paidMinor, currency: h.currency, masked: state.hideAmounts),
                    due: CurrencyFormat.formatMinor(h.dueMinor, currency: h.currency, masked: state.hideAmounts),
                    extra: [
                      'Room Type: ${h.roomType}',
                      'Mess: ${CurrencyFormat.formatMinor(h.messFeeMinor, currency: h.currency, masked: state.hideAmounts)}',
                      'Waiver: ${CurrencyFormat.formatMinor(h.feeWaiverMinor, currency: h.currency, masked: state.hideAmounts)}',
                    ],
                  ),
                ),
          ] else if (_section == FeeStructureSection.transport) ...[
            if (structure.transportFees.isEmpty)
              const EmptyStateView(
                icon: Icons.directions_bus_outlined,
                title: 'No Transport Fee Records',
                subtitle: 'No transport fee lines were returned by ERP.',
              )
            else
              for (final t in structure.transportFees)
                Padding(
                  padding: const EdgeInsets.only(bottom: 10),
                  child: _FeeRowCard(
                    title: '${t.academicYear} • ${t.semester} (Year ${t.yearOfStudy})',
                    toPay: CurrencyFormat.formatMinor(t.toPayMinor, currency: t.currency, masked: state.hideAmounts),
                    paid: CurrencyFormat.formatMinor(t.paidMinor, currency: t.currency, masked: state.hideAmounts),
                    due: CurrencyFormat.formatMinor(t.dueMinor, currency: t.currency, masked: state.hideAmounts),
                    extra: [
                      'Waiver: ${CurrencyFormat.formatMinor(t.feeWaiverMinor, currency: t.currency, masked: state.hideAmounts)}',
                      if (t.receiptDetails.isNotEmpty) 'Receipts: ${t.receiptDetails}',
                    ],
                  ),
                ),
          ] else ...[
            if (structure.fines.isEmpty)
              const EmptyStateView(
                icon: Icons.verified_outlined,
                title: 'No Fine Records',
                subtitle: 'Your ERP returned zero fine entries.',
              )
            else
              for (final fine in structure.fines)
                Padding(
                  padding: const EdgeInsets.only(bottom: 10),
                  child: _FeeRowCard(
                    title: '${fine.academicYear} • ${fine.semester}',
                    toPay: CurrencyFormat.formatMinor(fine.toPayMinor, currency: fine.currency, masked: state.hideAmounts),
                    paid: CurrencyFormat.formatMinor(fine.paidMinor, currency: fine.currency, masked: state.hideAmounts),
                    due: CurrencyFormat.formatMinor(fine.dueMinor, currency: fine.currency, masked: state.hideAmounts),
                    extra: ['Details: ${fine.toPayList}'],
                  ),
                ),
          ],
        ],
      ),
    );
  }
}

class _SumCard extends StatelessWidget {
  const _SumCard(this.label, this.value, this.bg, this.fg);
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
            style: TextStyle(
              fontSize: 11.5,
              color: c.textSecondary,
              fontWeight: FontWeight.w600,
            ),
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

class _FeeRowCard extends StatelessWidget {
  const _FeeRowCard({
    required this.title,
    required this.toPay,
    required this.paid,
    required this.due,
    required this.extra,
  });

  final String title;
  final String toPay;
  final String paid;
  final String due;
  final List<String> extra;

  @override
  Widget build(BuildContext context) {
    return AttendlyCard(
      padding: const EdgeInsets.all(13),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(title, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14)),
          const SizedBox(height: 8),
          Row(
            children: [
              Expanded(child: _MiniKV('To Pay', toPay)),
              Expanded(child: _MiniKV('Paid', paid)),
              Expanded(child: _MiniKV('Due', due)),
            ],
          ),
          if (extra.isNotEmpty) ...[
            const SizedBox(height: 8),
            for (final line in extra)
              Text(line, style: Theme.of(context).textTheme.bodySmall),
          ],
        ],
      ),
    );
  }
}

class _MiniKV extends StatelessWidget {
  const _MiniKV(this.k, this.v);
  final String k;
  final String v;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(k, style: TextStyle(fontSize: 11, color: c.textSecondary)),
        Text(v, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13)),
      ],
    );
  }
}
