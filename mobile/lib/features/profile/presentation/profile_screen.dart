import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/theme/app_theme.dart';
import '../../../core/widgets/attendly_avatar.dart';
import '../../../core/widgets/attendly_card.dart';
import '../../../core/widgets/skeleton_loader.dart';
import '../../../core/widgets/state_views.dart';
import '../../academic_session/presentation/academic_session_sheet.dart';
import '../domain/profile_models.dart';
import 'profile_controller.dart';

class ProfileScreen extends ConsumerStatefulWidget {
  const ProfileScreen({
    super.key,
    this.initialSubTab = 0,
    this.onSubTabChanged,
  });

  final int initialSubTab;
  final void Function(int subTabIndex)? onSubTabChanged;

  @override
  ConsumerState<ProfileScreen> createState() => _ProfileScreenState();
}

class _ProfileScreenState extends ConsumerState<ProfileScreen>
    with SingleTickerProviderStateMixin, AutomaticKeepAliveClientMixin {
  late final TabController _tabCtrl;

  @override
  bool get wantKeepAlive => true;

  @override
  void initState() {
    super.initState();
    _tabCtrl = TabController(
      length: 3,
      vsync: this,
      initialIndex: widget.initialSubTab.clamp(0, 2),
    );
    _tabCtrl.addListener(_onTabChange);
    Future.microtask(
      () => ref.read(profileControllerProvider.notifier).loadOverview(),
    );
  }

  @override
  void didUpdateWidget(covariant ProfileScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.initialSubTab != widget.initialSubTab &&
        _tabCtrl.index != widget.initialSubTab.clamp(0, 2)) {
      _tabCtrl.animateTo(widget.initialSubTab.clamp(0, 2));
    }
  }

  void _onTabChange() {
    if (_tabCtrl.indexIsChanging) return;
    widget.onSubTabChanged?.call(_tabCtrl.index);
    final ctrl = ref.read(profileControllerProvider.notifier);
    if (_tabCtrl.index == 0) ctrl.loadOverview();
    if (_tabCtrl.index == 1) ctrl.loadDiscipline();
    if (_tabCtrl.index == 2) ctrl.loadCourses();
  }

  @override
  void dispose() {
    _tabCtrl.removeListener(_onTabChange);
    _tabCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    super.build(context);
    final c = context.colors;

    return Column(
      children: [
        Container(
          color: c.cardBg,
          child: TabBar(
            controller: _tabCtrl,
            onTap: (idx) {
              widget.onSubTabChanged?.call(idx);
              final ctrl = ref.read(profileControllerProvider.notifier);
              if (idx == 0) ctrl.loadOverview();
              if (idx == 1) ctrl.loadDiscipline();
              if (idx == 2) ctrl.loadCourses();
            },
            labelColor: c.accent,
            unselectedLabelColor: c.textSecondary,
            indicatorColor: c.accent,
            tabs: const [
              Tab(text: 'Overview'),
              Tab(text: 'Discipline Issues'),
              Tab(text: 'Courses'),
            ],
          ),
        ),
        Expanded(
          child: TabBarView(
            controller: _tabCtrl,
            children: const [
              _ProfileOverviewTab(),
              _ProfileDisciplineTab(),
              _ProfileCoursesTab(),
            ],
          ),
        ),
      ],
    );
  }
}

class _ProfileOverviewTab extends ConsumerWidget {
  const _ProfileOverviewTab();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final state = ref.watch(profileControllerProvider);
    final ctrl = ref.read(profileControllerProvider.notifier);

    if (state.loadingProfile && state.profile == null) {
      return const SkeletonLoader(itemCount: 3, height: 110);
    }

    if (state.profileError != null && state.profile == null) {
      return ErrorStateView.fromError(
        state.profileError!,
        onRetry: () => ctrl.loadOverview(forceRefresh: true),
      );
    }

    final p = state.profile;
    if (p == null) {
      return const EmptyStateView(
        icon: Icons.person_outline_rounded,
        title: 'Profile Unavailable',
        subtitle: 'Pull down to retry loading your ERP profile.',
      );
    }

    final officialName = (p.fullName ?? '').trim().isNotEmpty
        ? p.fullName!.trim()
        : 'Student Profile';

