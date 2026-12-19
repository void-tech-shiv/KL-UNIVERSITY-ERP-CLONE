import 'ist_clock.dart';

enum TermPhaseStatus {
  active,
  upcoming,
  registration,
  academicBreak,
  calendarPending,
  manualOverride,
}

enum ProgrammeDetectionConfidence {
  manual,
  courseAndProfile,
  profileOnly,
  ambiguous,
}

enum SessionResolutionSource {
  manualOverride,
  officialCalendar,
  backendReconciled,
  offlineFallback,
  provisionalCalendarPending,
}

class AcademicTermWindow {
  const AcademicTermWindow({
    required this.id,
    required this.label,
    required this.kind,
    required this.order,
    required this.classworkStart,
    required this.endDate,
    this.registrationStart,
    this.registrationEnd,
    this.erpSemesterAliases = const [],
  });

  final String id;
  final String label;
  final String kind; // 'semester' | 'trimester' | 'summer'
  final int order;
  final String classworkStart;
  final String endDate;
  final String? registrationStart;
  final String? registrationEnd;
  final List<String> erpSemesterAliases;

  bool get isValid =>
      id.isNotEmpty &&
      label.isNotEmpty &&
      IstClock.parseIsoDate(classworkStart) != null &&
      IstClock.parseIsoDate(endDate) != null &&
      classworkStart.compareTo(endDate) <= 0 &&
      (registrationStart == null || IstClock.parseIsoDate(registrationStart!) != null) &&
      (registrationEnd == null || IstClock.parseIsoDate(registrationEnd!) != null);

  bool coversClasswork(String dateIso) =>
      dateIso.compareTo(classworkStart) >= 0 && dateIso.compareTo(endDate) <= 0;

  bool coversRegistration(String dateIso) {
    final s = registrationStart;
    final e = registrationEnd;
    if (s == null || e == null) return false;
    return dateIso.compareTo(s) >= 0 && dateIso.compareTo(e) <= 0;
  }

  factory AcademicTermWindow.fromJson(Map<String, dynamic> json) {
    return AcademicTermWindow(
      id: json['id']?.toString().trim() ?? '',
      label: json['label']?.toString().trim() ?? '',
      kind: json['kind']?.toString().trim() ?? 'semester',
      order: (json['order'] as num?)?.toInt() ?? 0,
      classworkStart: json['classworkStart']?.toString().trim() ?? '',
      endDate: json['endDate']?.toString().trim() ?? '',
      registrationStart: json['registrationStart']?.toString().trim(),
      registrationEnd: json['registrationEnd']?.toString().trim(),
      erpSemesterAliases: (json['erpSemesterAliases'] as List? ?? const [])
          .map((e) => e.toString().trim())
          .where((e) => e.isNotEmpty)
          .toList(growable: false),
    );
  }
}

class ProgrammeCalendarProfile {
  const ProgrammeCalendarProfile({
    required this.id,
    required this.label,
    required this.degree,
    required this.track,
    required this.yearOfStudy,
    required this.maxStudyYears,
    required this.cohort,
    required this.nextAcademicYearStart,
    required this.terms,
  });

  final String id;
  final String label;
  final String degree; // 'B.Tech' | 'M.Tech'
  final String track; // 'Regular' | 'PBL'
  final int yearOfStudy;
  final int maxStudyYears;
  final String cohort;
  final String nextAcademicYearStart;
  final List<AcademicTermWindow> terms;

  bool get isValid =>
      id.isNotEmpty &&
      label.isNotEmpty &&
      yearOfStudy >= 1 &&
      maxStudyYears >= yearOfStudy &&
      IstClock.parseIsoDate(nextAcademicYearStart) != null &&
      terms.isNotEmpty &&
      terms.every((t) => t.isValid);

