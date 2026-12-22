import '../../../core/domain/ist_clock.dart';

const String kErpOutpassHourlyUrl =
    'https://newerp.kluniversity.in/index.php?r=hostel%2Fhostel-student-outpass-requests-info%2Fapply_outpass';

const String kErpOutpassListUrl =
    'https://newerp.kluniversity.in/index.php?r=hostel%2Fhostel-student-outpass-requests-info%2Fmy_outpass_list';

const String kDailyOutpassLimitMessage =
    'You have already applied for an outpass for this day. Only one outpass request is permitted per day.';

enum OutpassApprovalStatus {
  approved,
  pending,
  rejected,
  cancelled,
  unknown;

  String get defaultLabel => switch (this) {
        OutpassApprovalStatus.approved => 'Approved',
        OutpassApprovalStatus.pending => 'Pending',
        OutpassApprovalStatus.rejected => 'Rejected',
        OutpassApprovalStatus.cancelled => 'Cancelled',
        OutpassApprovalStatus.unknown => 'Unknown',
      };

  static OutpassApprovalStatus fromString(String? raw) {
    return switch ((raw ?? '').trim().toLowerCase()) {
      'approved' => OutpassApprovalStatus.approved,
      'pending' => OutpassApprovalStatus.pending,
      'rejected' => OutpassApprovalStatus.rejected,
      'cancelled' || 'canceled' => OutpassApprovalStatus.cancelled,
      _ => OutpassApprovalStatus.unknown,
    };
  }
}

enum OutpassScheduleStatus {
  upcoming,
  currentlyValid,
  past,
  unavailable;

  String get label => switch (this) {
        OutpassScheduleStatus.upcoming => 'Upcoming',
        OutpassScheduleStatus.currentlyValid => 'Currently Valid',
        OutpassScheduleStatus.past => 'Past',
        OutpassScheduleStatus.unavailable => 'Time Unavailable',
      };
}

enum OutpassCategory {
  hourly,
  multiday,
  unknown;

  String get label => switch (this) {
        OutpassCategory.hourly => 'Hourly',
        OutpassCategory.multiday => 'Multi-day',
        OutpassCategory.unknown => 'Outpass',
      };

  static OutpassCategory fromString(String? raw) {
    return switch ((raw ?? '').trim().toLowerCase()) {
      'hourly' => OutpassCategory.hourly,
      'multiday' => OutpassCategory.multiday,
      _ => OutpassCategory.unknown,
    };
  }
}

enum OutpassSubView { dashboard, applyHours, applyDays, history, details }

enum MealPreference {
  required('Required', 'required'),
  notRequired('Not Required', 'not_required');

  const MealPreference(this.label, this.apiValue);
  final String label;
  final String apiValue;
}

class OutpassCapabilities {
  const OutpassCapabilities({
    this.applyHoursUrl = kErpOutpassHourlyUrl,
    this.applyDaysPortalUrl = kErpOutpassListUrl,
    this.directSubmissionVerified = false,
    this.departureTimes,
    this.returnTimes,
    this.directMultiDaySubmissionVerified = false,
    this.directCancellationVerified = false,
    this.directDetailsEndpointVerified = false,
  });

  final String applyHoursUrl;
  final String applyDaysPortalUrl;
  final bool directSubmissionVerified;
  final List<String>? departureTimes;
  final List<String>? returnTimes;
  final bool directMultiDaySubmissionVerified;
  final bool directCancellationVerified;
  final bool directDetailsEndpointVerified;

  factory OutpassCapabilities.fromJson(dynamic raw) {
    final json = raw is Map<String, dynamic> ? raw : const <String, dynamic>{};
    return OutpassCapabilities(
      applyHoursUrl: json['applyHoursUrl']?.toString() ?? kErpOutpassHourlyUrl,
      applyDaysPortalUrl:
          json['applyDaysPortalUrl']?.toString() ?? kErpOutpassListUrl,
      departureTimes: (json['departureTimes'] as List?)?.whereType<String>().toList(),
      returnTimes: (json['returnTimes'] as List?)?.whereType<String>().toList(),
      directSubmissionVerified: json['directSubmissionVerified'] == true,
      directMultiDaySubmissionVerified:
          json['directMultiDaySubmissionVerified'] == true,
      directCancellationVerified: json['directCancellationVerified'] == true,
      directDetailsEndpointVerified:
          json['directDetailsEndpointVerified'] == true,
    );
  }
}

