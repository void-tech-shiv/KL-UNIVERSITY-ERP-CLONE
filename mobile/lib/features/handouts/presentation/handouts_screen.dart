import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/theme/app_theme.dart';
import '../../../core/widgets/attendly_card.dart';
import '../../../core/widgets/skeleton_loader.dart';
import '../../../core/widgets/state_views.dart';
import '../../academic_session/presentation/academic_session_sheet.dart';
import '../domain/handout_models.dart';
import 'handouts_controller.dart';

class HandoutsScreen extends ConsumerStatefulWidget {
  const HandoutsScreen({super.key});

  @override
  ConsumerState<HandoutsScreen> createState() => _HandoutsScreenState();
}

class _HandoutsScreenState extends ConsumerState<HandoutsScreen>
    with AutomaticKeepAliveClientMixin {
  @override
  bool get wantKeepAlive => true;

  @override
  void initState() {
    super.initState();
    Future.microtask(
      () => ref.read(handoutsControllerProvider.notifier).ensureLoaded(),
    );
  }

  @override
  Widget build(BuildContext context) {
    super.build(context);
    final c = context.colors;
    final state = ref.watch(handoutsControllerProvider);
    final ctrl = ref.read(handoutsControllerProvider.notifier);

    if (state.loading && state.list == null) {
      return const SkeletonLoader(itemCount: 4, height: 96);
    }

    if (state.error != null && state.list == null) {
      return ErrorStateView.fromError(
        state.error!,
        onRetry: () => ctrl.load(forceRefresh: true),
      );
    }

    final list = state.list;
    final q = state.search.trim().toLowerCase();
    final filtered = (list?.courses ?? const <HandoutCourseItem>[])
        .where((item) =>
            q.isEmpty ||
            item.courseCode.toLowerCase().contains(q) ||
            item.courseName.toLowerCase().contains(q) ||
            item.offeredBy.toLowerCase().contains(q))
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
                if (state.syncedAtMs != null)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 10),
                    child: SyncStatusBanner(
                      syncedAtMs: state.syncedAtMs!,
                      isOfflineStale: state.isOfflineStale,
                      onRefresh: () => ctrl.load(forceRefresh: true),
                    ),
                  ),
                if (list != null)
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
                                key: ValueKey('ho_yr_${state.selectedYear}'),
                                initialValue: list.years.any((y) => y.value == state.selectedYear)
                                    ? state.selectedYear
                                    : null,
                                isExpanded: true,
                                decoration: const InputDecoration(
                                  labelText: 'Academic Year',
                                  isDense: true,
                                ),
                                items: list.years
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
                                key: ValueKey('ho_sem_${state.selectedSemester}'),
                                initialValue: list.semesters.any((s) => s.value == state.selectedSemester)
                                    ? state.selectedSemester
                                    : null,
                                isExpanded: true,
                                decoration: const InputDecoration(
                                  labelText: 'Semester',
                                  isDense: true,
                                ),
                                items: list.semesters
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
                  hintText: 'Search handouts by code, title, or department...',
                  prefixIcon: Icon(Icons.search_rounded),
                  isDense: true,
                ),
                onChanged: ctrl.setSearch,
              ),
            );
          }

          if (filtered.isEmpty) {
            return const EmptyStateView(
              icon: Icons.library_books_outlined,
              title: 'No Course Handouts Found',
              subtitle:
                  'Select another academic year or semester, or pull down to refresh from ERP.',
            );
          }

          final course = filtered[index - 2];
          return Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: AttendlyCard(
              padding: EdgeInsets.zero,
              child: ListTile(
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(18),
                ),
                contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
                title: Text(
                  course.courseName,
                  style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14.5),
                ),
                subtitle: Padding(
                  padding: const EdgeInsets.only(top: 4),
                  child: Text(
                    [
                      course.courseCode,
                      if (course.academicYear.isNotEmpty) course.academicYear,
                      if (course.semester.isNotEmpty) course.semester,
                      if (course.offeredBy.isNotEmpty) course.offeredBy,
                    ].join(' • '),
                    style: TextStyle(fontSize: 12, color: c.textSecondary),
                  ),
                ),
                trailing: Icon(Icons.chevron_right_rounded, color: c.textSecondary),
                onTap: () {
                  ctrl.openCourseDetail(course);
                  Navigator.of(context).push(
                    MaterialPageRoute<void>(
                      builder: (_) => HandoutDetailScreen(course: course),
                    ),
                  );
                },
              ),
            ),
          );
        },
      ),
    );
  }
}

