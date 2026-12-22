import '../../../core/domain/ist_clock.dart';
import 'outpass_models.dart';

class OutpassEngine {
  OutpassEngine._();

  static const String noValidReturnTimeMessage =
      'No valid same-day return time is available.';

  static const String confirmSubmissionPrompt =
      'Submit this outpass request for warden approval?';

  static const String submissionSuccessMessage =
      'Outpass request submitted successfully. Your request has been sent for warden approval.';

  static String createSubmissionKey([int? nowMs]) {
    final ts = (nowMs ?? DateTime.now().microsecondsSinceEpoch).toRadixString(36);
    final rand = (DateTime.now().millisecondsSinceEpoch ^ 0x5f3759df).toRadixString(36);
    return 'op_${ts}_$rand';
  }

  static String formatMinutes24h(int totalMinutes) {
    final norm = ((totalMinutes % 1440) + 1440) % 1440;
    final h = norm ~/ 60;
    final m = norm % 60;
    return '${h.toString().padLeft(2, '0')}:${m.toString().padLeft(2, '0')}';
  }

  static String formatTime24h(String? raw) {
    final clean = (raw ?? '').trim();
    if (clean.isEmpty) return '';
    final mins = IstClock.parseClockTimeMinutes(clean);
    if (mins != null) return formatMinutes24h(mins);
    return clean;
  }

  static String formatDateTime24h(String? raw) {
    final clean = (raw ?? '').trim().replaceAll(RegExp(r'\s+'), ' ');
    if (clean.isEmpty) return '';
    final dtMatch = RegExp(r'^(.*?)\s+(\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?)$',
            caseSensitive: false)
        .firstMatch(clean);
    if (dtMatch != null) {
      final mins = IstClock.parseClockTimeMinutes(dtMatch.group(2)!);
      if (mins != null) {
        return '${dtMatch.group(1)!.trim()} ${formatMinutes24h(mins)}';
      }
    }
    final mins = IstClock.parseClockTimeMinutes(clean);
    if (mins != null) return formatMinutes24h(mins);
    return clean;
  }

  static List<OutpassTimeSlot> generateThirtyMinuteSlots({
    int startHour = 0,
    int endHour = 23,
    int endMinute = 30,
  }) {
    final maxMins = (endHour * 60 + endMinute).clamp(0, 1410);
    final slots = <OutpassTimeSlot>[];
    for (var mins = startHour * 60; mins <= maxMins; mins += 30) {
      slots.add(OutpassTimeSlot(
        minutes: mins,
        label: formatMinutes24h(mins),
      ));
    }
    return slots;
  }

  static List<OutpassTimeSlot> availableDepartureSlots(
    String selectedDateIso, {
    int? nowMs,
  }) {
    return generateThirtyMinuteSlots(startHour: 0, endHour: 23, endMinute: 30);
  }

  static List<OutpassTimeSlot> availableReturnSlots(int outMinutes) {
    if (outMinutes < 0 || outMinutes >= 1410) return const [];
    return generateThirtyMinuteSlots(startHour: 0, endHour: 23, endMinute: 30)
        .where((s) => s.minutes >= outMinutes + 30)
        .toList(growable: false);
  }

  static String resolveReturnTimeAfterOutChange(
    String newOutTime,
    String currentInTime,
  ) {
    final outMins = IstClock.parseClockTimeMinutes(newOutTime);
    if (outMins == null || outMins >= 1410) return '';
    final inMins = IstClock.parseClockTimeMinutes(currentInTime);
    if (inMins == null || inMins < outMins + 30 || inMins > 1410) return '';
    return formatMinutes24h(inMins);
  }

  static String? formatDurationMinutes(int? totalMinutes) {
    if (totalMinutes == null || totalMinutes <= 0) return null;
    final days = totalMinutes ~/ 1440;
    final remAfterDays = totalMinutes % 1440;
    final hours = remAfterDays ~/ 60;
    final mins = remAfterDays % 60;
    final parts = <String>[];
    if (days > 0) parts.add('$days ${days == 1 ? 'day' : 'days'}');
    if (hours > 0) parts.add('$hours ${hours == 1 ? 'hour' : 'hours'}');
    if (mins > 0 && days == 0) parts.add('$mins min');
    return parts.isEmpty ? '0 min' : parts.join(' ');
  }