class OutpassSubmissionRequest {
  const OutpassSubmissionRequest({
    required this.appliedDateIso,
    required this.outTime,
    required this.inTime,
    required this.reason,
    required this.meals,
    required this.submissionKey,
    this.returnDateIso,
  });

  final String appliedDateIso;
  final String outTime;
  final String inTime;
  final String reason;
  final OutpassMealPreferences meals;
  final String submissionKey;
  final String? returnDateIso;

  Map<String, dynamic> toJson() => {
        'category': returnDateIso == null ? 'hourly' : 'multiday',
        if (returnDateIso != null) 'returnDateIso': returnDateIso,
        'appliedDateIso': appliedDateIso,
        'outTime': outTime,
        'inTime': inTime,
        'reason': reason,
        if (returnDateIso == null) 'meals': {
          'breakfast': meals.breakfast.apiValue,
          'lunch': meals.lunch.apiValue,
          'snack': meals.snack.apiValue,
          'dinner': meals.dinner.apiValue,
        },
        'submissionKey': submissionKey,
      };
}

class OutpassSubmissionResult {
  const OutpassSubmissionResult({
    required this.submitted,
    required this.upstreamVerified,
    required this.approvalStatus,
    required this.approvalLabel,
    required this.message,
    required this.appliedDateIso,
    required this.outTime,
    required this.inTime,
    this.requestId,
    this.durationLabel,
    this.createdRequest,
  });

  final bool submitted;
  final bool upstreamVerified;
  final String? requestId;
  final OutpassApprovalStatus approvalStatus;
  final String approvalLabel;
  final String message;
  final String appliedDateIso;
  final String outTime;
  final String inTime;
  final String? durationLabel;
  final OutpassRequest? createdRequest;

  factory OutpassSubmissionResult.fromJson(Map<String, dynamic> json) {
    final status =
        OutpassApprovalStatus.fromString(json['approvalStatus']?.toString());
    final rawLabel = (json['approvalLabel']?.toString() ?? '').trim();
    final createdRaw = json['createdRequest'];
    return OutpassSubmissionResult(
      submitted: json['submitted'] == true,
      upstreamVerified: json['upstreamVerified'] == true,
      requestId: json['requestId']?.toString(),
      approvalStatus: status,
      approvalLabel: rawLabel.isNotEmpty ? rawLabel : status.defaultLabel,
      message: json['message']?.toString() ??
          'Your outpass request has been submitted. Please wait for warden approval.',
      appliedDateIso: json['appliedDateIso']?.toString() ?? '',
      outTime: json['outTime']?.toString() ?? '',
      inTime: json['inTime']?.toString() ?? '',
      durationLabel: json['durationLabel']?.toString(),
      createdRequest: createdRaw is Map<String, dynamic>
          ? OutpassRequest.fromJson(createdRaw)
          : null,
    );
  }
}

class OutpassMealPreferences {
  const OutpassMealPreferences({
    this.breakfast = MealPreference.notRequired,
    this.lunch = MealPreference.notRequired,
    this.snack = MealPreference.notRequired,
    this.dinner = MealPreference.notRequired,
  });

  final MealPreference breakfast;
  final MealPreference lunch;
  final MealPreference snack;
  final MealPreference dinner;

  OutpassMealPreferences copyWith({
    MealPreference? breakfast,
    MealPreference? lunch,
    MealPreference? snack,
    MealPreference? dinner,
  }) {
    return OutpassMealPreferences(
      breakfast: breakfast ?? this.breakfast,
      lunch: lunch ?? this.lunch,
      snack: snack ?? this.snack,
      dinner: dinner ?? this.dinner,
    );
  }
}