class HandoutDetailScreen extends ConsumerStatefulWidget {
  const HandoutDetailScreen({super.key, required this.course});

  final HandoutCourseItem course;

  @override
  ConsumerState<HandoutDetailScreen> createState() => _HandoutDetailScreenState();
}

class _HandoutDetailScreenState extends ConsumerState<HandoutDetailScreen>
    with SingleTickerProviderStateMixin {
  late final TabController _tabCtrl;
  String _search = '';
  bool _allExpanded = true;
  int _selectedPlanIdx = 0;

  @override
  void initState() {
    super.initState();
    _tabCtrl = TabController(length: 6, vsync: this);
  }

  @override
  void dispose() {
    _tabCtrl.dispose();
    super.dispose();
  }

  bool _matches(String text) =>
      _search.trim().isEmpty || text.toLowerCase().contains(_search.trim().toLowerCase());

  Future<void> _copyActiveTab(HandoutDetail detail) async {
    final idx = _tabCtrl.index;
    final text = switch (idx) {
      0 => detail.overviewRows.map((r) => '${r.label}: ${r.value}').join('\n'),
      1 => detail.syllabusRaw.isNotEmpty
          ? detail.syllabusRaw
          : detail.referenceRows.map((r) => '${r.label}: ${r.value}').join('\n'),
      2 => detail.outcomes.map((o) => '${o.co}: ${o.outcome}').join('\n'),
      3 => detail.deliveryPlans.isNotEmpty
          ? detail.deliveryPlans[_selectedPlanIdx.clamp(0, detail.deliveryPlans.length - 1)].rows
              .map((r) => r.join(' | '))
              .join('\n')
          : '',
      4 => detail.evaluation
          .map((e) => '${e.component}: ${e.weightage}% (${e.maxMarks} marks)')
          .join('\n'),
      _ => detail.faculty
          .map((f) => '${f.name} | ${f.component} | ${f.sections} | ${f.roomNo}')
          .join('\n'),
    };
    if (text.isEmpty) return;
    await Clipboard.setData(ClipboardData(text: text));
    if (mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Section copied to clipboard')),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final state = ref.watch(handoutsControllerProvider);
    final ctrl = ref.read(handoutsControllerProvider.notifier);
    final detail = state.detail;

    return Scaffold(
      backgroundColor: c.bgPrimary,
      appBar: AppBar(
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              detail?.courseCode.isNotEmpty == true ? detail!.courseCode : widget.course.courseCode,
              style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800),
            ),
            Text(
              detail?.courseName.isNotEmpty == true ? detail!.courseName : widget.course.courseName,
              style: TextStyle(fontSize: 11.5, color: c.textSecondary),
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
            ),
          ],
        ),
        actions: [
          if (detail != null)
            IconButton(
              tooltip: _allExpanded ? 'Collapse units' : 'Expand units',
              icon: Icon(
                _allExpanded ? Icons.unfold_less_rounded : Icons.unfold_more_rounded,
              ),
              onPressed: () => setState(() => _allExpanded = !_allExpanded),
            ),
          if (detail != null)
            IconButton(
              tooltip: 'Copy active section',
              icon: const Icon(Icons.copy_rounded),
              onPressed: () => _copyActiveTab(detail),
            ),
          IconButton(
            tooltip: 'Refresh handout',
            icon: const Icon(Icons.refresh_rounded),
            onPressed: () => ctrl.openCourseDetail(widget.course, forceRefresh: true),
          ),
        ],
        bottom: TabBar(
          controller: _tabCtrl,
          isScrollable: true,
          tabAlignment: TabAlignment.start,
          tabs: const [
            Tab(text: 'Overview'),
            Tab(text: 'Syllabus'),
            Tab(text: 'Outcomes'),
            Tab(text: 'Delivery Plan'),
            Tab(text: 'Evaluation'),
            Tab(text: 'Faculty'),
          ],
        ),
      ),
      body: state.loadingDetail && detail == null
          ? const SkeletonLoader(itemCount: 5, height: 90)
          : state.detailError != null && detail == null
              ? ErrorStateView.fromError(
                  state.detailError!,
                  onRetry: () => ctrl.openCourseDetail(widget.course, forceRefresh: true),
                )
              : detail == null
                  ? const EmptyStateView(
                      icon: Icons.library_books_outlined,
                      title: 'Handout Unavailable',
                      subtitle: 'Could not load course handout details.',
                    )
                  : Column(
                      children: [
                        Padding(
                          padding: const EdgeInsets.fromLTRB(14, 10, 14, 6),
                          child: TextField(
                            decoration: const InputDecoration(
                              hintText: 'Search inside handout...',
                              prefixIcon: Icon(Icons.search_rounded),
                              isDense: true,
                            ),
                            onChanged: (v) => setState(() => _search = v),
                          ),
                        ),
                        Expanded(
                          child: TabBarView(
                            controller: _tabCtrl,
                            children: [
                              _OverviewTab(detail: detail, matches: _matches),
                              _SyllabusTab(
                                detail: detail,
                                matches: _matches,
                                expanded: _allExpanded,
                              ),
                              _OutcomesTab(detail: detail, matches: _matches),
                              _DeliveryPlanTab(
                                detail: detail,
                                matches: _matches,
                                selectedIdx: _selectedPlanIdx,
                                expanded: _allExpanded,
                                onSelectKind: (i) => setState(() => _selectedPlanIdx = i),
                              ),
                              _EvaluationTab(detail: detail, matches: _matches),
                              _FacultyTab(detail: detail, matches: _matches),
                            ],
                          ),
                        ),
                      ],
                    ),
    );
  }
}