  static int? parseDateTimeIstMs(String? dateOrDateTimeRaw, String? timeRaw) {
    final iso = IstClock.normalizeExamDateIso(dateOrDateTimeRaw ?? '') ??
        (RegExp(r'^\d{4}-\d{2}-\d{2}$').hasMatch(dateOrDateTimeRaw ?? '')
            ? dateOrDateTimeRaw
            : null);
    if (iso == null) return null;
    final parts = iso.split('-').map(int.parse).toList();
    int? mins = timeRaw != null ? IstClock.parseClockTimeMinutes(timeRaw) : null;
    if (mins == null && dateOrDateTimeRaw != null) {
      final m = RegExp(r'(\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?)', caseSensitive: false)
          .firstMatch(dateOrDateTimeRaw);
      if (m != null) mins = IstClock.parseClockTimeMinutes(m.group(1)!);
    }
    if (mins == null) return null;
    final h = mins ~/ 60;
    final mm = mins % 60;
    return DateTime.utc(parts[0], parts[1], parts[2], h, mm).millisecondsSinceEpoch -
        IstClock.istOffsetMs;
  }

  static OutpassScheduleStatus classifySchedule(
    OutpassRequest req, {
    int? nowMs,
  }) {
    final effectiveNow = nowMs ?? DateTime.now().millisecondsSinceEpoch;
    final outMs = req.outTimestampMs ??
        parseDateTimeIstMs(req.outDateTime ?? req.outingDate, req.outTime);
    final inMs = req.inTimestampMs ??
        parseDateTimeIstMs(req.inDateTime ?? req.outDateIso ?? req.outingDate, req.inTime);

    if (outMs != null && inMs != null) {
      if (effectiveNow < outMs) return OutpassScheduleStatus.upcoming;
      if (effectiveNow >= outMs && effectiveNow <= inMs) {
        return OutpassScheduleStatus.currentlyValid;
      }
      return OutpassScheduleStatus.past;
    }

    final outIso = req.outDateIso ?? req.outingDateIso;
    final inIso = req.inDateIso ?? outIso;
    if (outIso != null && inIso != null) {
      final todayIso = IstClock.parts(effectiveNow).dateIso;
      if (inIso.compareTo(todayIso) < 0) return OutpassScheduleStatus.past;
      if (outIso.compareTo(todayIso) > 0) return OutpassScheduleStatus.upcoming;
      return OutpassScheduleStatus.unavailable;
    }
    return OutpassScheduleStatus.unavailable;
  }

  static OutpassRequest? findCurrentlyValidApproved(
    List<OutpassRequest> requests, {
    int? nowMs,
  }) {
    for (final req in requests) {
      if (req.approvalStatus != OutpassApprovalStatus.approved) continue;
      if (classifySchedule(req, nowMs: nowMs) == OutpassScheduleStatus.currentlyValid) {
        return req;
      }
    }
    return null;
  }