class OutpassRequest {
  const OutpassRequest({
    required this.requestId,
    required this.outingDate,
    required this.reason,
    required this.approvalStatus,
    required this.approvalLabel,
    required this.outingCategory,
    this.studentId,
    this.outingDateIso,
    this.outTime,
    this.inTime,
    this.outDateTime,
    this.inDateTime,
    this.outDateIso,
    this.inDateIso,
    this.outTimestampMs,
    this.inTimestampMs,
    this.assignedProfile,
    this.wardenId,
    this.wardenName,
    this.rawApprovalStatus,
    this.approvedBy,
    this.cancellationStatus,
    this.cancelledAt,
    this.durationMinutes,
    this.durationLabel,
    this.hasViewDetailsAction = false,
  });

  final String requestId;
  final String? studentId;
  final String outingDate;
  final String? outingDateIso;
  final String? outTime;
  final String? inTime;
  final String? outDateTime;
  final String? inDateTime;
  final String? outDateIso;
  final String? inDateIso;
  final int? outTimestampMs;
  final int? inTimestampMs;
  final String reason;
  final String? assignedProfile;
  final String? wardenId;
  final String? wardenName;
  final OutpassApprovalStatus approvalStatus;
  final String approvalLabel;
  final String? rawApprovalStatus;
  final String? approvedBy;
  final String? cancellationStatus;
  final String? cancelledAt;
  final OutpassCategory outingCategory;
  final int? durationMinutes;
  final String? durationLabel;
  final bool hasViewDetailsAction;

  factory OutpassRequest.fromJson(Map<String, dynamic> json) {
    final approvalStatus =
        OutpassApprovalStatus.fromString(json['approvalStatus']?.toString());
    final rawApproval = json['rawApprovalStatus']?.toString();
    final approvalLabel = (json['approvalLabel']?.toString() ?? '').trim();
    return OutpassRequest(
      requestId: json['requestId']?.toString() ?? '',
      studentId: json['studentId']?.toString(),
      outingDate: json['outingDate']?.toString() ?? 'Not provided',
      outingDateIso: json['outingDateIso']?.toString(),
      outTime: json['outTime']?.toString(),
      inTime: json['inTime']?.toString(),
      outDateTime: json['outDateTime']?.toString(),
      inDateTime: json['inDateTime']?.toString(),
      outDateIso: json['outDateIso']?.toString(),
      inDateIso: json['inDateIso']?.toString(),
      outTimestampMs: (json['outTimestampMs'] as num?)?.toInt(),
      inTimestampMs: (json['inTimestampMs'] as num?)?.toInt(),
      reason: json['reason']?.toString() ?? 'Not specified',
      assignedProfile: json['assignedProfile']?.toString(),
      wardenId: json['wardenId']?.toString(),
      wardenName: json['wardenName']?.toString(),
      approvalStatus: approvalStatus,
      approvalLabel: approvalLabel.isNotEmpty
          ? approvalLabel
          : (rawApproval?.trim().isNotEmpty == true
              ? rawApproval!.trim()
              : approvalStatus.defaultLabel),
      rawApprovalStatus: rawApproval,
      approvedBy: json['approvedBy']?.toString(),
      cancellationStatus: json['cancellationStatus']?.toString(),
      cancelledAt: json['cancelledAt']?.toString(),
      outingCategory:
          OutpassCategory.fromString(json['outingCategory']?.toString()),
      durationMinutes: (json['durationMinutes'] as num?)?.toInt(),
      durationLabel: json['durationLabel']?.toString(),
      hasViewDetailsAction: json['hasViewDetailsAction'] == true,
    );
  }
}

class OutpassHistoryPageResponse {
  const OutpassHistoryPageResponse({
    required this.confirmedNoRecords,
    required this.currentPage,
    required this.totalPages,
    required this.totalItems,
    required this.perPage,
    required this.hasNextPage,
    required this.nextPage,
    required this.maxPages,
    required this.exceededMaxPages,
    required this.records,
    this.capabilities = const OutpassCapabilities(),
  });

  final bool confirmedNoRecords;
  final int currentPage;
  final int totalPages;
  final int totalItems;
  final int perPage;
  final bool hasNextPage;
  final int? nextPage;
  final int maxPages;
  final bool exceededMaxPages;
  final List<OutpassRequest> records;
  final OutpassCapabilities capabilities;