  factory ProgrammeCalendarProfile.fromJson(Map<String, dynamic> json) {
    final parsedTerms = (json['terms'] as List? ?? const [])
        .whereType<Map<String, dynamic>>()
        .map(AcademicTermWindow.fromJson)
        .toList(growable: false);
    return ProgrammeCalendarProfile(
      id: json['id']?.toString().trim() ?? '',
      label: json['label']?.toString().trim() ?? '',
      degree: json['degree']?.toString().trim() ?? 'B.Tech',
      track: json['track']?.toString().trim() ?? 'Regular',
      yearOfStudy: (json['yearOfStudy'] as num?)?.toInt() ?? 1,
      maxStudyYears: (json['maxStudyYears'] as num?)?.toInt() ?? 4,
      cohort: json['cohort']?.toString().trim() ?? '',
      nextAcademicYearStart:
          json['nextAcademicYearStart']?.toString().trim() ?? '',
      terms: parsedTerms,
    );
  }
}

class AcademicCalendarBundle {
  const AcademicCalendarBundle({
    required this.schemaVersion,
    required this.calendarVersion,
    required this.academicYear,
    required this.timezone,
    required this.provisionalRolloverMonthDay,
    required this.confirmedNextAcademicYearStart,
    required this.sourceDocument,
    required this.programmes,
    this.isFromRemoteCache = false,
  });

  final int schemaVersion;
  final String calendarVersion;
  final String academicYear;
  final String timezone;
  final String provisionalRolloverMonthDay; // e.g. '07-01'
  final String confirmedNextAcademicYearStart; // e.g. '2027-07-13'
  final String sourceDocument;
  final List<ProgrammeCalendarProfile> programmes;
  final bool isFromRemoteCache;

  bool get isValid =>
      schemaVersion >= 1 &&
      calendarVersion.isNotEmpty &&
      RegExp(r'^\d{4}-\d{4}$').hasMatch(academicYear) &&
      timezone == IstClock.academicTimezone &&
      RegExp(r'^\d{2}-\d{2}$').hasMatch(provisionalRolloverMonthDay) &&
      IstClock.parseIsoDate(confirmedNextAcademicYearStart) != null &&
      programmes.isNotEmpty &&
      programmes.every((p) => p.isValid);

  ProgrammeCalendarProfile? findProgramme(String id) {
    for (final p in programmes) {
      if (p.id == id) return p;
    }
    return null;
  }

  static AcademicCalendarBundle? tryParseAndValidate(
    Map<String, dynamic> json, {
    bool isFromRemoteCache = false,
  }) {
    try {
      final progs = (json['programmes'] as List? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(ProgrammeCalendarProfile.fromJson)
          .toList(growable: false);
      final bundle = AcademicCalendarBundle(
        schemaVersion: (json['schemaVersion'] as num?)?.toInt() ?? 0,
        calendarVersion: json['calendarVersion']?.toString().trim() ?? '',
        academicYear: json['academicYear']?.toString().trim() ?? '',
        timezone: json['timezone']?.toString().trim() ?? '',
        provisionalRolloverMonthDay:
            json['provisionalRolloverMonthDay']?.toString().trim() ?? '07-01',
        confirmedNextAcademicYearStart:
            json['confirmedNextAcademicYearStart']?.toString().trim() ?? '',
        sourceDocument: json['sourceDocument']?.toString().trim() ?? '',
        programmes: progs,
        isFromRemoteCache: isFromRemoteCache,
      );
      return bundle.isValid ? bundle : null;
    } catch (_) {
      return null;
    }
  }
}

class ProgrammeDetectionResult {
  const ProgrammeDetectionResult({
    required this.programmeId,
    required this.programmeLabel,
    required this.degree,
    required this.track,
    required this.detectedYearOfStudy,
    required this.effectiveYearOfStudy,
    required this.maxStudyYears,
    required this.confidence,
    required this.needsUserConfirmation,
    required this.hasGraduated,
    this.admissionYear,
    this.reason = '',
  });

