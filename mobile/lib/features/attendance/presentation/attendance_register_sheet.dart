import 'package:dio/dio.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/domain/ltps_calculator.dart';
import '../../../core/network/api_client.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/widgets/attendly_card.dart';
import '../../../core/widgets/skeleton_loader.dart';
import '../../../core/widgets/state_views.dart';
import '../../auth/presentation/auth_controller.dart';
import '../domain/attendance_models.dart';
import 'attendance_controller.dart';

enum _RegisterFilter { all, present, absent }

Future<void> showAttendanceRegisterSheet(
  BuildContext context, {
  required String academicYear,
  required String semester,
  required AttendanceCourse course,
  required LtpsPart part,
  String section = '',
  String? registerToken,
  required double targetPercent,
}) {
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    backgroundColor: Colors.transparent,
    builder: (_) => AttendanceRegisterSheet(
      academicYear: academicYear,
      semester: semester,
      courseCode: course.code,
      courseName: course.name,
      part: part,
      section: section,
      registerToken: registerToken,
      targetPercent: targetPercent,
    ),
  );
}

class AttendanceRegisterSheet extends ConsumerStatefulWidget {
  const AttendanceRegisterSheet({
    super.key,
    required this.academicYear,
    required this.semester,
    required this.courseCode,
    required this.courseName,
    required this.part,
    this.section = '',
    this.registerToken,
    required this.targetPercent,
  });

  final String academicYear;
  final String semester;
  final String courseCode;
  final String courseName;
  final LtpsPart part;
  final String section;
  final String? registerToken;
  final double targetPercent;

  @override
  ConsumerState<AttendanceRegisterSheet> createState() =>
      _AttendanceRegisterSheetState();
}

