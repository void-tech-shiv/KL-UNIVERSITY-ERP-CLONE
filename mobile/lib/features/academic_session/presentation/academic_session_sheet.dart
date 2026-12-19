import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/domain/academic_session_engine.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/widgets/attendly_card.dart';
import '../../attendance/presentation/attendance_controller.dart';
import '../../internal_marks/presentation/internal_marks_controller.dart';
import '../../profile/presentation/profile_controller.dart';
import '../../timetable/presentation/timetable_controller.dart';
import 'academic_session_controller.dart';

class AcademicSessionPill extends ConsumerWidget {
  const AcademicSessionPill({
    super.key,
    this.compact = false,
    this.onDark = false,
  });

  final bool compact;
  final bool onDark;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final c = context.colors;
    final session = ref.watch(academicSessionProvider);
    if (session == null) return const SizedBox.shrink();

    final badgeBg = onDark
        ? Colors.white.withValues(alpha: 0.18)
        : (session.phaseStatus == TermPhaseStatus.upcoming ||
                session.phaseStatus == TermPhaseStatus.registration ||
                !session.isCalendarConfirmed
            ? c.warningSoft
            : c.accentSoft);
    final badgeFg = onDark
        ? Colors.white
        : (session.phaseStatus == TermPhaseStatus.upcoming ||
                session.phaseStatus == TermPhaseStatus.registration ||
                !session.isCalendarConfirmed
            ? c.warning
            : c.accentDark);

    return Material(
      color: onDark ? Colors.white.withValues(alpha: 0.1) : c.cardBg,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(14),
        side: BorderSide(
          color: onDark ? Colors.white.withValues(alpha: 0.2) : c.border,
        ),
      ),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: () => showAcademicSessionSheet(context, ref),
        child: Padding(
          padding: EdgeInsets.symmetric(
            horizontal: compact ? 10 : 12,
            vertical: compact ? 7 : 9,
          ),
          child: Row(
            children: [
              Icon(
                Icons.date_range_rounded,
                size: compact ? 16 : 18,
                color: onDark ? Colors.white : c.accent,
              ),
              const SizedBox(width: 8),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    if (!compact)
                      Text(
                        'Academic Session • ${session.programme.programmeLabel}',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          fontSize: 10.5,
                          fontWeight: FontWeight.w600,
                          color: onDark
                              ? Colors.white.withValues(alpha: 0.72)
                              : c.textSecondary,
                        ),
                      ),
                    Text(
                      session.summaryLine,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        fontSize: compact ? 12 : 13,
                        fontWeight: FontWeight.w700,
                        color: onDark ? Colors.white : c.textPrimary,
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 6),
              StatusPill(
                label: session.badgeText,
                backgroundColor: badgeBg,
                foregroundColor: badgeFg,
              ),
              const SizedBox(width: 2),
              Icon(
                Icons.expand_more_rounded,
                size: 18,
                color: onDark ? Colors.white70 : c.textSecondary,
              ),
            ],
          ),
        ),
      ),
    );
  }
}

Future<void> showAcademicSessionSheet(BuildContext context, WidgetRef ref) {
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    showDragHandle: true,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
    ),
    builder: (_) => const _AcademicSessionBottomSheet(),
  );
}

class _AcademicSessionBottomSheet extends ConsumerStatefulWidget {
  const _AcademicSessionBottomSheet();

  @override
  ConsumerState<_AcademicSessionBottomSheet> createState() =>
      _AcademicSessionBottomSheetState();
}