  final String programmeId;
  final String programmeLabel;
  final String degree;
  final String track;
  final int detectedYearOfStudy;
  final int effectiveYearOfStudy;
  final int maxStudyYears;
  final ProgrammeDetectionConfidence confidence;
  final bool needsUserConfirmation;
  final bool hasGraduated;
  final int? admissionYear;
  final String reason;

  String get yearOrdinalLabel => switch (effectiveYearOfStudy) {
        1 => '1st Year',
        2 => '2nd Year',
        3 => '3rd Year',
        4 => '4th Year',
        _ => 'Year $effectiveYearOfStudy',
      };
}

class CourseTermSignal {
  const CourseTermSignal({
    required this.academicYear,
    required this.semester,
    required this.studyYear,
    this.courseCode = '',
    this.courseName = '',
  });

  final String academicYear;
  final String semester;
  final String studyYear;
  final String courseCode;
  final String courseName;
}

class ResolvedAcademicSession {
  const ResolvedAcademicSession({
    required this.academicYear,
    required this.termLabel,
    required this.displayTermLabel,
    required this.erpSemesterCandidates,
    required this.phaseStatus,
    required this.source,
    required this.isAuto,
    required this.isCalendarConfirmed,
    required this.programme,
    required this.evaluatedDateIso,
    required this.calendarVersion,
    this.nextBoundaryIso,
    this.noticeText,
  });

  final String academicYear;
  final String termLabel;
  final String displayTermLabel;
  final List<String> erpSemesterCandidates;
  final TermPhaseStatus phaseStatus;
  final SessionResolutionSource source;
  final bool isAuto;
  final bool isCalendarConfirmed;
  final ProgrammeDetectionResult programme;
  final String evaluatedDateIso;
  final String calendarVersion;
  final String? nextBoundaryIso;
  final String? noticeText;

  String get summaryLine => '$academicYear | $displayTermLabel';

  String get badgeText {
    if (!isAuto) return 'Manual';
    if (!isCalendarConfirmed) return 'Provisional';
    return switch (phaseStatus) {
      TermPhaseStatus.upcoming => 'Upcoming',
      TermPhaseStatus.registration => 'Registration',
      TermPhaseStatus.academicBreak => 'Break',
      _ => 'Auto',
    };
  }
}

/// Centralized, calendar-driven Academic Year, Programme, and Term Resolver
/// using Asia/Kolkata time without polling upstream ERP endpoints.
class SmartAcademicSessionService {
  SmartAcademicSessionService._();

  static int? extractAdmissionYear(String? admissionDateRaw) {
    final raw = (admissionDateRaw ?? '').trim();
    if (raw.isEmpty) return null;
    final m4 = RegExp(r'\b(20\d{2})\b').firstMatch(raw);
    if (m4 != null) return int.tryParse(m4.group(1)!);
    return null;
  }

  static int? _extractStartYear(String academicYear) {
    final m = RegExp(r'^(\d{4})').firstMatch(academicYear.trim());
    return m != null ? int.tryParse(m.group(1)!) : null;
  }