    return RefreshIndicator(
      onRefresh: () => ctrl.loadOverview(forceRefresh: true),
      child: ListView(
        padding: const EdgeInsets.fromLTRB(14, 12, 14, 96),
        children: [
          if (state.syncedAtMs != null)
            Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: SyncStatusBanner(
                syncedAtMs: state.syncedAtMs!,
                isOfflineStale: state.isOfflineStale,
                onRefresh: () => ctrl.loadOverview(forceRefresh: true),
              ),
            ),
          AttendlyCard(
            padding: const EdgeInsets.all(18),
            child: Column(
              children: [
                AttendlyAvatar(
                  photoUrl: p.photoUrl,
                  displayName: officialName,
                  size: 92,
                  borderWidth: 2.5,
                ),
                const SizedBox(height: 12),
                Text(
                  officialName,
                  textAlign: TextAlign.center,
                  style: Theme.of(context).textTheme.titleLarge,
                ),
                const SizedBox(height: 3),
                Text(
                  'University ID: ${p.universityId}',
                  style: Theme.of(context).textTheme.bodySmall,
                ),
              ],
            ),
          ),
          const SizedBox(height: 12),
          AttendlyCard(
            padding: const EdgeInsets.all(14),
            child: Column(
              children: [
                _InfoFieldRow('Full Name', p.fullName ?? 'Not provided'),
                const Divider(height: 18),
                _InfoFieldRow('University ID', p.universityId),
                const Divider(height: 18),
                _InfoFieldRow('Email Address', p.email ?? 'Not provided'),
                const Divider(height: 18),
                _InfoFieldRow('Date of Birth', p.dateOfBirth ?? 'Not provided'),
                const Divider(height: 18),
                _InfoFieldRow('Admission Date', p.admissionDate ?? 'Not provided'),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _InfoFieldRow extends StatelessWidget {
  const _InfoFieldRow(this.label, this.value);
  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        SizedBox(
          width: 124,
          child: Text(
            label,
            style: TextStyle(
              fontSize: 12.5,
              fontWeight: FontWeight.w600,
              color: c.textSecondary,
            ),
          ),
        ),
        Expanded(
          child: Text(
            value,
            style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700),
          ),
        ),
      ],
    );
  }
}

class _ProfileDisciplineTab extends ConsumerWidget {
  const _ProfileDisciplineTab();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final c = context.colors;
    final state = ref.watch(profileControllerProvider);
    final ctrl = ref.read(profileControllerProvider.notifier);

    if (state.loadingDiscipline && state.discipline == null) {
      return const SkeletonLoader(itemCount: 2, height: 112);
    }

    if (state.disciplineError != null && state.discipline == null) {
      return ErrorStateView.fromError(
        state.disciplineError!,
        onRetry: () => ctrl.loadDiscipline(forceRefresh: true),
      );
    }

    final report = state.discipline;
    if (report == null) {
      return ErrorStateView(
        message: 'Unable to load disciplinary records.',
        onRetry: () => ctrl.loadDiscipline(forceRefresh: true),
      );
    }

    if (report.confirmedNoRecords && report.records.isEmpty) {
      return RefreshIndicator(
        onRefresh: () => ctrl.loadDiscipline(forceRefresh: true),
        child: ListView(
          padding: const EdgeInsets.all(20),
          children: [
            EmptyStateView(
              icon: Icons.verified_user_rounded,
              iconColor: c.success,
              iconBg: c.successSoft,
              title: 'No Discipline Issues Found',
              subtitle: 'Your ERP currently shows no disciplinary records.',
            ),
          ],
        ),
      );
    }

    return RefreshIndicator(
      onRefresh: () => ctrl.loadDiscipline(forceRefresh: true),
      child: ListView.builder(
        padding: const EdgeInsets.fromLTRB(14, 12, 14, 96),
        itemCount: report.records.length,
        itemBuilder: (context, idx) {
          final r = report.records[idx];
          return Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: AttendlyCard(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          r.incidentDescription,
                          style: const TextStyle(
                            fontWeight: FontWeight.w700,
                            fontSize: 14,
                          ),
                        ),
                      ),
                      StatusPill(
                        label: r.academicYear,
                        backgroundColor: c.warningSoft,
                        foregroundColor: c.warning,
                      ),
                    ],
                  ),
                  const SizedBox(height: 6),
                  Text('Punishment: ${r.punishmentDescription}'),
                  const SizedBox(height: 4),
                  Text(
                    'Suspension: ${r.suspensionStartDate ?? '—'} to ${r.suspensionEndDate ?? '—'}',
                    style: Theme.of(context).textTheme.bodySmall,
                  ),
                ],
              ),
            ),
          );
        },
      ),
    );
  }
}