  static ({
    bool valid,
    Map<String, String> errors,
    int? durationMinutes,
    String? durationLabel,
  }) validateHourlyDraft({
    required String appliedDateIso,
    required String outTime,
    required String inTime,
    required String reason,
    int? nowMs,
  }) {
    final errors = <String, String>{};
    final todayIso = IstClock.parts(nowMs).dateIso;
    if (IstClock.parseIsoDate(appliedDateIso) == null) {
      errors['appliedDateIso'] = 'Select a valid outing date.';
    } else if (appliedDateIso.compareTo(todayIso) < 0) {
      errors['appliedDateIso'] = 'Outing date cannot be in the past.';
    }

    final outMins = IstClock.parseClockTimeMinutes(outTime);
    if (outMins == null || outMins % 30 != 0) {
      errors['outTime'] = 'Select a valid departure time.';
    } else if (appliedDateIso == todayIso &&
        outMins <= IstClock.parts(nowMs).totalMinutes) {
      errors['outTime'] = 'Departure time for today must be in the future (IST).';
    }

    final inMins = IstClock.parseClockTimeMinutes(inTime);
    if (outMins != null && outMins >= 1410) {
      errors['inTime'] = noValidReturnTimeMessage;
    } else if (inMins == null || inMins % 30 != 0) {
      errors['inTime'] = 'Select a valid return time.';
    } else if (outMins != null && inMins <= outMins) {
      errors['inTime'] = 'Return time must be at least 30 minutes after Out Time.';
    } else if (outMins != null && inMins < outMins + 30) {
      errors['inTime'] = 'Minimum outing duration is 30 minutes.';
    }

    final trimmedReason = reason.trim();
    if (trimmedReason.length < 3) {
      errors['reason'] = 'Enter a clear outing reason (at least 3 characters).';
    } else if (trimmedReason.length > 300) {
      errors['reason'] = 'Reason must be 300 characters or fewer.';
    }

    final durationMinutes =
        (outMins != null && inMins != null && inMins >= outMins + 30) ? (inMins - outMins) : null;
    return (
      valid: errors.isEmpty,
      errors: errors,
      durationMinutes: durationMinutes,
      durationLabel: formatDurationMinutes(durationMinutes),
    );
  }

  static ({
    bool valid,
    Map<String, String> errors,
    int? durationMinutes,
    String? durationLabel,
  }) validateMultiDayDraft({
    required String departureDateIso,
    required String departureTime,
    required String returnDateIso,
    required String returnTime,
    required String reason,
    int? nowMs,
  }) {
    final errors = <String, String>{};
    final todayIso = IstClock.parts(nowMs).dateIso;

    if (IstClock.parseIsoDate(departureDateIso) == null) {
      errors['departureDateIso'] = 'Select a valid departure date.';
    } else if (departureDateIso.compareTo(todayIso) < 0) {
      errors['departureDateIso'] = 'Departure date cannot be in the past.';
    }

    final depMins = IstClock.parseClockTimeMinutes(departureTime);
    if (depMins == null || depMins % 30 != 0) {
      errors['departureTime'] = 'Select a valid departure time.';
    } else if (departureDateIso == todayIso &&
        depMins <= IstClock.parts(nowMs).totalMinutes) {
      errors['departureTime'] = 'Departure time for today must be in the future (IST).';
    }

    if (IstClock.parseIsoDate(returnDateIso) == null) {
      errors['returnDateIso'] = 'Select a valid return date.';
    } else if (returnDateIso.compareTo(departureDateIso) < 0) {
      errors['returnDateIso'] = 'Return date must be on or after the departure date.';
    }

    final retMins = IstClock.parseClockTimeMinutes(returnTime);
    if (retMins == null || retMins % 30 != 0) {
      errors['returnTime'] = 'Select a valid return time.';
    }

    final depMs = parseDateTimeIstMs(departureDateIso, departureTime);
    final retMs = parseDateTimeIstMs(returnDateIso, returnTime);
    int? durationMinutes;
    if (depMs != null && retMs != null) {
      if (retMs - depMs < 30 * 60000) {
        errors['returnTime'] = 'Return must be at least 30 minutes after departure.';
      } else {
        durationMinutes = ((retMs - depMs) / 60000).round();
      }
    }

    final trimmedReason = reason.trim();
    if (trimmedReason.length < 3) {
      errors['reason'] = 'Enter a clear outing reason (at least 3 characters).';
    } else if (trimmedReason.length > 300) {
      errors['reason'] = 'Reason must be 300 characters or fewer.';
    }

    return (
      valid: errors.isEmpty,
      errors: errors,
      durationMinutes: durationMinutes,
      durationLabel: formatDurationMinutes(durationMinutes),
    );
  }