  /// Resolves current academic year in Asia/Kolkata using official calendar boundaries first
  /// (never advancing prematurely while Summer Term is active), then provisional July 1 rollover.
  static ({
    String academicYear,
    bool isConfirmed,
    String? notice,
    int rolloverOffsetYears,
  }) resolveAcademicYear({
    required AcademicCalendarBundle calendar,
    String? programmeId,
    int? nowMs,
  }) {
    final todayIso = IstClock.parts(nowMs).dateIso;
    final todayParts = IstClock.parts(nowMs);
    final baseStartYear = _extractStartYear(calendar.academicYear) ?? 2026;
    final prog = programmeId != null ? calendar.findProgramme(programmeId) : null;
    final nextStartIso =
        prog?.nextAcademicYearStart ?? calendar.confirmedNextAcademicYearStart;

    // 1. Dates before the confirmed next academic year commencement stay in the calendar year
    // unless predating the calendar start (e.g. before July of baseStartYear).
    final baseProvisionalStart = '$baseStartYear-${calendar.provisionalRolloverMonthDay}';
    if (todayIso.compareTo(baseProvisionalStart) >= 0 &&
        todayIso.compareTo(nextStartIso) < 0) {
      return (
        academicYear: calendar.academicYear,
        isConfirmed: true,
        notice: null,
        rolloverOffsetYears: 0,
      );
    }

    // 2. On or after confirmed 2027-07-13 rollover date: compute provisional future year
    // unless a future calendar asset covers today explicitly.
    final nextParts = IstClock.parseIsoDate(nextStartIso);
    final nextStartYear = nextParts?.year ?? (baseStartYear + 1);
    if (todayIso.compareTo(nextStartIso) >= 0 && todayParts.year == nextStartYear) {
      return (
        academicYear: '$nextStartYear-${nextStartYear + 1}',
        isConfirmed: false,
        notice: 'Calendar confirmation pending for $nextStartYear-${nextStartYear + 1}',
        rolloverOffsetYears: 1,
      );
    }

    // 3. Generic July 1 provisional rollover for unconfirmed years far in the past/future.
    final parts = calendar.provisionalRolloverMonthDay.split('-');
    final rMonth = parts.length == 2 ? (int.tryParse(parts[0]) ?? 7) : 7;
    final rDay = parts.length == 2 ? (int.tryParse(parts[1]) ?? 1) : 1;
    final reachedProvisional = todayParts.month > rMonth ||
        (todayParts.month == rMonth && todayParts.day >= rDay);
    final startYr = reachedProvisional ? todayParts.year : todayParts.year - 1;
    return (
      academicYear: '$startYr-${startYr + 1}',
      isConfirmed: startYr == baseStartYear,
      notice: startYr == baseStartYear
          ? null
          : 'Calendar confirmation pending for $startYr-${startYr + 1}',
      rolloverOffsetYears: startYr - baseStartYear,
    );
  }