class _ProfileCoursesTab extends ConsumerWidget {
  const _ProfileCoursesTab();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final c = context.colors;
    final state = ref.watch(profileControllerProvider);
    final ctrl = ref.read(profileControllerProvider.notifier);

    if (state.loadingCourses && state.courses == null) {
      return const SkeletonLoader(itemCount: 4, height: 112);
    }

    if (state.coursesError != null && state.courses == null) {
      return ErrorStateView.fromError(
        state.coursesError!,
        onRetry: () => ctrl.loadCourses(forceRefresh: true),
      );
    }

    final report = state.courses;
    if (report == null) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        ref.read(profileControllerProvider.notifier).loadCourses();
      });
      return const SkeletonLoader(itemCount: 4, height: 112);
    }

    final groups = state.filteredGroups;
    final visibleLtpsCount = state.filteredLtpsComponentCount;

    return RefreshIndicator(
      onRefresh: () => ctrl.loadCourses(forceRefresh: true),
      child: ListView.builder(
        padding: const EdgeInsets.fromLTRB(14, 10, 14, 96),
        itemCount: groups.isEmpty ? 3 : groups.length + 2,
        itemBuilder: (context, index) {
          if (index == 0) {
            return Column(
              children: [
                GridView.count(
                  crossAxisCount: 2,
                  shrinkWrap: true,
                  physics: const NeverScrollableScrollPhysics(),
                  mainAxisSpacing: 8,
                  crossAxisSpacing: 8,
                  childAspectRatio:
                      MediaQuery.textScalerOf(context).scale(1) > 1.2 ? 1.65 : 2.2,
                  children: [
                    _CourseStatCard('Unique Courses', '${report.totalUniqueCourses}', c.accentSoft, c.accentDark),
                    _CourseStatCard('LTPS Records', '${report.totalLtpsRecords}', c.mint, c.mintInk),
                    _CourseStatCard('Current Sem', '${report.currentSemesterCourses}', c.sky, c.skyInk),
                    _CourseStatCard('Years Available', '${report.academicYearsAvailable}', c.lavender, c.lavenderInk),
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
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const AcademicSessionPill(compact: true),
                  const SizedBox(height: 8),
                  TextField(
                    decoration: const InputDecoration(
                      hintText: 'Search by code, subject, section, or faculty...',
                      prefixIcon: Icon(Icons.search_rounded),
                      isDense: true,
                    ),
                    onChanged: (v) => ctrl.updateCourseFilters(search: v),
                  ),
                  const SizedBox(height: 8),
                  Row(
                    children: [
                      Expanded(
                        child: DropdownButtonFormField<String>(
                          key: ValueKey('yr_${state.courseYear}'),
                          initialValue: state.courseYear == 'all' ||
                                  report.availableYears.contains(state.courseYear)
                              ? state.courseYear
                              : 'all',
                          isExpanded: true,
                          decoration: const InputDecoration(
                            labelText: 'Academic Year',
                            isDense: true,
                          ),
                          items: [
                            const DropdownMenuItem(
                              value: 'all',
                              child: Text('All Years', overflow: TextOverflow.ellipsis),
                            ),
                            ...report.availableYears.map(
                              (y) => DropdownMenuItem(
                                value: y,
                                child: Text(y, overflow: TextOverflow.ellipsis),
                              ),
                            ),
                          ],
                          onChanged: (v) {
                            if (v != null) ctrl.updateCourseFilters(year: v);
                          },
                        ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: DropdownButtonFormField<String>(
                          key: ValueKey('sem_${state.courseSemester}'),
                          initialValue: state.courseSemester == 'all' ||
                                  report.availableSemesters.contains(state.courseSemester)
                              ? state.courseSemester
                              : 'all',
                          isExpanded: true,
                          decoration: const InputDecoration(
                            labelText: 'Semester',
                            isDense: true,
                          ),
                          items: [
                            const DropdownMenuItem(
                              value: 'all',
                              child: Text('All Semesters', overflow: TextOverflow.ellipsis),
                            ),
                            ...report.availableSemesters.map(
                              (s) => DropdownMenuItem(
                                value: s,
                                child: Text(s, overflow: TextOverflow.ellipsis),
                              ),
                            ),
                          ],
                          onChanged: (v) {
                            if (v != null) ctrl.updateCourseFilters(semester: v);
                          },
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 8),
                  SingleChildScrollView(
                    scrollDirection: Axis.horizontal,
                    child: Row(
                      children: [
                        ChoiceChip(
                          label: const Text('Current Semester'),
                          selected: !state.allCoursesMode &&
                              state.courseYear == report.currentAcademicYear &&
                              state.courseSemester == report.currentSemester,
                          onSelected: (_) => ctrl.showCurrentSemester(),
                        ),
                        const SizedBox(width: 6),
                        ChoiceChip(
                          label: const Text('All Courses History'),
                          selected: state.allCoursesMode,
                          onSelected: (_) => ctrl.showAllCoursesHistory(),
                        ),
                        const SizedBox(width: 8),
                        for (final ltps in const ['ALL', 'L', 'T', 'P', 'S']) ...[
                          ChoiceChip(
                            label: Text(ltps),
                            selected: state.courseLtps == ltps,
                            onSelected: (_) => ctrl.updateCourseFilters(ltps: ltps),
                          ),
                          const SizedBox(width: 6),
                        ],
                      ],
                    ),
                  ),
                  const SizedBox(height: 6),
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          'Showing ${groups.length} courses • $visibleLtpsCount LTPS records',
                          style: Theme.of(context).textTheme.bodySmall,
                        ),
                      ),
                      if (state.courseSearch.isNotEmpty ||
                          state.courseLtps != 'ALL' ||
                          !state.allCoursesMode)
                        TextButton(
                          onPressed: ctrl.resetCourseFilters,
                          child: const Text('Show All'),
                        ),
                    ],
                  ),
                ],
              ),
            );
          }

          if (groups.isEmpty) {
            return EmptyStateView(
              icon: Icons.book_outlined,
              title: 'No Courses Match Filters',
              subtitle: 'Switch to All Courses History or adjust year, semester, and LTPS filters.',
              action: OutlinedButton(
                onPressed: ctrl.resetCourseFilters,
                child: const Text('Show All History'),
              ),
            );
          }

          final group = groups[index - 2];
          return Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: _CourseGroupCard(group: group),
          );
        },
      ),
    );
  }
}