  /// Authoritative One Outpass Per Day check in Asia/Kolkata.
  static OutpassDailyEligibility evaluateDailyEligibility({
    required String? targetDateIso,
    String? targetEndDateIso,
    required List<OutpassRequest> historyRecords,
    required bool eligibilityVerified,
    bool ineligibleHostel = false,
    String? upstreamBlockedMessage,
  }) {
    if (!eligibilityVerified) {
      return OutpassDailyEligibility(
        kind: OutpassEligibilityStateKind.error,
        canApply: false,
        targetDateIso: targetDateIso,
        targetEndDateIso: targetEndDateIso ?? targetDateIso,
        message: upstreamBlockedMessage?.trim().isNotEmpty == true
            ? upstreamBlockedMessage!.trim()
            : 'Unable to verify daily outpass eligibility right now. Please retry.',
      );
    }

    if (ineligibleHostel) {
      return OutpassDailyEligibility(
        kind: OutpassEligibilityStateKind.ineligible,
        canApply: false,
        targetDateIso: targetDateIso,
        targetEndDateIso: targetEndDateIso ?? targetDateIso,
        message: upstreamBlockedMessage?.trim().isNotEmpty == true
            ? upstreamBlockedMessage!.trim()
            : 'Hostel outpass application is unavailable for this account according to ERP.',
      );
    }

    final startIso = (targetDateIso != null && IstClock.parseIsoDate(targetDateIso) != null)
        ? targetDateIso
        : null;
    if (startIso == null) {
      return const OutpassDailyEligibility(
        kind: OutpassEligibilityStateKind.error,
        canApply: false,
        message: 'Select a valid outing date to verify daily eligibility.',
      );
    }
    final endCandidate =
        (targetEndDateIso != null && IstClock.parseIsoDate(targetEndDateIso) != null)
            ? targetEndDateIso
            : startIso;
    final endIso = endCandidate.compareTo(startIso) >= 0 ? endCandidate : startIso;

    OutpassRequest? blocking;
    for (final req in historyRecords) {
      final reqStart = req.outingDateIso ?? req.outDateIso;
      if (reqStart == null || reqStart.isEmpty) continue;
      final rawEnd = req.inDateIso ?? reqStart;
      final reqEnd = rawEnd.compareTo(reqStart) >= 0 ? rawEnd : reqStart;
      if (reqStart.compareTo(endIso) <= 0 && reqEnd.compareTo(startIso) >= 0) {
        blocking = req;
        break;
      }
    }

    if (blocking != null) {
      return OutpassDailyEligibility(
        kind: OutpassEligibilityStateKind.blockedExisting,
        canApply: false,
        targetDateIso: startIso,
        targetEndDateIso: endIso,
        message: kDailyOutpassLimitMessage,
        blockingRequest: blocking,
      );
    }

    if (upstreamBlockedMessage != null && upstreamBlockedMessage.trim().isNotEmpty) {
      return OutpassDailyEligibility(
        kind: OutpassEligibilityStateKind.blockedUpstream,
        canApply: false,
        targetDateIso: startIso,
        targetEndDateIso: endIso,
        message: upstreamBlockedMessage.trim(),
      );
    }

    return OutpassDailyEligibility(
      kind: OutpassEligibilityStateKind.eligible,
      canApply: true,
      targetDateIso: startIso,
      targetEndDateIso: endIso,
      message: 'Eligible to prepare an outpass request for this date.',
    );
  }

