import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/domain/ist_clock.dart';
import '../../../core/domain/scheduling_engine.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/widgets/attendly_card.dart';
import '../../../core/widgets/skeleton_loader.dart';
import '../../../core/widgets/state_views.dart';
import '../../notifications/presentation/notifications_controller.dart';
import '../domain/seating_models.dart';
import 'seating_controller.dart';

class ExamSeatingScreen extends ConsumerStatefulWidget {
  const ExamSeatingScreen({super.key});

  @override
  ConsumerState<ExamSeatingScreen> createState() => _ExamSeatingScreenState();
}

class _ExamSeatingScreenState extends ConsumerState<ExamSeatingScreen>
    with AutomaticKeepAliveClientMixin {
  SeatingReport? _lastNotifReport;

  @override
  bool get wantKeepAlive => true;

  @override
  void initState() {
    super.initState();
    Future.microtask(() {
      if (mounted) {
        ref.read(seatingControllerProvider.notifier).ensureLoaded();
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    super.build(context);
    final c = context.colors;
    final state = ref.watch(seatingControllerProvider);
    final ctrl = ref.read(seatingControllerProvider.notifier);

    if (state.report != null && !identical(_lastNotifReport, state.report)) {
      _lastNotifReport = state.report;
      final seats = state.report!.records;
      Future.microtask(() {
        if (!mounted) return;
        ref.read(notificationsControllerProvider.notifier).syncFromAcademicData(
              seats: seats,
            );
      });
    }

    if (state.loading && state.report == null) {
      return const SkeletonLoader(itemCount: 4, height: 100);
    }

    if (state.error != null && state.report == null) {
      return ErrorStateView.fromError(
        state.error!,
        onRetry: () => ctrl.load(forceRefresh: true),
      );
    }

    final records = state.report?.records ?? const <SeatRecord>[];
    final summary = SeatingController.summarize(records);
    final q = state.search.trim().toLowerCase();

    final filtered = records.where((r) {
      final cat = r.dateCategory;
      final matchesFilter = switch (state.filter) {
        SeatingFilter.all => true,
        SeatingFilter.today => cat == ExamDateCategory.today,
        SeatingFilter.upcoming => cat == ExamDateCategory.upcoming,
        SeatingFilter.past => cat == ExamDateCategory.past,
      };
      if (!matchesFilter) return false;
      return q.isEmpty ||
          r.courseCode.toLowerCase().contains(q) ||
          r.roomNo.toLowerCase().contains(q) ||
          r.examType.toLowerCase().contains(q);
    }).toList();

    return RefreshIndicator(
      onRefresh: () => ctrl.load(forceRefresh: true),
      child: ListView.builder(
        padding: const EdgeInsets.fromLTRB(14, 10, 14, 96),
        itemCount: filtered.isEmpty ? 3 : filtered.length + 2,
        itemBuilder: (context, index) {
          if (index == 0) {
            return Column(
              children: [
                if (state.syncedAtMs != null)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 10),
                    child: SyncStatusBanner(
                      syncedAtMs: state.syncedAtMs!,
                      isOfflineStale: state.isOfflineStale,
                      onRefresh: () => ctrl.load(forceRefresh: true),
                    ),
                  ),
                GridView.count(
                  crossAxisCount: 2,
                  shrinkWrap: true,
                  physics: const NeverScrollableScrollPhysics(),
                  mainAxisSpacing: 8,
                  crossAxisSpacing: 8,
                  childAspectRatio:
                      MediaQuery.textScalerOf(context).scale(1) > 1.2 ? 1.55 : 2.05,
                  children: [
                    _SeatingSummaryCard("Today's Exams", '${summary.today}', c.successSoft, c.success),
                    _SeatingSummaryCard('Upcoming Exams', '${summary.upcoming}', c.sky, c.skyInk),
                    _SeatingSummaryCard('Past Exams', '${summary.past}', c.borderSubtle, c.textSecondary),
                    _SeatingSummaryCard('Total Exams', '${summary.total}', c.accentSoft, c.accentDark),
                  ],
                ),
                const SizedBox(height: 8),
                AttendlyCard(
                  padding: const EdgeInsets.all(12),
                  child: Row(
                    children: [
                      Icon(Icons.meeting_room_outlined, color: c.accent, size: 20),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'Nearest Exam Room',
                              style: TextStyle(
                                fontSize: 11.5,
                                fontWeight: FontWeight.w600,
                                color: c.textSecondary,
                              ),
                            ),
                            Text(
                              summary.nearest == null
                                  ? 'No upcoming exams'
                                  : 'Room ${summary.nearest!.roomNo} • ${summary.nearest!.courseCode} (${summary.nearest!.examSlot})',
                              style: const TextStyle(
                                fontWeight: FontWeight.w700,
                                fontSize: 13.5,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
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
                  SingleChildScrollView(
                    scrollDirection: Axis.horizontal,
                    child: Row(
                      children: [
                        ChoiceChip(
                          label: Text('All (${summary.total})'),
                          selected: state.filter == SeatingFilter.all,
                          onSelected: (_) => ctrl.setFilter(SeatingFilter.all),
                        ),
                        const SizedBox(width: 6),
                        ChoiceChip(
                          label: Text('Today (${summary.today})'),
                          selected: state.filter == SeatingFilter.today,
                          onSelected: (_) => ctrl.setFilter(SeatingFilter.today),
                        ),
                        const SizedBox(width: 6),
                        ChoiceChip(
                          label: Text('Upcoming (${summary.upcoming})'),
                          selected: state.filter == SeatingFilter.upcoming,
                          onSelected: (_) => ctrl.setFilter(SeatingFilter.upcoming),
                        ),
                        const SizedBox(width: 6),
                        ChoiceChip(
                          label: Text('Past (${summary.past})'),
                          selected: state.filter == SeatingFilter.past,
                          onSelected: (_) => ctrl.setFilter(SeatingFilter.past),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 8),
                  TextField(
                    decoration: const InputDecoration(
                      hintText: 'Search course code, room, or exam type...',
                      prefixIcon: Icon(Icons.search_rounded),
                      isDense: true,
                    ),
                    onChanged: ctrl.setSearch,
                  ),
                ],
              ),
            );
          }

          if (filtered.isEmpty) {
            final msg = switch (state.filter) {
              SeatingFilter.today => 'No exams scheduled today.',
              SeatingFilter.upcoming => 'No upcoming exams.',
              SeatingFilter.past => 'No past exams found.',
              SeatingFilter.all => 'No exam seating records found.',
            };
            return EmptyStateView(
              icon: Icons.event_seat_outlined,
              title: msg,
              subtitle: 'Check back once the university publishes seating allotments.',
            );
          }

          final seat = filtered[index - 2];
          final cat = seat.dateCategory;
          final (label, bg, fg) = seat.cancelled
              ? ('Cancelled', c.dangerSoft, c.danger)
              : switch (cat) {
                  ExamDateCategory.today => ('Today', c.successSoft, c.success),
                  ExamDateCategory.upcoming => ('Upcoming', c.sky, c.skyInk),
                  _ => ('Past', c.borderSubtle, c.textSecondary),
                };
          final normIso = IstClock.normalizeExamDateIso(seat.examDate);
          final timeSuffix =
              (seat.startTime != null && seat.endTime != null)
                  ? ' • ${seat.startTime} - ${seat.endTime}'
                  : '';

          return Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: AttendlyCard(
              padding: const EdgeInsets.all(13),
              child: Row(
                children: [
                  ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 108),
                    child: Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 11,
                        vertical: 8,
                      ),
                      decoration: BoxDecoration(
                        color: c.accentSoft,
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: Column(
                        children: [
                          Text(
                            seat.roomNo,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              fontWeight: FontWeight.w800,
                              fontSize: 13.5,
                              color: c.accentDark,
                            ),
                          ),
                          Text(
                            seat.examSlot,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              fontSize: 11,
                              fontWeight: FontWeight.w600,
                              color: c.textSecondary,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          seat.courseCode,
                          style: const TextStyle(
                            fontWeight: FontWeight.w700,
                            fontSize: 14,
                          ),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          '${normIso != null ? IstClock.formatAcademicDateFull(normIso) : seat.examDate} • ${seat.examType}$timeSuffix',
                          style: Theme.of(context).textTheme.bodySmall,
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(width: 8),
                  StatusPill(label: label, backgroundColor: bg, foregroundColor: fg),
                ],
              ),
            ),
          );
        },
      ),
    );
  }
}

class _SeatingSummaryCard extends StatelessWidget {
  const _SeatingSummaryCard(this.label, this.value, this.bg, this.fg);
  final String label;
  final String value;
  final Color bg;
  final Color fg;

  @override
  Widget build(BuildContext context) {
    return AttendlyCard(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
      child: Row(
        children: [
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
            decoration: BoxDecoration(
              color: bg,
              borderRadius: BorderRadius.circular(10),
            ),
            child: Text(
              value,
              style: TextStyle(
                fontWeight: FontWeight.w800,
                fontSize: 16,
                color: fg,
              ),
            ),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Text(
              label,
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 12.5),
            ),
          ),
        ],
      ),
    );
  }
}
