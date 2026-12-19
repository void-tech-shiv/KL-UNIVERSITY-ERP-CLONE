import '../../../core/domain/ist_clock.dart';
import 'outpass_models.dart';

class OutpassEngine {
  OutpassEngine._();

  static List<OutpassTimeSlot> generateThirtyMinuteSlots({
    int startHour = 6,
    int endHour = 22,
  }) {
    final slots = <OutpassTimeSlot>[];
    for (var mins = startHour * 60; mins <= endHour * 60; mins += 30) {
      slots.add(OutpassTimeSlot(
        minutes: mins,
        label: IstClock.formatMinutes12h(mins),
      ));
    }
    return slots;
  }

  static List<OutpassTimeSlot> availableDepartureSlots(
    String selectedDateIso, {
    int? nowMs,
  }) {
    final all = generateThirtyMinuteSlots(startHour: 6, endHour: 22);
    final todayIso = IstClock.parts(nowMs).dateIso;
    if (selectedDateIso != todayIso) return all;
    final nowMins = IstClock.parts(nowMs).totalMinutes;
    return all.where((s) => s.minutes >= nowMins).toList(growable: false);
  }

  static List<OutpassTimeSlot> availableReturnSlots(int outMinutes) {
    return generateThirtyMinuteSlots(startHour: 6, endHour: 23)
        .where((s) => s.minutes > outMinutes)
        .toList(growable: false);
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
    if (outMins == null) {
      errors['outTime'] = 'Select a valid departure time.';
    } else if (appliedDateIso == todayIso &&
        outMins < IstClock.parts(nowMs).totalMinutes) {
      errors['outTime'] = 'Departure time for today must be in the future (IST).';
    }

    final inMins = IstClock.parseClockTimeMinutes(inTime);
    if (inMins == null) {
      errors['inTime'] = 'Select a valid return time.';
    } else if (outMins != null && inMins <= outMins) {
      errors['inTime'] = 'Return time must be strictly after departure time.';
    }

    final trimmedReason = reason.trim();
    if (trimmedReason.length < 3) {
      errors['reason'] = 'Enter a clear outing reason (at least 3 characters).';
    } else if (trimmedReason.length > 300) {
      errors['reason'] = 'Reason must be 300 characters or fewer.';
    }

    final durationMinutes =
        (outMins != null && inMins != null && inMins > outMins) ? (inMins - outMins) : null;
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
    if (depMins == null) {
      errors['departureTime'] = 'Select a valid departure time.';
    } else if (departureDateIso == todayIso &&
        depMins < IstClock.parts(nowMs).totalMinutes) {
      errors['departureTime'] = 'Departure time for today must be in the future (IST).';
    }

    if (IstClock.parseIsoDate(returnDateIso) == null) {
      errors['returnDateIso'] = 'Select a valid return date.';
    } else if (returnDateIso.compareTo(departureDateIso) < 0) {
      errors['returnDateIso'] = 'Return date must be on or after the departure date.';
    }

    final retMins = IstClock.parseClockTimeMinutes(returnTime);
    if (retMins == null) {
      errors['returnTime'] = 'Select a valid return time.';
    }

    final depMs = parseDateTimeIstMs(departureDateIso, departureTime);
    final retMs = parseDateTimeIstMs(returnDateIso, returnTime);
    int? durationMinutes;
    if (depMs != null && retMs != null) {
      if (retMs <= depMs) {
        errors['returnTime'] = 'Return date and time must be after departure date and time.';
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
}
