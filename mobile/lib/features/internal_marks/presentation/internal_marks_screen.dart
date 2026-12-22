import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/theme/app_theme.dart';
import '../../../core/widgets/attendly_card.dart';
import '../../../core/widgets/skeleton_loader.dart';
import '../../../core/widgets/state_views.dart';
import '../../academic_session/presentation/academic_session_sheet.dart';
import '../domain/internal_marks_models.dart';
import 'internal_marks_controller.dart';

class InternalMarksScreen extends ConsumerStatefulWidget {
  const InternalMarksScreen({super.key});

  @override
  ConsumerState<InternalMarksScreen> createState() =>
      _InternalMarksScreenState();
}

class _InternalMarksScreenState extends ConsumerState<InternalMarksScreen>
    with AutomaticKeepAliveClientMixin {
  @override
  bool get wantKeepAlive => true;

  @override
  void initState() {
    super.initState();
    Future.microtask(
      () => ref.read(internalMarksControllerProvider.notifier).ensureLoaded(),
    );
  }

  @override
  Widget build(BuildContext context) {
    super.build(context);
    final c = context.colors;
    final state = ref.watch(internalMarksControllerProvider);
    final ctrl = ref.read(internalMarksControllerProvider.notifier);

    if (state.loading && state.report == null) {
      return const SkeletonLoader(itemCount: 4, height: 108);
    }

    if (state.error != null && state.report == null) {
      return ErrorStateView.fromError(
        state.error!,
        onRetry: () => ctrl.load(forceRefresh: true),
      );
    }

    final report = state.report;
    final q = state.search.trim().toLowerCase();
    final filtered = (report?.courses ?? const <InternalMarksCourse>[])
        .where((course) =>
            q.isEmpty ||
            course.courseCode.toLowerCase().contains(q) ||
            course.courseName.toLowerCase().contains(q))
        .toList();

    return RefreshIndicator(
      onRefresh: () => ctrl.load(forceRefresh: true),
      child: ListView.builder(
        padding: const EdgeInsets.fromLTRB(14, 10, 14, 96),
        itemCount: filtered.isEmpty ? 3 : filtered.length + 2,
        itemBuilder: (context, index) {
          if (index == 0) {
            return Column(
              crossAxisAlignment: CrossAxisAlignment.start,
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
                      onRefresh: () => ctrl.load(forceRefresh: true),
                    ),
                  ),
                AttendlyCard(
                  color: c.warningSoft,
                  borderColor: c.warning.withValues(alpha: 0.45),
                  padding: const EdgeInsets.all(12),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      StatusPill(
                        label: 'BETA',
                        backgroundColor: c.warning,
                        foregroundColor: Colors.white,
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Text(
                          'Evaluation components are available. Live numerical marks integration is currently under development.',
                          style: TextStyle(
                            fontSize: 12.5,
                            fontWeight: FontWeight.w600,
                            color: c.textPrimary,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 10),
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
                                key: ValueKey('im_yr_${state.selectedYear}'),
                                initialValue: state.selectedYear.isEmpty
                                    ? null
                                    : state.selectedYear,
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
                                onChanged: state.loading
                                    ? null
                                    : (v) => ctrl.load(
                                          year: v,
                                          semester: state.selectedSemester,
                                          forceRefresh: true,
                                        ),
                              ),
                            ),
                            const SizedBox(width: 8),
                            Expanded(
                              child: DropdownButtonFormField<String>(
                                key: ValueKey('im_sem_${state.selectedSemester}'),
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
                                          value: s.value,
                                          child: Text(s.label, overflow: TextOverflow.ellipsis),
                                        ))
                                    .toList(),
                                onChanged: state.loading
                                    ? null
                                    : (v) => ctrl.load(
                                          year: state.selectedYear,
                                          semester: v,
                                          forceRefresh: true,
                                        ),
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
              child: TextField(
                decoration: const InputDecoration(
                  hintText: 'Search subjects by code or name...',
                  prefixIcon: Icon(Icons.search_rounded),
                  isDense: true,
                ),
                onChanged: ctrl.setSearch,
              ),
            );
          }

          if (filtered.isEmpty) {
            return const EmptyStateView(
              icon: Icons.assignment_outlined,
              title: 'No Course Internals Found',
              subtitle:
                  'Try selecting another academic year/semester or refreshing from ERP.',
            );
          }

          final course = filtered[index - 2];
          return Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: _InternalMarksCourseCard(
              course: course,
              detailsByToken: state.detailsByToken,
              loadingTokens: state.loadingTokens,
              failedTokens: state.failedTokens,
              onExpand: () => ctrl.loadDetailsForCourse(course),
              onRetryComponent: (comp) => ctrl.retryComponentDetail(course, comp),
            ),
          );
        },
      ),
    );
  }
}