class _CourseStatCard extends StatelessWidget {
  const _CourseStatCard(this.label, this.value, this.bg, this.fg);
  final String label;
  final String value;
  final Color bg;
  final Color fg;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    return AttendlyCard(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
      child: Row(
        children: [
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
            decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(9)),
            child: Text(
              value,
              style: TextStyle(fontWeight: FontWeight.w800, fontSize: 15, color: fg),
            ),
          ),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              label,
              style: TextStyle(fontSize: 12, color: c.textSecondary, fontWeight: FontWeight.w600),
            ),
          ),
        ],
      ),
    );
  }
}

class _CourseGroupCard extends StatefulWidget {
  const _CourseGroupCard({required this.group});
  final ProfileCourseGroup group;

  @override
  State<_CourseGroupCard> createState() => _CourseGroupCardState();
}

class _CourseGroupCardState extends State<_CourseGroupCard> {
  bool _expanded = false;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final g = widget.group;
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
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          g.courseName,
                          style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14.5),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          '${g.courseCode} • ${g.academicYear} ${g.semester}',
                          style: Theme.of(context).textTheme.bodySmall,
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(width: 8),
                  Flexible(
                    child: Wrap(
                      spacing: 4,
                      runSpacing: 4,
                      alignment: WrapAlignment.end,
                      children: [
                        for (final comp in g.components)
                          StatusPill(
                            label: comp.ltps,
                            backgroundColor: c.accentSoft,
                            foregroundColor: c.accentDark,
                          ),
                      ],
                    ),
                  ),
                ],
              ),
              if (_expanded) ...[
                const Divider(height: 16),
                for (final comp in g.components)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 4),
                    child: Row(
                      children: [
                        StatusPill(
                          label: comp.ltps,
                          backgroundColor: c.sky,
                          foregroundColor: c.skyInk,
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            comp.facultyName.isNotEmpty ? comp.facultyName : 'Faculty TBA',
                            style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600),
                          ),
                        ),
                        const SizedBox(width: 8),
                        Flexible(
                          flex: 0,
                          child: Text(
                            'Sec ${comp.section}',
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: Theme.of(context).textTheme.bodySmall,
                          ),
                        ),
                      ],
                    ),
                  ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