class _AcademicSessionBottomSheetState
    extends ConsumerState<_AcademicSessionBottomSheet> {
  String _selectedYear = '__AUTO__';
  String _selectedTerm = '__AUTO__';
  String _selectedProgramme = '';
  bool _seeded = false;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final ctrl = ref.read(academicSessionProvider.notifier);
    final resolved = ref.watch(academicSessionProvider);
    final calendar = ctrl.calendar;
    if (resolved == null || calendar == null) {
      return const SizedBox(height: 160);
    }

    if (!_seeded) {
      _seeded = true;
      _selectedProgramme = resolved.programme.programmeId;
      if (!resolved.isAuto) {
        _selectedYear = resolved.academicYear;
        _selectedTerm = resolved.termLabel;
      }
    }

    final activeProg =
        calendar.findProgramme(_selectedProgramme) ?? calendar.programmes.first;
    final yearOptions = <String>{
      calendar.academicYear,
      resolved.academicYear,
      ...ctrl.knownErpYears,
    }.where((y) => y.trim().isNotEmpty).toList();

    final termOptions = <String>{
      ...activeProg.terms.map((t) => t.label),
      ...ctrl.knownErpSemesters,
    }.where((t) => t.trim().isNotEmpty).toList();

    return SafeArea(
      top: false,
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(18, 0, 18, 20),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Icon(Icons.event_note_rounded, color: c.accent),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    'Academic Session',
                    style: Theme.of(context).textTheme.titleLarge,
                  ),
                ),
                StatusPill(
                  label: resolved.badgeText,
                  backgroundColor: c.accentSoft,
                  foregroundColor: c.accentDark,
                ),
              ],
            ),
            const SizedBox(height: 6),
            Text(
              'Active: ${resolved.academicYear} | ${resolved.displayTermLabel}',
              style: TextStyle(
                fontSize: 13,
                fontWeight: FontWeight.w700,
                color: c.textPrimary,
              ),
            ),
            if (resolved.noticeText != null) ...[
              const SizedBox(height: 4),
              Text(
                resolved.noticeText!,
                style: Theme.of(context).textTheme.bodySmall,
              ),
            ],
            const SizedBox(height: 14),
            DropdownButtonFormField<String>(
              initialValue: _selectedProgramme,
              isExpanded: true,
              decoration: const InputDecoration(
                labelText: 'Academic Programme',
                isDense: true,
              ),
              items: calendar.programmes
                  .map(
                    (p) => DropdownMenuItem(
                      value: p.id,
                      child: Text(
                        '${p.label}${p.cohort.isNotEmpty ? ' (${p.cohort})' : ''}',
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                  )
                  .toList(),
              onChanged: (v) {
                if (v == null) return;
                setState(() {
                  _selectedProgramme = v;
                  _selectedTerm = '__AUTO__';
                });
              },
            ),
            const SizedBox(height: 12),
            DropdownButtonFormField<String>(
              key: ValueKey('sheet_yr_$_selectedYear'),
              initialValue:
                  _selectedYear == '__AUTO__' || yearOptions.contains(_selectedYear)
                      ? _selectedYear
                      : '__AUTO__',
              isExpanded: true,
              decoration: const InputDecoration(
                labelText: 'Academic Year',
                isDense: true,
              ),
              items: [
                DropdownMenuItem(
                  value: '__AUTO__',
                  child: Text('Automatic (${resolved.academicYear})'),
                ),
                ...yearOptions.map(
                  (y) => DropdownMenuItem(value: y, child: Text(y)),
                ),
              ],
              onChanged: (v) {
                if (v != null) setState(() => _selectedYear = v);
              },
            ),
            const SizedBox(height: 12),
            DropdownButtonFormField<String>(
              key: ValueKey('sheet_term_${_selectedProgramme}_$_selectedTerm'),
              initialValue:
                  _selectedTerm == '__AUTO__' || termOptions.contains(_selectedTerm)
                      ? _selectedTerm
                      : '__AUTO__',
              isExpanded: true,
              decoration: const InputDecoration(
                labelText: 'Semester / Trimester',
                isDense: true,
              ),
              items: [
                DropdownMenuItem(
                  value: '__AUTO__',
                  child: Text('Automatic - Recommended (${resolved.displayTermLabel})'),
                ),
                ...termOptions.map(
                  (t) => DropdownMenuItem(value: t, child: Text(t)),
                ),
              ],
              onChanged: (v) {
                if (v != null) setState(() => _selectedTerm = v);
              },
            ),
            const SizedBox(height: 16),
            Row(
              children: [
                Expanded(
                  child: OutlinedButton(
                    onPressed: () async {
                      await ctrl.setProgramme(_selectedProgramme);
                      await ctrl.applyManualSession(
                        academicYear: null,
                        termLabel: null,
                        resetToAutomatic: true,
                      );
                      await _syncModulesAfterSessionChange(ref);
                      if (context.mounted) Navigator.of(context).pop();
                    },
                    child: const Text('Reset to Current Session'),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: FilledButton(
                    onPressed: () async {
                      await ctrl.setProgramme(_selectedProgramme);
                      if (_selectedYear == '__AUTO__' && _selectedTerm == '__AUTO__') {
                        await ctrl.applyManualSession(
                          academicYear: null,
                          termLabel: null,
                          resetToAutomatic: true,
                        );
                      } else {
                        await ctrl.applyManualSession(
                          academicYear: _selectedYear == '__AUTO__'
                              ? resolved.academicYear
                              : _selectedYear,
                          termLabel: _selectedTerm == '__AUTO__'
                              ? resolved.termLabel
                              : _selectedTerm,
                          resetToAutomatic: false,
                        );
                      }
                      await _syncModulesAfterSessionChange(ref);
                      if (context.mounted) Navigator.of(context).pop();
                    },
                    child: const Text('Apply'),
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _syncModulesAfterSessionChange(WidgetRef ref) async {
    final att = ref.read(attendanceControllerProvider);
    final tt = ref.read(timetableControllerProvider);
    final im = ref.read(internalMarksControllerProvider);
    final prof = ref.read(profileControllerProvider);

    if (att.terms != null || att.report != null) {
      await ref
          .read(attendanceControllerProvider.notifier)
          .applyGlobalAcademicSession();
    }
    if (tt.terms != null || tt.report != null) {
      await ref
          .read(timetableControllerProvider.notifier)
          .applyGlobalAcademicSession();
    }
    if (im.terms != null || im.report != null) {
      await ref
          .read(internalMarksControllerProvider.notifier)
          .applyGlobalAcademicSession();
    }
    if (prof.courses != null && !prof.allCoursesMode) {
      ref.read(profileControllerProvider.notifier).showCurrentSemester();
    }
  }
}
