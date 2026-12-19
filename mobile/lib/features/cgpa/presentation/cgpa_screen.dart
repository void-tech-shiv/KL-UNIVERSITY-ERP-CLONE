import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/theme/app_theme.dart';
import '../../../core/widgets/attendly_card.dart';
import '../../../core/widgets/skeleton_loader.dart';
import '../../../core/widgets/state_views.dart';
import '../../settings/presentation/settings_controller.dart';
import '../domain/cgpa_models.dart';
import 'cgpa_controller.dart';

class CgpaScreen extends ConsumerStatefulWidget {
  const CgpaScreen({super.key});

  @override
  ConsumerState<CgpaScreen> createState() => _CgpaScreenState();
}

class _CgpaScreenState extends ConsumerState<CgpaScreen>
    with AutomaticKeepAliveClientMixin {
  @override
  bool get wantKeepAlive => true;

  bool _temporaryReveal = false;

  @override
  void initState() {
    super.initState();
    Future.microtask(() => ref.read(cgpaControllerProvider.notifier).ensureLoaded());
  }

  @override
  Widget build(BuildContext context) {
    super.build(context);
    final c = context.colors;
    final state = ref.watch(cgpaControllerProvider);
    final ctrl = ref.read(cgpaControllerProvider.notifier);
    final prefs = ref.watch(settingsControllerProvider);
    final masked = !prefs.showCgpa && !_temporaryReveal;

    if (state.loading && state.report == null) {
      return const SkeletonLoader(itemCount: 4, height: 100);
    }

    if (state.error != null && state.report == null) {
      return ErrorStateView.fromError(
        state.error!,
        onRetry: () => ctrl.load(forceRefresh: true),
      );
    }

    final report = state.report;
    if (report == null) {
      return const EmptyStateView(
        icon: Icons.school_outlined,
        title: 'CGPA Not Loaded',
        subtitle: 'Pull down to fetch your verified grade and credit summary.',
      );
    }

    final semesters = <String>{
      'ALL',
      for (final course in report.courses) '${course.academicYear} • ${course.semester}',
    }.toList();

    final q = state.search.trim().toLowerCase();
    final filtered = report.courses.where((course) {
      final matchesSearch = q.isEmpty ||
          course.code.toLowerCase().contains(q) ||
          course.name.toLowerCase().contains(q);
      final key = '${course.academicYear} • ${course.semester}';
      final matchesSem = state.semesterFilter == 'ALL' || state.semesterFilter == key;
      return matchesSearch && matchesSem;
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
                AttendlyCard(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 14,
                              vertical: 10,
                            ),
                            decoration: BoxDecoration(
                              color: c.accentSoft,
                              borderRadius: BorderRadius.circular(14),
                            ),
                            child: Column(
                              children: [
                                Text(
                                  'CGPA',
                                  style: TextStyle(
                                    fontSize: 11,
                                    fontWeight: FontWeight.w700,
                                    color: c.accentDark,
                                  ),
                                ),
                                Text(
                                  masked ? '•••' : report.cgpa.toStringAsFixed(2),
                                  style: TextStyle(
                                    fontSize: 24,
                                    fontWeight: FontWeight.w800,
                                    color: c.accentDark,
                                  ),
                                ),
                              ],
                            ),
                          ),
                          const SizedBox(width: 14),
                          Expanded(
                            child: Wrap(
                              spacing: 12,
                              runSpacing: 8,
                              children: [
                                _CreditBadge(
                                  'Registered',
                                  masked ? '••' : '${report.registeredCredits}',
                                ),
                                _CreditBadge(
                                  'Obtained',
                                  masked ? '••' : '${report.obtainedCredits}',
                                ),
                                _CreditBadge(
                                  'Awaiting',
                                  masked ? '••' : '${report.awaitingCredits}',
                                ),
                                _CreditBadge(
                                  'Declared',
                                  masked ? '••' : '${report.declaredCredits}',
                                ),
                              ],
                            ),
                          ),
                          IconButton(
                            tooltip: masked ? 'Temporarily reveal CGPA' : 'Mask CGPA',
                            onPressed: () =>
                                setState(() => _temporaryReveal = !_temporaryReveal),
                            icon: Icon(
                              masked
                                  ? Icons.visibility_outlined
                                  : Icons.visibility_off_outlined,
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
            return Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: Column(
                children: [
                  TextField(
                    decoration: const InputDecoration(
                      hintText: 'Search courses or grade...',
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
                        for (final sem in semesters) ...[
                          ChoiceChip(
                            label: Text(sem == 'ALL' ? 'All Semesters' : sem),
                            selected: state.semesterFilter == sem,
                            onSelected: (_) => ctrl.setSemesterFilter(sem),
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
              icon: Icons.filter_none_rounded,
              title: 'No Matching Grade Records',
              subtitle: 'Clear filters to see all declared courses.',
            );
          }

          final course = filtered[index - 2];
          return Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: _CgpaCourseCard(course: course, masked: masked),
          );
        },
      ),
    );
  }
}

class _CreditBadge extends StatelessWidget {
  const _CreditBadge(this.label, this.value);
  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(label, style: TextStyle(fontSize: 11, color: c.textSecondary)),
        Text(
          value,
          style: TextStyle(
            fontSize: 14,
            fontWeight: FontWeight.w700,
            color: c.textPrimary,
          ),
        ),
      ],
    );
  }
}

class _CgpaCourseCard extends StatelessWidget {
  const _CgpaCourseCard({required this.course, required this.masked});
  final CgpaCourse course;
  final bool masked;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    return AttendlyCard(
      padding: const EdgeInsets.all(13),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  course.name,
                  style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14),
                ),
                const SizedBox(height: 2),
                Text(
                  '${course.code} • ${course.academicYear} ${course.semester} • ${course.credits} cr',
                  style: Theme.of(context).textTheme.bodySmall,
                ),
              ],
            ),
          ),
          const SizedBox(width: 10),
          Column(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              StatusPill(
                label: masked ? '••' : course.grade,
                backgroundColor: c.mint,
                foregroundColor: c.mintInk,
              ),
              const SizedBox(height: 4),
              Text(
                masked ? 'GP ••' : 'GP ${course.gradePoint}',
                style: Theme.of(context).textTheme.bodySmall,
              ),
            ],
          ),
        ],
      ),
    );
  }
}