class _OverviewTab extends StatelessWidget {
  const _OverviewTab({required this.detail, required this.matches});
  final HandoutDetail detail;
  final bool Function(String) matches;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final rows = detail.overviewRows
        .where((r) => matches('${r.label} ${r.value}'))
        .toList();
    return ListView.builder(
      padding: const EdgeInsets.all(14),
      itemCount: rows.length,
      itemBuilder: (_, i) {
        final r = rows[i];
        return Padding(
          padding: const EdgeInsets.only(bottom: 8),
          child: AttendlyCard(
            padding: const EdgeInsets.all(12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(r.label, style: TextStyle(fontSize: 12, color: c.textSecondary)),
                const SizedBox(height: 3),
                Text(r.value, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14)),
              ],
            ),
          ),
        );
      },
    );
  }
}

class _SyllabusTab extends StatelessWidget {
  const _SyllabusTab({
    required this.detail,
    required this.matches,
    required this.expanded,
  });

  final HandoutDetail detail;
  final bool Function(String) matches;
  final bool expanded;

  @override
  Widget build(BuildContext context) {
    final blocks = detail.syllabusBlocks
        .where((b) => matches(
            '${b.title} ${b.text} ${b.items.join(' ')} ${b.units.map((u) => '${u.title} ${u.text} ${u.items.join(' ')}').join(' ')}'))
        .toList();
    final refs = detail.referenceRows.where((r) => matches('${r.label} ${r.value}')).toList();

    return ListView(
      padding: const EdgeInsets.all(14),
      children: [
        for (final b in blocks)
          Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: AttendlyCard(
              padding: EdgeInsets.zero,
              child: ExpansionTile(
                key: ValueKey('syl_${b.title}_$expanded'),
                initiallyExpanded: expanded,
                title: Text(b.title, style: const TextStyle(fontWeight: FontWeight.w700)),
                childrenPadding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
                children: [
                  if (b.text.isNotEmpty) Text(b.text),
                  for (final it in b.items)
                    Align(
                      alignment: Alignment.centerLeft,
                      child: Padding(
                        padding: const EdgeInsets.symmetric(vertical: 2),
                        child: Text('• $it'),
                      ),
                    ),
                  for (final u in b.units) ...[
                    if (u.title.isNotEmpty)
                      Padding(
                        padding: const EdgeInsets.only(top: 8, bottom: 4),
                        child: Align(
                          alignment: Alignment.centerLeft,
                          child: Text(u.title, style: const TextStyle(fontWeight: FontWeight.w700)),
                        ),
                      ),
                    if (u.text.isNotEmpty)
                      Align(alignment: Alignment.centerLeft, child: Text(u.text)),
                    for (final item in u.items)
                      Align(
                        alignment: Alignment.centerLeft,
                        child: Padding(
                          padding: const EdgeInsets.symmetric(vertical: 1.5),
                          child: Text('• $item'),
                        ),
                      ),
                  ],
                ],
              ),
            ),
          ),
        for (final r in refs)
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: AttendlyCard(
              padding: const EdgeInsets.all(12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(r.label, style: const TextStyle(fontWeight: FontWeight.w700)),
                  const SizedBox(height: 4),
                  Text(r.value, style: const TextStyle(fontSize: 13)),
                ],
              ),
            ),
          ),
      ],
    );
  }
}