  /// Detects student programme, track (PBL vs Regular), cohort year, and graduation bounds.
  /// Never infers PBL vs Regular solely from student ID.
  static ProgrammeDetectionResult detectProgramme({
    required AcademicCalendarBundle calendar,
    String? savedProgrammeId,
    String? admissionDate,
    List<CourseTermSignal> courseSignals = const [],
    List<String> availableErpSemesters = const [],
    int? nowMs,
    int? rolloverOffsetOverride,
  }) {
    final yearInfo = resolveAcademicYear(
      calendar: calendar,
      programmeId: savedProgrammeId,
      nowMs: nowMs,
    );
    final rolloverDelta = rolloverOffsetOverride ?? yearInfo.rolloverOffsetYears;
    final calendarStartYear = _extractStartYear(calendar.academicYear) ?? 2026;
    final admYear = extractAdmissionYear(admissionDate);

    // 1. Explicit manual or previously saved programme preference
    final saved = (savedProgrammeId ?? '').trim();
    if (saved.isNotEmpty) {
      final found = calendar.findProgramme(saved);
      if (found != null) {
        final rawStudy = admYear != null
            ? (calendarStartYear - admYear + 1 + rolloverDelta).clamp(1, 6)
            : (found.yearOfStudy + rolloverDelta);
        final graduated = rawStudy > found.maxStudyYears;
        return ProgrammeDetectionResult(
          programmeId: found.id,
          programmeLabel: found.label,
          degree: found.degree,
          track: found.track,
          detectedYearOfStudy: found.yearOfStudy,
          effectiveYearOfStudy: rawStudy.clamp(1, found.maxStudyYears),
          maxStudyYears: found.maxStudyYears,
          confidence: ProgrammeDetectionConfidence.manual,
          needsUserConfirmation: false,
          hasGraduated: graduated,
          admissionYear: admYear,
          reason: 'Saved academic programme preference',
        );
      }
    }

    // 2. Analyze registered course signals (M.Tech vs B.Tech, Trimester/PBL vs Regular)
    var sawTrimester = false;
    var sawMtech = false;
    var maxCourseStudyYear = 0;

    for (final s in courseSignals) {
      final semLower = s.semester.toLowerCase();
      if (semLower.contains('trimester') || semLower.contains('pbl')) {
        sawTrimester = true;
      }
      final hay = '${s.courseCode} ${s.courseName}'.toUpperCase();
      if (hay.contains('M.TECH') || hay.contains('MTECH') || RegExp(r'\bMT\d{2,}').hasMatch(hay)) {
        sawMtech = true;
      }
      final yrNum = int.tryParse(RegExp(r'\d+').stringMatch(s.studyYear) ?? '') ?? 0;
      if (yrNum > maxCourseStudyYear && yrNum <= 6) {
        maxCourseStudyYear = yrNum;
      }
    }

    // Check ERP semester metadata for explicit Trimester labels if courses didn't include them
    for (final sem in availableErpSemesters) {
      if (sem.toLowerCase().contains('trimester')) {
        sawTrimester = true;
      }
    }

    // Compute inferred base study year in calendar year 2026-2027 (only from admissionDate or course studyYear, NEVER student ID).
    int? inferredBaseStudyYear;
    if (admYear != null && admYear >= 2018 && admYear <= calendarStartYear + 2) {
      inferredBaseStudyYear = (calendarStartYear - admYear + 1).clamp(1, 5);
    } else if (maxCourseStudyYear >= 1) {
      inferredBaseStudyYear = maxCourseStudyYear;
    }

    String chosenId;
    ProgrammeDetectionConfidence confidence;
    bool needsPrompt = false;
    String reason;

    if (sawMtech) {
      if ((inferredBaseStudyYear ?? 1) >= 2) {
        chosenId = 'mtech_y2_regular';
        confidence = ProgrammeDetectionConfidence.courseAndProfile;
        reason = 'Detected M.Tech Year II from courses and admission cohort';
      } else {
        chosenId = 'mtech_y1_pbl';
        confidence = ProgrammeDetectionConfidence.courseAndProfile;
        reason = 'Detected M.Tech Year I PBL from registered coursework';
      }
    } else if (inferredBaseStudyYear == 1) {
      chosenId = 'btech_y1_pbl';
      confidence = admYear != null
          ? ProgrammeDetectionConfidence.profileOnly
          : ProgrammeDetectionConfidence.courseAndProfile;
      reason = 'Detected Year I B.Tech PBL cohort';
    } else if (inferredBaseStudyYear == 2) {
      if (sawTrimester) {
        chosenId = 'btech_y2_pbl';
        confidence = ProgrammeDetectionConfidence.courseAndProfile;
        reason = 'Detected Year II B.Tech PBL from trimester registrations';
      } else {
        chosenId = 'btech_y2_regular';
        // Both Y25 PBL and Y25 Regular exist; unless trimester was confirmed, ask once.
        needsPrompt = courseSignals.isEmpty ||
            !courseSignals.any((c) => c.semester.toLowerCase().contains('odd') || c.semester.toLowerCase().contains('even'));
        confidence = needsPrompt
            ? ProgrammeDetectionConfidence.ambiguous
            : ProgrammeDetectionConfidence.courseAndProfile;
        reason = needsPrompt
            ? 'Y25 cohort could follow PBL or Regular; select programme once in Settings'
            : 'Detected Year II Regular from semester coursework';
      }
    } else if (inferredBaseStudyYear != null && inferredBaseStudyYear >= 3) {
      chosenId = 'btech_y3_4_regular';
      confidence = ProgrammeDetectionConfidence.courseAndProfile;
      reason = 'Detected B.Tech Year III/IV Regular';
    } else {
      // Unknown cohort: default safely to B.Tech Year III/IV Regular and ask user to confirm
      chosenId = 'btech_y3_4_regular';
      confidence = ProgrammeDetectionConfidence.ambiguous;
      needsPrompt = true;
      reason = 'Programme not verified from ERP profile yet; confirm in Settings';
    }

    final prog = calendar.findProgramme(chosenId) ?? calendar.programmes.first;
    final rawStudy = (inferredBaseStudyYear ?? prog.yearOfStudy) + rolloverDelta;
    final graduated = rawStudy > prog.maxStudyYears;

    return ProgrammeDetectionResult(
      programmeId: prog.id,
      programmeLabel: prog.label,
      degree: prog.degree,
      track: prog.track,
      detectedYearOfStudy: prog.yearOfStudy,
      effectiveYearOfStudy: rawStudy.clamp(1, prog.maxStudyYears),
      maxStudyYears: prog.maxStudyYears,
      confidence: confidence,
      needsUserConfirmation: needsPrompt,
      hasGraduated: graduated,
      admissionYear: admYear,
      reason: reason,
    );
  }