class _InternalMarksCourseCard extends StatefulWidget {
  const _InternalMarksCourseCard({
    required this.course,
    required this.detailsByToken,
    required this.loadingTokens,
    required this.failedTokens,
    required this.onExpand,
    required this.onRetryComponent,
  });

  final InternalMarksCourse course;
  final Map<String, AssessmentDetail> detailsByToken;
  final Set<String> loadingTokens;
  final Set<String> failedTokens;
  final VoidCallback onExpand;
  final void Function(EvaluationComponent component) onRetryComponent;

  @override
  State<_InternalMarksCourseCard> createState() =>
      _InternalMarksCourseCardState();
}

class _InternalMarksCourseCardState extends State<_InternalMarksCourseCard> {
  bool _expanded = false;

  String _formatScore(double v) =>
      v == v.roundToDouble() ? v.toInt().toString() : v.toStringAsFixed(2);

  @override
  Widget build(BuildContext context) {
    final c = context.colors;

    return AttendlyCard(
      padding: EdgeInsets.zero,
      child: InkWell(
        borderRadius: BorderRadius.circular(18),
        onTap: () {
          setState(() => _expanded = !_expanded);
          if (_expanded) widget.onExpand();
        },
        child: Padding(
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
                        Text(
                          widget.course.courseName,
                          style: const TextStyle(
                            fontWeight: FontWeight.w700,
                            fontSize: 14.5,
                          ),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          '${widget.course.courseCode} • ${widget.course.components.length} components',
                          style: Theme.of(context).textTheme.bodySmall,
                        ),
                      ],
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
                for (final comp in widget.course.components) ...[
                  Builder(
                    builder: (context) {
                      final detail = comp.detailToken != null
                          ? widget.detailsByToken[comp.detailToken!]
                          : null;
                      final isLoading = comp.detailToken != null &&
                          widget.loadingTokens.contains(comp.detailToken!);
                      final isFailed = comp.detailToken != null &&
                          widget.failedTokens.contains(comp.detailToken!);
                      final obtained = comp.obtainedMarks ?? detail?.obtainedMarks;
                      final maximum = comp.maximumMarks ?? detail?.maximumMarks;
                      final detailState = detail?.detailState ?? '';
                      final statusLabel = detailState == 'pending' ||
                              comp.publicationStatus == 'pending'
                          ? 'Pending'
                          : detailState == 'not_published' ||
                                  comp.publicationStatus == 'unpublished'
                              ? 'Not published'
                              : 'Marks unavailable';

                      return Padding(
                        padding: const EdgeInsets.symmetric(vertical: 6),
                        child: Row(
                          children: [
                            Expanded(
                              child: Text(
                                comp.componentName,
                                style: const TextStyle(
                                  fontSize: 13.5,
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                            ),
                            const SizedBox(width: 8),
                            if (isLoading)
                              const SizedBox(
                                width: 14,
                                height: 14,
                                child: CircularProgressIndicator(strokeWidth: 2),
                              )
                            else if (obtained != null)
                              Text(
                                maximum != null
                                    ? '${_formatScore(obtained)} / ${_formatScore(maximum)}'
                                    : _formatScore(obtained),
                                style: TextStyle(
                                  fontSize: 13.5,
                                  fontWeight: FontWeight.w800,
                                  color: c.accentDark,
                                ),
                              )
                            else if (isFailed)
                              InkWell(
                                borderRadius: BorderRadius.circular(8),
                                onTap: () => widget.onRetryComponent(comp),
                                child: Padding(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 6,
                                    vertical: 2,
                                  ),
                                  child: Row(
                                    mainAxisSize: MainAxisSize.min,
                                    children: [
                                      Icon(Icons.refresh_rounded,
                                          size: 14, color: c.warning),
                                      const SizedBox(width: 4),
                                      Text(
                                        'Retry',
                                        style: TextStyle(
                                          fontSize: 12,
                                          fontWeight: FontWeight.w700,
                                          color: c.warning,
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                              )
                            else
                              Text(
                                statusLabel,
                                style: TextStyle(
                                  fontSize: 12,
                                  fontWeight: FontWeight.w600,
                                  color: c.textSecondary,
                                ),
                              ),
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
    );
  }
}