class _OutcomesTab extends StatelessWidget {
  const _OutcomesTab({required this.detail, required this.matches});
  final HandoutDetail detail;
  final bool Function(String) matches;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final cos = detail.outcomes
        .where((o) => matches('${o.co} ${o.outcome} ${o.po} ${o.btl}'))
        .toList();
    return ListView(
      padding: const EdgeInsets.all(14),
      children: [
        for (final o in cos)
          Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: AttendlyCard(
              padding: const EdgeInsets.all(12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Text(o.co, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 14.5)),
                      const Spacer(),
                      if (o.btl.isNotEmpty)
                        StatusPill(
                          label: 'BTL ${o.btl}',
                          backgroundColor: c.accentSoft,
                          foregroundColor: c.accentDark,
                        ),
                    ],
                  ),
                  const SizedBox(height: 6),
                  Text(o.outcome, style: const TextStyle(fontSize: 13.5)),
                  if (o.po.isNotEmpty) ...[
                    const SizedBox(height: 6),
                    Text('PO/PSO: ${o.po}', style: TextStyle(fontSize: 12, color: c.textSecondary)),
                  ],
                ],
              ),
            ),
          ),
      ],
    );
  }
}

class _DeliveryPlanTab extends StatelessWidget {
  const _DeliveryPlanTab({
    required this.detail,
    required this.matches,
    required this.selectedIdx,
    required this.expanded,
    required this.onSelectKind,
  });

  final HandoutDetail detail;
  final bool Function(String) matches;
  final int selectedIdx;
  final bool expanded;
  final ValueChanged<int> onSelectKind;