  /// Resolves full academic session (year, term, break/upcoming/registration status,
  /// and verified ERP term aliases) using official priority hierarchy.
  static ResolvedAcademicSession resolveSession({
    required AcademicCalendarBundle calendar,
    required ProgrammeDetectionResult programme,
    bool isAuto = true,
    String? manualYear,
    String? manualTermLabel,
    String? backendVerifiedYear,
    String? backendVerifiedSemester,
    bool isOffline = false,
    String? lastKnownOfflineYear,
    String? lastKnownOfflineSemester,
    int? nowMs,
  }) {
    final todayIso = IstClock.parts(nowMs).dateIso;

    // Priority 1: Explicit manual student override
    if (!isAuto &&
        (manualYear ?? '').trim().isNotEmpty &&
        (manualTermLabel ?? '').trim().isNotEmpty) {
      final cleanYear = manualYear!.trim();
      final cleanTerm = manualTermLabel!.trim();
      return ResolvedAcademicSession(
        academicYear: cleanYear,
        termLabel: cleanTerm,
        displayTermLabel: cleanTerm,
        erpSemesterCandidates: _aliasesForLabel(calendar, programme.programmeId, cleanTerm),
        phaseStatus: TermPhaseStatus.manualOverride,
        source: SessionResolutionSource.manualOverride,
        isAuto: false,
        isCalendarConfirmed: cleanYear == calendar.academicYear,
        programme: programme,
        evaluatedDateIso: todayIso,
        calendarVersion: calendar.calendarVersion,
      );
    }

    final yearInfo = resolveAcademicYear(
      calendar: calendar,
      programmeId: programme.programmeId,
      nowMs: nowMs,
    );

    // Offline fallback if calendar is unconfirmed/offline and last known valid session exists
    if (isOffline &&
        !yearInfo.isConfirmed &&
        (lastKnownOfflineYear ?? '').trim().isNotEmpty &&
        (lastKnownOfflineSemester ?? '').trim().isNotEmpty) {
      final offTerm = lastKnownOfflineSemester!.trim();
      return ResolvedAcademicSession(
        academicYear: lastKnownOfflineYear!.trim(),
        termLabel: offTerm,
        displayTermLabel: offTerm,
        erpSemesterCandidates: _aliasesForLabel(calendar, programme.programmeId, offTerm),
        phaseStatus: TermPhaseStatus.active,
        source: SessionResolutionSource.offlineFallback,
        isAuto: isAuto,
        isCalendarConfirmed: false,
        programme: programme,
        evaluatedDateIso: todayIso,
        calendarVersion: calendar.calendarVersion,
        noticeText: 'Using last known valid session while offline.',
      );
    }

    // For future academic years beyond confirmed calendars, NEVER reuse 2026-2027 dates as confirmed.
    if (!yearInfo.isConfirmed) {
      final fallbackLabel = _provisionalTermGuessForMonth(
        IstClock.parts(nowMs).month,
        programme.track,
      );
      return ResolvedAcademicSession(
        academicYear: yearInfo.academicYear,
        termLabel: fallbackLabel,
        displayTermLabel: '$fallbackLabel (Calendar confirmation pending)',
        erpSemesterCandidates: _aliasesForLabel(calendar, programme.programmeId, fallbackLabel),
        phaseStatus: TermPhaseStatus.calendarPending,
        source: SessionResolutionSource.provisionalCalendarPending,
        isAuto: true,
        isCalendarConfirmed: false,
        programme: programme,
        evaluatedDateIso: todayIso,
        calendarVersion: calendar.calendarVersion,
        noticeText: yearInfo.notice ??
            'Calendar confirmation pending for ${yearInfo.academicYear}.',
      );
    }

    final profile = calendar.findProgramme(programme.programmeId) ?? calendar.programmes.first;
    final sortedTerms = [...profile.terms]..sort((a, b) => a.order.compareTo(b.order));

    // Priority 3: Active classwork/exam window (strictly wins over overlapping registration dates)
    for (final t in sortedTerms) {
      if (t.coversClasswork(todayIso)) {
        return ResolvedAcademicSession(
          academicYear: yearInfo.academicYear,
          termLabel: t.label,
          displayTermLabel: t.label,
          erpSemesterCandidates: t.erpSemesterAliases.isNotEmpty
              ? t.erpSemesterAliases
              : [t.label],
          phaseStatus: TermPhaseStatus.active,
          source: SessionResolutionSource.officialCalendar,
          isAuto: true,
          isCalendarConfirmed: true,
          programme: programme,
          evaluatedDateIso: todayIso,
          calendarVersion: calendar.calendarVersion,
          nextBoundaryIso: IstClock.addDaysIso(t.endDate, 1),
        );
      }
    }

    // Priority 4a: Currently inside an upcoming term's registration window during break
    for (final t in sortedTerms) {
      if (t.coversRegistration(todayIso)) {
        return ResolvedAcademicSession(
          academicYear: yearInfo.academicYear,
          termLabel: t.label,
          displayTermLabel: '${t.label} (Registration)',
          erpSemesterCandidates: t.erpSemesterAliases.isNotEmpty
              ? t.erpSemesterAliases
              : [t.label],
          phaseStatus: TermPhaseStatus.registration,
          source: SessionResolutionSource.officialCalendar,
          isAuto: true,
          isCalendarConfirmed: true,
          programme: programme,
          evaluatedDateIso: todayIso,
          calendarVersion: calendar.calendarVersion,
          nextBoundaryIso: t.classworkStart,
          noticeText:
              'Registration window active (${IstClock.formatAcademicDateShort(t.registrationStart!)} – ${IstClock.formatAcademicDateShort(t.registrationEnd!)}). Classwork begins ${IstClock.formatAcademicDateShort(t.classworkStart)}.',
        );
      }
    }

    // Priority 4b: Academic break before next scheduled term (e.g. 19 Dec 2026 before 22 Dec Even Sem)
    for (final t in sortedTerms) {
      if (t.classworkStart.compareTo(todayIso) > 0) {
        return ResolvedAcademicSession(
          academicYear: yearInfo.academicYear,
          termLabel: t.label,
          displayTermLabel: '${t.label} (Upcoming)',
          erpSemesterCandidates: t.erpSemesterAliases.isNotEmpty
              ? t.erpSemesterAliases
              : [t.label],
          phaseStatus: TermPhaseStatus.upcoming,
          source: SessionResolutionSource.officialCalendar,
          isAuto: true,
          isCalendarConfirmed: true,
          programme: programme,
          evaluatedDateIso: todayIso,
          calendarVersion: calendar.calendarVersion,
          nextBoundaryIso: t.classworkStart,
          noticeText:
              'Academic break. ${t.label} begins ${IstClock.formatAcademicDateShort(t.classworkStart)}.',
        );
      }
    }

    // Priority 4c: After the final scheduled term (e.g. M.Tech Y1 PBL after 09 May 2027 until 13 July rollover)
    final lastTerm = sortedTerms.last;
    return ResolvedAcademicSession(
      academicYear: yearInfo.academicYear,
      termLabel: lastTerm.label,
      displayTermLabel: '${lastTerm.label} (Break)',
      erpSemesterCandidates: lastTerm.erpSemesterAliases.isNotEmpty
          ? lastTerm.erpSemesterAliases
          : [lastTerm.label],
      phaseStatus: TermPhaseStatus.academicBreak,
      source: SessionResolutionSource.officialCalendar,
      isAuto: true,
      isCalendarConfirmed: true,
      programme: programme,
      evaluatedDateIso: todayIso,
      calendarVersion: calendar.calendarVersion,
      nextBoundaryIso: profile.nextAcademicYearStart,
      noticeText:
          'Term completed. Next academic year starts ${IstClock.formatAcademicDateShort(profile.nextAcademicYearStart)}.',
    );
  }