  static OutpassSummary computeSummary(
    List<OutpassRequest> records, {
    int? totalSourceItems,
  }) {
    var approved = 0;
    var pending = 0;
    var rejected = 0;
    var cancelled = 0;
    var unknown = 0;

    for (final r in records) {
      switch (r.approvalStatus) {
        case OutpassApprovalStatus.approved:
          approved++;
        case OutpassApprovalStatus.pending:
          pending++;
        case OutpassApprovalStatus.rejected:
          rejected++;
        case OutpassApprovalStatus.cancelled:
          cancelled++;
        case OutpassApprovalStatus.unknown:
          unknown++;
      }
    }

    final loaded = records.length;
    final totalKnown =
        (totalSourceItems != null && totalSourceItems >= loaded) ? totalSourceItems : loaded;
    final isPartial = totalSourceItems != null && totalSourceItems > loaded;

    return OutpassSummary(
      totalLoaded: loaded,
      totalKnown: totalKnown,
      isPartial: isPartial,
      approved: approved,
      pending: pending,
      rejected: rejected,
      cancelled: cancelled,
      unknown: unknown,
    );
  }

  static ({List<OutpassRequest> records, int duplicatesRemoved}) mergePages(
    List<OutpassRequest> existing,
    List<OutpassRequest> incoming, {
    int maxStored = 1200,
  }) {
    final merged = <OutpassRequest>[];
    final seen = <String>{};
    var dupes = 0;

    for (final rec in [...existing, ...incoming]) {
      final id = rec.requestId.trim();
      if (id.isEmpty) continue;
      if (!seen.add(id)) {
        dupes++;
        continue;
      }
      merged.add(rec);
      if (merged.length >= maxStored) break;
    }
    return (records: merged, duplicatesRemoved: dupes);
  }

  static List<OutpassRequest> filterAndSort(
    List<OutpassRequest> records, {
    OutpassApprovalStatus? status,
    OutpassCategory? category,
    String search = '',
    String? dateFromIso,
    String? dateToIso,
    bool newestFirst = true,
  }) {
    final q = search.trim().toLowerCase();
    final filtered = records.where((r) {
      if (status != null && r.approvalStatus != status) return false;
      if (category != null && r.outingCategory != category) return false;

      final recDate = r.outingDateIso ?? r.outDateIso;
      if (dateFromIso != null &&
          dateFromIso.isNotEmpty &&
          (recDate == null || recDate.compareTo(dateFromIso) < 0)) {
        return false;
      }
      if (dateToIso != null &&
          dateToIso.isNotEmpty &&
          (recDate == null || recDate.compareTo(dateToIso) > 0)) {
        return false;
      }
      if (q.isNotEmpty) {
        final hay = [
          r.reason,
          r.requestId,
          r.wardenName ?? '',
          r.approvalLabel,
          r.outingDate,
        ].join(' ').toLowerCase();
        if (!hay.contains(q)) return false;
      }
      return true;
    }).toList();

    filtered.sort((a, b) {
      final ta = a.outTimestampMs ??
          (IstClock.parseIsoDate(a.outingDateIso ?? '')?.millisecondsSinceEpoch ?? 0);
      final tb = b.outTimestampMs ??
          (IstClock.parseIsoDate(b.outingDateIso ?? '')?.millisecondsSinceEpoch ?? 0);
      if (ta != tb) return newestFirst ? tb.compareTo(ta) : ta.compareTo(tb);
      return newestFirst
          ? b.requestId.compareTo(a.requestId)
          : a.requestId.compareTo(b.requestId);
    });
    return filtered;
  }

  static List<OutpassRequest> recentRequests(
    List<OutpassRequest> requests, {
    int limit = 5,
  }) {
    final sorted = filterAndSort(requests, newestFirst: true);
    return sorted.take(limit < 0 ? 0 : limit).toList(growable: false);
  }

  static OutpassRequest? findNextUpcomingApproved(
    List<OutpassRequest> requests, {
    int? nowMs,
  }) {
    final now = nowMs ?? DateTime.now().millisecondsSinceEpoch;
    final upcoming = requests
        .where((r) =>
            r.approvalStatus == OutpassApprovalStatus.approved &&
            classifySchedule(r, nowMs: now) == OutpassScheduleStatus.upcoming)
        .toList();
    if (upcoming.isEmpty) return null;
    upcoming.sort((a, b) =>
        (a.outTimestampMs ?? 1 << 62).compareTo(b.outTimestampMs ?? 1 << 62));
    return upcoming.first;
  }
}