  @override
  Widget build(BuildContext context) {
    final plans = detail.deliveryPlans;
    if (plans.isEmpty) {
      return const EmptyStateView(
        icon: Icons.view_timeline_outlined,
        title: 'No Delivery Plan',
        subtitle: 'No LTPS delivery plan entries were returned by ERP.',
      );
    }
    final safeIdx = selectedIdx.clamp(0, plans.length - 1);
    final active = plans[safeIdx];
    final rows = active.rows.where((r) => matches(r.join(' '))).toList();

    return ListView(
      padding: const EdgeInsets.all(14),
      children: [
        if (plans.length > 1)
          Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: Wrap(
              spacing: 8,
              children: [
                for (var i = 0; i < plans.length; i++)
                  ChoiceChip(
                    label: Text(plans[i].kind),
                    selected: i == safeIdx,
                    onSelected: (_) => onSelectKind(i),
                  ),
              ],
            ),
          ),
        if (!active.available)
          EmptyStateView(
            icon: Icons.info_outline_rounded,
            title: '${active.kind} Plan',
            subtitle: active.emptyMessage.isNotEmpty
                ? active.emptyMessage
                : 'No delivery plan exists for this component.',
          )
        else
          for (final r in rows)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: AttendlyCard(
                padding: const EdgeInsets.all(12),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      r.length > 3 ? '${r[0]} • ${r[3]}' : r.join(' · '),
                      style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13.5),
                    ),
                    if (r.length > 5) ...[
                      const SizedBox(height: 4),
                      Text(
                        [r[1], r[2], r[5]].where((s) => s.isNotEmpty).join(' • '),
                        style: TextStyle(fontSize: 12, color: context.colors.textSecondary),
                      ),
                    ],
                  ],
                ),
              ),
            ),
      ],
    );
  }
}

class _EvaluationTab extends StatelessWidget {
  const _EvaluationTab({required this.detail, required this.matches});
  final HandoutDetail detail;
  final bool Function(String) matches;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final items = detail.evaluation
        .where((e) => matches('${e.type} ${e.component} ${e.coMapping}'))
        .toList();
    return ListView(
      padding: const EdgeInsets.all(14),
      children: [
        for (final e in items)
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: AttendlyCard(
              padding: const EdgeInsets.all(12),
              child: Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(e.component, style: const TextStyle(fontWeight: FontWeight.w700)),
                        const SizedBox(height: 3),
                        Text(
                          [
                            e.type,
                            if (e.duration.isNotEmpty) '${e.duration} min',
                            if (e.date.isNotEmpty) e.date,
                          ].join(' • '),
                          style: TextStyle(fontSize: 12, color: c.textSecondary),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(width: 8),
                  Text(
                    [
                      if (e.weightage.isNotEmpty) '${e.weightage}%',
                      if (e.maxMarks.isNotEmpty) '${e.maxMarks}m',
                    ].join(' · '),
                    style: TextStyle(fontWeight: FontWeight.w800, color: c.accentDark),
                  ),
                ],
              ),
            ),
          ),
        for (final p in detail.policies)
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: AttendlyCard(
              padding: const EdgeInsets.all(12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(p.title, style: const TextStyle(fontWeight: FontWeight.w700)),
                  const SizedBox(height: 4),
                  Text(p.text, style: const TextStyle(fontSize: 12.5)),
                ],
              ),
            ),
          ),
      ],
    );
  }
}

class _FacultyTab extends StatelessWidget {
  const _FacultyTab({required this.detail, required this.matches});
  final HandoutDetail detail;
  final bool Function(String) matches;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final list = detail.faculty
        .where((f) => matches('${f.name} ${f.component} ${f.sections} ${f.roomNo}'))
        .toList();
    if (list.isEmpty) {
      return const EmptyStateView(
        icon: Icons.people_outline_rounded,
        title: 'No Faculty Details',
        subtitle: 'No course faculty consultation records were returned.',
      );
    }
    return ListView.builder(
      padding: const EdgeInsets.all(14),
      itemCount: list.length,
      itemBuilder: (_, i) {
        final f = list[i];
        return Padding(
          padding: const EdgeInsets.only(bottom: 8),
          child: AttendlyCard(
            padding: const EdgeInsets.all(12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(f.name, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14)),
                const SizedBox(height: 4),
                Text(
                  [
                    if (f.component.isNotEmpty) 'Component ${f.component}',
                    if (f.sections.isNotEmpty) 'Sec ${f.sections}',
                    if (f.consultationDays.isNotEmpty) f.consultationDays,
                    if (f.consultationTimings.isNotEmpty) f.consultationTimings,
                    if (f.roomNo.isNotEmpty) 'Room ${f.roomNo}',
                  ].join(' • '),
                  style: TextStyle(fontSize: 12, color: c.textSecondary),
                ),
              ],
            ),
          ),
        );
      },
    );
  }
}