  /// Reconciles the resolved session against actual ERP dropdown/API options returned
  /// by an endpoint (`/api/erp/terms`, `/api/erp/timetable/terms`, `/api/erp/internal-marks`).
  /// Never invents option values not present in `erpSemesters`.
  static String? matchVerifiedErpSemester({
    required ResolvedAcademicSession session,
    required List<String> availableErpLabels,
  }) {
    if (availableErpLabels.isEmpty) return null;

    for (final alias in session.erpSemesterCandidates) {
      final normAlias = IstClock.normalizeSemesterKey(alias);
      for (final label in availableErpLabels) {
        if (label.trim().toLowerCase() == alias.trim().toLowerCase()) {
          return label;
        }
        if (IstClock.normalizeSemesterKey(label) == normAlias) {
          return label;
        }
      }
    }

    // Direct match against human term label
    final normTerm = IstClock.normalizeSemesterKey(session.termLabel);
    for (final label in availableErpLabels) {
      if (IstClock.normalizeSemesterKey(label) == normTerm) {
        return label;
      }
    }
    return availableErpLabels.first;
  }

  static String? matchVerifiedErpYear({
    required String academicYear,
    required List<String> availableErpYears,
  }) {
    if (availableErpYears.isEmpty) return null;
    final key = IstClock.normalizeAcademicYearKey(academicYear);
    for (final y in availableErpYears) {
      if (IstClock.normalizeAcademicYearKey(y) == key) return y;
    }
    final idx = IstClock.resolvePreferredAcademicYearIndex(availableErpYears);
    return idx >= 0 ? availableErpYears[idx] : availableErpYears.first;
  }