  factory OutpassHistoryPageResponse.fromJson(Map<String, dynamic> json) {
    final list = (json['records'] as List? ?? const [])
        .whereType<Map<String, dynamic>>()
        .map(OutpassRequest.fromJson)
        .toList();
    return OutpassHistoryPageResponse(
      confirmedNoRecords: json['confirmedNoRecords'] == true,
      currentPage: (json['currentPage'] as num?)?.toInt() ?? 1,
      totalPages: (json['totalPages'] as num?)?.toInt() ?? 0,
      totalItems: (json['totalItems'] as num?)?.toInt() ?? list.length,
      perPage: (json['perPage'] as num?)?.toInt() ?? 20,
      hasNextPage: json['hasNextPage'] == true,
      nextPage: (json['nextPage'] as num?)?.toInt(),
      maxPages: (json['maxPages'] as num?)?.toInt() ?? 10,
      exceededMaxPages: json['exceededMaxPages'] == true,
      records: list,
      capabilities: OutpassCapabilities.fromJson(json['capabilities']),
    );
  }
}

class OutpassEligibilityApiResponse {
  const OutpassEligibilityApiResponse({
    required this.upstreamVerified,
    required this.checkedAtMs,
    required this.targetDateIso,
    required this.upstreamFormAvailable,
    required this.ineligibleHostel,
    required this.recentRecords,
    required this.paginationTotalItems,
    this.upstreamMessage,
    this.capabilities = const OutpassCapabilities(),
  });

  final bool upstreamVerified;
  final int checkedAtMs;
  final String targetDateIso;
  final bool upstreamFormAvailable;
  final bool ineligibleHostel;
  final String? upstreamMessage;
  final List<OutpassRequest> recentRecords;
  final int paginationTotalItems;
  final OutpassCapabilities capabilities;

  factory OutpassEligibilityApiResponse.fromJson(Map<String, dynamic> json) {
    final list = (json['recentRecords'] as List? ?? const [])
        .whereType<Map<String, dynamic>>()
        .map(OutpassRequest.fromJson)
        .toList();
    return OutpassEligibilityApiResponse(
      upstreamVerified: json['upstreamVerified'] == true,
      checkedAtMs: (json['checkedAtMs'] as num?)?.toInt() ??
          DateTime.now().millisecondsSinceEpoch,
      targetDateIso:
          json['targetDateIso']?.toString() ?? IstClock.parts().dateIso,
      upstreamFormAvailable: json['upstreamFormAvailable'] == true,
      ineligibleHostel: json['ineligibleHostel'] == true,
      upstreamMessage: json['upstreamMessage']?.toString(),
      recentRecords: list,
      paginationTotalItems:
          (json['paginationTotalItems'] as num?)?.toInt() ?? list.length,
      capabilities: OutpassCapabilities.fromJson(json['capabilities']),
    );
  }
}

enum OutpassEligibilityStateKind {
  eligible,
  blockedExisting,
  blockedUpstream,
  ineligible,
  error,
}

class OutpassDailyEligibility {
  const OutpassDailyEligibility({
    required this.kind,
    required this.canApply,
    required this.message,
    this.targetDateIso,
    this.targetEndDateIso,
    this.blockingRequest,
  });

  final OutpassEligibilityStateKind kind;
  final bool canApply;
  final String message;
  final String? targetDateIso;
  final String? targetEndDateIso;
  final OutpassRequest? blockingRequest;
}

class OutpassSummary {
  const OutpassSummary({
    required this.totalLoaded,
    required this.totalKnown,
    required this.isPartial,
    required this.approved,
    required this.pending,
    required this.rejected,
    required this.cancelled,
    required this.unknown,
  });

  final int totalLoaded;
  final int totalKnown;
  final bool isPartial;
  final int approved;
  final int pending;
  final int rejected;
  final int cancelled;
  final int unknown;
}

class OutpassTimeSlot {
  const OutpassTimeSlot({required this.minutes, required this.label});
  final int minutes;
  final String label;
}