class _AttendanceRegisterSheetState
    extends ConsumerState<AttendanceRegisterSheet> {
  static const _months = <String>[
    'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
  ];

  _RegisterFilter _filter = _RegisterFilter.all;
  DateTimeRange? _dateRange;
  bool _loading = true;
  Object? _error;
  AttendanceRegisterDetail? _detail;
  CancelToken? _cancelToken;

  String _isoDate(DateTime dt) =>
      '${dt.year.toString().padLeft(4, '0')}-${dt.month.toString().padLeft(2, '0')}-${dt.day.toString().padLeft(2, '0')}';

  Future<void> _pickDateRange(List<AttendanceRegisterRecord> records) async {
    final now = DateTime.now();
    DateTime first = DateTime(now.year - 1, 1, 1);
    DateTime last = DateTime(now.year + 1, 12, 31);
    if (records.isNotEmpty) {
      final sorted = records.map((r) => r.date).toList()..sort();
      final parsedStart = DateTime.tryParse(sorted.first);
      final parsedEnd = DateTime.tryParse(sorted.last);
      if (parsedStart != null) first = parsedStart;
      if (parsedEnd != null && !parsedEnd.isBefore(first)) last = parsedEnd;
    }
    final picked = await showDateRangePicker(
      context: context,
      firstDate: first,
      lastDate: last,
      initialDateRange: _dateRange,
      helpText: 'Filter Attendance Dates',
    );
    if (picked != null && mounted) {
      setState(() => _dateRange = picked);
    }
  }

  @override
  void initState() {
    super.initState();
    Future.microtask(() {
      if (mounted) _load(forceRefresh: false);
    });
  }

  @override
  void dispose() {
    _cancelToken?.cancel();
    super.dispose();
  }

  Future<void> _load({required bool forceRefresh}) async {
    _cancelToken?.cancel();
    final token = CancelToken();
    _cancelToken = token;

    setState(() {
      _loading = true;
      _error = null;
    });

    try {
      final repo = ref.read(attendanceRepositoryProvider);
      final synced = await repo.fetchRegister(
        academicYear: widget.academicYear,
        semester: widget.semester,
        courseCode: widget.courseCode,
        component: widget.part.code,
        section: widget.section,
        registerToken: widget.registerToken,
        forceRefresh: forceRefresh,
        cancelToken: token,
      );
      if (!mounted || token.isCancelled || _cancelToken != token) return;
      setState(() {
        _loading = false;
        _detail = synced.value;
        _error = null;
      });
    } catch (e) {
      if (!mounted || token.isCancelled || _cancelToken != token) return;
      if (e is ApiException && e.kind == ApiErrorKind.cancelled) return;
      if (e is ApiException && e.triggersLogout) {
        Navigator.of(context).pop();
        await ref
            .read(authControllerProvider.notifier)
            .handleSessionExpired(e.message);
        return;
      }
      setState(() {
        _loading = false;
        _error = e;
      });
    }
  }

  String _formatDate(String iso) {
    final parts = iso.split('-');
    if (parts.length != 3) return iso;
    final yr = parts[0];
    final m = int.tryParse(parts[1]) ?? 0;
    final d = int.tryParse(parts[2]) ?? 0;
    if (m < 1 || m > 12 || d < 1) return iso;
    return '${d.toString().padLeft(2, '0')} ${_months[m - 1]} $yr';
  }

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final maxH = MediaQuery.sizeOf(context).height * 0.88;
    final data = _detail;
    final title = data?.courseName.isNotEmpty == true
        ? data!.courseName
        : widget.courseName;
    final section = data?.section.isNotEmpty == true ? data!.section : widget.section;

    final records = data?.records ?? const <AttendanceRegisterRecord>[];
    final fromIso = _dateRange == null ? null : _isoDate(_dateRange!.start);
    final toIso = _dateRange == null ? null : _isoDate(_dateRange!.end);
    final dateFiltered = (fromIso == null || toIso == null)
        ? records
        : records
            .where((r) => r.date.compareTo(fromIso) >= 0 && r.date.compareTo(toIso) <= 0)
            .toList();

    final presentCount =
        dateFiltered.where((r) => r.status == AttendanceRegisterStatus.present).length;
    final absentCount =
        dateFiltered.where((r) => r.status == AttendanceRegisterStatus.absent).length;

    final filtered = switch (_filter) {
      _RegisterFilter.present => dateFiltered
          .where((r) => r.status == AttendanceRegisterStatus.present)
          .toList(),
      _RegisterFilter.absent => dateFiltered
          .where((r) => r.status == AttendanceRegisterStatus.absent)
          .toList(),
      _RegisterFilter.all => dateFiltered,
    };

    final pct = data?.percentage ?? 0.0;
    final isSafe = pct >= widget.targetPercent - 1e-9;

    return Container(
      constraints: BoxConstraints(maxHeight: maxH),
      decoration: BoxDecoration(
        color: c.cardBg,
        borderRadius: const BorderRadius.vertical(top: Radius.circular(24)),
        border: Border.all(color: c.borderSubtle),
      ),
      child: Column(
        children: [
          const SizedBox(height: 10),
          Container(
            width: 40,
            height: 4,
            decoration: BoxDecoration(
              color: c.border,
              borderRadius: BorderRadius.circular(999),
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 8, 10),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Wrap(
                        spacing: 6,
                        runSpacing: 4,
                        children: [
                          StatusPill(
                            label: widget.courseCode,
                            backgroundColor: c.accentSoft,
                            foregroundColor: c.accent,
                          ),
                          StatusPill(
                            label: '${widget.part.fullName} (${widget.part.code})',
                            backgroundColor: c.cardSubtle,
                            foregroundColor: c.textSecondary,
                          ),
                          if (section.isNotEmpty)
                            StatusPill(
                              label: section,
                              backgroundColor: c.cardSubtle,
                              foregroundColor: c.textSecondary,
                            ),
                        ],
                      ),
                      const SizedBox(height: 6),
                      Text(
                        title,
                        style: Theme.of(context)
                            .textTheme
                            .titleMedium
                            ?.copyWith(fontWeight: FontWeight.w800),
                      ),
                    ],
                  ),
                ),
                IconButton(
                  tooltip: 'Refresh',
                  onPressed: _loading ? null : () => _load(forceRefresh: true),
                  icon: _loading && data != null
                      ? const SizedBox(
                          width: 18,
                          height: 18,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        )
                      : const Icon(Icons.refresh_rounded),
                ),
                IconButton(
                  tooltip: 'Close',
                  onPressed: () => Navigator.of(context).pop(),
                  icon: const Icon(Icons.close_rounded),
                ),
              ],
            ),
          ),
          Divider(height: 1, color: c.borderSubtle),
          Expanded(
            child: _loading && data == null
                ? const Padding(
                    padding: EdgeInsets.all(14),
                    child: SkeletonLoader(itemCount: 4, height: 84),
                  )
                : _error != null && data == null
                    ? ErrorStateView.fromError(
                        _error!,
                        onRetry: () => _load(forceRefresh: true),
                      )
                    : RefreshIndicator(
                        onRefresh: () => _load(forceRefresh: true),
                        child: ListView(
                          padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
                          children: [
                            if (_error != null)
                              Padding(
                                padding: const EdgeInsets.only(bottom: 10),
                                child: AttendlyCard(
                                  color: c.dangerSoft,
                                  padding: const EdgeInsets.all(10),
                                  child: Text(
                                    _error.toString(),
                                    style: TextStyle(
                                      color: c.danger,
                                      fontSize: 12.5,
                                      fontWeight: FontWeight.w600,
                                    ),
                                  ),
                                ),
                              ),
                            AttendlyCard(
                              color: c.cardSubtle,
                              padding: const EdgeInsets.all(12),
                              child: Column(
                                children: [
                                  Row(
                                    children: [
                                      _StatCol(
                                        label: 'Conducted',
                                        value: '${data?.conducted ?? 0}',
                                        color: c.textPrimary,
                                      ),
                                      _StatCol(
                                        label: 'Present',
                                        value: '${data?.present ?? 0}',
                                        color: c.success,
                                      ),
                                      _StatCol(
                                        label: 'Absent',
                                        value: '${data?.absent ?? 0}',
                                        color: c.danger,
                                      ),
                                      _StatCol(
                                        label: 'Percentage',
                                        value: '${pct.toStringAsFixed(0)}%',
                                        color: isSafe ? c.success : c.danger,
                                      ),
                                    ],
                                  ),
                                  const SizedBox(height: 10),
                                  ClipRRect(
                                    borderRadius: BorderRadius.circular(999),
                                    child: LinearProgressIndicator(
                                      minHeight: 7,
                                      value: (pct / 100.0).clamp(0.0, 1.0),
                                      backgroundColor: c.borderSubtle,
                                      color: isSafe ? c.success : c.danger,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            const SizedBox(height: 12),
                            Wrap(
                              spacing: 8,
                              runSpacing: 6,
                              children: [
                                _FilterChipButton(
                                  label: 'All (${dateFiltered.length})',
                                  selected: _filter == _RegisterFilter.all,
                                  onTap: () => setState(() => _filter = _RegisterFilter.all),
                                ),
                                _FilterChipButton(
                                  label: 'Present ($presentCount)',
                                  selected: _filter == _RegisterFilter.present,
                                  onTap: () =>
                                      setState(() => _filter = _RegisterFilter.present),
                                ),
                                _FilterChipButton(
                                  label: 'Absent ($absentCount)',
                                  selected: _filter == _RegisterFilter.absent,
                                  onTap: () => setState(() => _filter = _RegisterFilter.absent),
                                ),
                                if (records.isNotEmpty)
                                  _FilterChipButton(
                                    label: _dateRange == null
                                        ? 'Date range'
                                        : '${_isoDate(_dateRange!.start)} → ${_isoDate(_dateRange!.end)}',
                                    selected: _dateRange != null,
                                    onTap: () => _pickDateRange(records),
                                  ),
                                if (_dateRange != null)
                                  _FilterChipButton(
                                    label: 'Clear dates',
                                    selected: false,
                                    onTap: () => setState(() => _dateRange = null),
                                  ),
                              ],
                            ),
                            const SizedBox(height: 12),
                            if (filtered.isEmpty)
                              EmptyStateView(
                                icon: Icons.event_note_outlined,
                                title: 'No Register Entries',
                                subtitle: records.isEmpty
                                    ? 'No date-wise sessions are available for this component yet.'
                                    : 'No entries match this filter.',
                              )
                            else
                              for (final rec in filtered)
                                Padding(
                                  padding: const EdgeInsets.only(bottom: 8),
                                  child: AttendlyCard(
                                    padding: const EdgeInsets.symmetric(
                                      horizontal: 12,
                                      vertical: 10,
                                    ),
                                    child: Row(
                                      children: [
                                        Expanded(
                                          child: Column(
                                            crossAxisAlignment:
                                                CrossAxisAlignment.start,
                                            children: [
                                              Text(
                                                '${_formatDate(rec.date)} (${rec.date})',
                                                style: TextStyle(
                                                  fontWeight: FontWeight.w700,
                                                  fontSize: 13.5,
                                                  color: c.textPrimary,
                                                ),
                                              ),
                                              const SizedBox(height: 2),
                                              Text(
                                                'Hour ${rec.hour}',
                                                style: TextStyle(
                                                  fontSize: 12,
                                                  fontWeight: FontWeight.w600,
                                                  color: c.textSecondary,
                                                ),
                                              ),
                                            ],
                                          ),
                                        ),
                                        StatusPill(
                                          label: switch (rec.status) {
                                            AttendanceRegisterStatus.present =>
                                              'Present · ${rec.rawStatus}',
                                            AttendanceRegisterStatus.absent =>
                                              'Absent · ${rec.rawStatus}',
                                            AttendanceRegisterStatus.unknown =>
                                              rec.rawStatus.isEmpty
                                                  ? 'Other'
                                                  : rec.rawStatus,
                                          },
                                          backgroundColor: switch (rec.status) {
                                            AttendanceRegisterStatus.present =>
                                              c.successSoft,
                                            AttendanceRegisterStatus.absent =>
                                              c.dangerSoft,
                                            AttendanceRegisterStatus.unknown =>
                                              c.cardSubtle,
                                          },
                                          foregroundColor: switch (rec.status) {
                                            AttendanceRegisterStatus.present =>
                                              c.success,
                                            AttendanceRegisterStatus.absent =>
                                              c.danger,
                                            AttendanceRegisterStatus.unknown =>
                                              c.textSecondary,
                                          },
                                        ),
                                      ],
                                    ),
                                  ),
                                ),
                          ],
                        ),
                      ),
          ),
        ],
      ),
    );
  }
}

class _StatCol extends StatelessWidget {
  const _StatCol({
    required this.label,
    required this.value,
    required this.color,
  });

  final String label;
  final String value;
  final Color color;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    return Expanded(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            label,
            style: TextStyle(
              fontSize: 11,
              fontWeight: FontWeight.w600,
              color: c.textSecondary,
            ),
          ),
          const SizedBox(height: 2),
          Text(
            value,
            style: TextStyle(
              fontSize: 16.5,
              fontWeight: FontWeight.w800,
              color: color,
            ),
          ),
        ],
      ),
    );
  }
}

class _FilterChipButton extends StatelessWidget {
  const _FilterChipButton({
    required this.label,
    required this.selected,
    required this.onTap,
  });

  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    return InkWell(
      borderRadius: BorderRadius.circular(999),
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
        decoration: BoxDecoration(
          color: selected ? c.accent : c.cardSubtle,
          borderRadius: BorderRadius.circular(999),
          border: Border.all(color: selected ? c.accent : c.border),
        ),
        child: Text(
          label,
          style: TextStyle(
            fontSize: 12.5,
            fontWeight: FontWeight.w700,
            color: selected ? Colors.white : c.textSecondary,
          ),
        ),
      ),
    );
  }
}