  static List<String> _aliasesForLabel(
    AcademicCalendarBundle calendar,
    String programmeId,
    String termLabel,
  ) {
    final p = calendar.findProgramme(programmeId);
    if (p != null) {
      final exact = p.terms.where(
        (t) => t.label.toLowerCase() == termLabel.trim().toLowerCase(),
      );
      if (exact.isNotEmpty && exact.first.erpSemesterAliases.isNotEmpty) {
        return exact.first.erpSemesterAliases;
      }
    }
    final low = termLabel.toLowerCase();
    if (low.contains('trimester 1') || low.contains('trimester 4') || low.contains('odd')) {
      return [termLabel, 'Odd Sem'];
    }
    if (low.contains('trimester 2') || low.contains('trimester 5') || low.contains('even')) {
      return [termLabel, 'Even Sem'];
    }
    if (low.contains('trimester 3') || low.contains('trimester 6') || low.contains('summer') || low.contains('term3')) {
      return [termLabel, 'Term3', 'Summer Term', 'Even Sem'];
    }
    return [termLabel];
  }

  static String _provisionalTermGuessForMonth(int month, String track) {
    if (track == 'PBL') {
      if (month >= 7 && month <= 10) return 'Trimester 1 / 4';
      if (month == 11 || month == 12 || month == 1) return 'Trimester 2 / 5';
      if (month >= 2 && month <= 5) return 'Trimester 3 / 6';
      return 'Summer Term';
    }
    if (month >= 7 && month <= 11) return 'Odd Semester';
    if (month == 6) return 'Summer Term';
    return 'Even Semester';
  }
}
