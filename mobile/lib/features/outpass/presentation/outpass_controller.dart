import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/config/feature_flags.dart';
import '../../../core/domain/ist_clock.dart';
import '../../../core/network/api_client.dart';
import '../../../core/providers/core_providers.dart';
import '../../auth/presentation/auth_controller.dart';
import '../../cloud_sync/presentation/cloud_v8_providers.dart';
import '../../notifications/presentation/notifications_controller.dart';
import '../../timetable/presentation/timetable_controller.dart';
import '../data/outpass_repository.dart';
import '../domain/outpass_engine.dart';
import '../domain/outpass_models.dart';

final outpassRepositoryProvider = Provider<OutpassRepository>((ref) {
  return OutpassRepository(
    ref.watch(apiClientProvider),
    ref.watch(cachedLoaderProvider),
    outpassEnabled: ref.watch(remoteFeatureFlagsProvider.select((f) => f.hostelOutpass)),
  );
});

class OutpassState {
  const OutpassState({
    this.loadingInitial = false,
    this.loadingMore = false,
    this.loadingEligibility = false,
    this.submitting = false,
    this.records = const [],
    this.capabilities,
    this.currentPage = 0,
    this.totalPages = 0,
    this.totalItems = 0,
    this.hasNextPage = false,
    this.nextPage = 1,
    this.exceededMaxPages = false,
    this.historyError,
    this.partialPageError,
    this.eligibilityResp,
    this.eligibilityError,
    this.submitError,
    this.submitUncertain = false,
    this.portalOnly = false,
    this.submissionSuccess,
    this.selectedRequest,
    this.subView = OutpassSubView.dashboard,
    this.statusFilter,
    this.categoryFilter,
    this.search = '',
    this.dateFromIso = '',
    this.dateToIso = '',
    this.newestFirst = true,
    this.appliedDateIso = '',
    this.hourlyOutTime = '',
    this.hourlyInTime = '',
    this.hourlyReason = '',
    this.hourlyMeals = const OutpassMealPreferences(),
    this.multiDepDateIso = '',
    this.multiDepTime = '09:00',
    this.multiRetDateIso = '',
    this.multiRetTime = '18:00',
    this.multiReason = '',
    this.multiMeals = const OutpassMealPreferences(),
  });

  final bool loadingInitial;
  final bool loadingMore;
  final bool loadingEligibility;
  final bool submitting;
  final List<OutpassRequest> records;
  final OutpassCapabilities? capabilities;
  final int currentPage;
  final int totalPages;
  final int totalItems;
  final bool hasNextPage;
  final int? nextPage;
  final bool exceededMaxPages;
  final Object? historyError;
  final String? partialPageError;
  final OutpassEligibilityApiResponse? eligibilityResp;
  final Object? eligibilityError;
  final String? submitError;
  final bool submitUncertain;
  final bool portalOnly;
  final OutpassSubmissionResult? submissionSuccess;
  final OutpassRequest? selectedRequest;

  bool get directSubmissionVerified =>
      !portalOnly && eligibilityResp?.upstreamFormAvailable == true &&
      eligibilityResp?.capabilities.directSubmissionVerified == true;
  bool get directHomeVerified =>
      !portalOnly && eligibilityResp?.upstreamFormAvailable == true &&
      eligibilityResp?.capabilities.directMultiDaySubmissionVerified == true;
  String get activeDate => subView == OutpassSubView.applyDays ? multiDepDateIso : appliedDateIso;
  final OutpassSubView subView;

  final OutpassApprovalStatus? statusFilter;
  final OutpassCategory? categoryFilter;
  final String search;
  final String dateFromIso;
  final String dateToIso;
  final bool newestFirst;

  final String appliedDateIso;
  final String hourlyOutTime;
  final String hourlyInTime;
  final String hourlyReason;
  final OutpassMealPreferences hourlyMeals;

  final String multiDepDateIso;
  final String multiDepTime;
  final String multiRetDateIso;
  final String multiRetTime;
  final String multiReason;
  final OutpassMealPreferences multiMeals;

  OutpassSummary get summary => OutpassEngine.computeSummary(
        records,
        totalSourceItems: totalItems > 0 ? totalItems : records.length,
      );

  List<OutpassRequest> get filteredHistory => OutpassEngine.filterAndSort(
        records,
        status: statusFilter,
        category: categoryFilter,
        search: search,
        dateFromIso: dateFromIso,
        dateToIso: dateToIso,
        newestFirst: newestFirst,
      );

  OutpassDailyEligibility get dailyEligibility {
    final targetDate = subView == OutpassSubView.applyDays ? multiDepDateIso : appliedDateIso;
    final targetEnd = subView == OutpassSubView.applyDays ? multiRetDateIso : appliedDateIso;

    final pool = OutpassEngine.mergePages(
      records,
      eligibilityResp?.recentRecords ?? const [],
    ).records;

    if (loadingEligibility || eligibilityError != null || eligibilityResp == null ||
        eligibilityResp!.targetDateIso != targetDate) {
      return OutpassEngine.evaluateDailyEligibility(
        targetDateIso: targetDate,
        targetEndDateIso: targetEnd,
        historyRecords: pool,
        eligibilityVerified: false,
        upstreamBlockedMessage: eligibilityError != null
            ? (eligibilityError is ApiException
                ? (eligibilityError! as ApiException).message
                : eligibilityError.toString())
            : null,
      );
    }

    return OutpassEngine.evaluateDailyEligibility(
      targetDateIso: targetDate,
      targetEndDateIso: targetEnd,
      historyRecords: pool,
      eligibilityVerified: eligibilityResp!.upstreamVerified,
      ineligibleHostel: eligibilityResp!.ineligibleHostel,
      upstreamBlockedMessage: eligibilityResp!.upstreamMessage,
    );
  }

  OutpassState copyWith({
    bool? loadingInitial,
    bool? loadingMore,
    bool? loadingEligibility,
    bool? submitting,
    List<OutpassRequest>? records,
    OutpassCapabilities? capabilities,
    int? currentPage,
    int? totalPages,
    int? totalItems,
    bool? hasNextPage,
    int? nextPage,
    bool clearNextPage = false,
    bool? exceededMaxPages,
    Object? historyError,
    bool clearHistoryError = false,
    String? partialPageError,
    bool clearPartialPageError = false,
    OutpassEligibilityApiResponse? eligibilityResp,
    bool clearEligibilityResp = false,
    Object? eligibilityError,
    bool clearEligibilityError = false,
    String? submitError,
    bool clearSubmitError = false,
    bool? submitUncertain,
    bool? portalOnly,
    OutpassSubmissionResult? submissionSuccess,
    bool clearSubmissionSuccess = false,
    OutpassRequest? selectedRequest,
    OutpassSubView? subView,
    OutpassApprovalStatus? statusFilter,
    bool clearStatusFilter = false,
    OutpassCategory? categoryFilter,
    bool clearCategoryFilter = false,
    String? search,
    String? dateFromIso,
    String? dateToIso,
    bool? newestFirst,
    String? appliedDateIso,
    String? hourlyOutTime,
    String? hourlyInTime,
    String? hourlyReason,
    OutpassMealPreferences? hourlyMeals,
    String? multiDepDateIso,
    String? multiDepTime,
    String? multiRetDateIso,
    String? multiRetTime,
    String? multiReason,
    OutpassMealPreferences? multiMeals,
  }) {
    return OutpassState(
      loadingInitial: loadingInitial ?? this.loadingInitial,
      loadingMore: loadingMore ?? this.loadingMore,
      loadingEligibility: loadingEligibility ?? this.loadingEligibility,
      submitting: submitting ?? this.submitting,
      records: records ?? this.records,
      capabilities: capabilities ?? this.capabilities,
      currentPage: currentPage ?? this.currentPage,
      totalPages: totalPages ?? this.totalPages,
      totalItems: totalItems ?? this.totalItems,
      hasNextPage: hasNextPage ?? this.hasNextPage,
      nextPage: clearNextPage ? null : (nextPage ?? this.nextPage),
      exceededMaxPages: exceededMaxPages ?? this.exceededMaxPages,
      historyError: clearHistoryError ? null : (historyError ?? this.historyError),
      partialPageError:
          clearPartialPageError ? null : (partialPageError ?? this.partialPageError),
      eligibilityResp:
          clearEligibilityResp ? null : (eligibilityResp ?? this.eligibilityResp),
      eligibilityError:
          clearEligibilityError ? null : (eligibilityError ?? this.eligibilityError),
      submitError: clearSubmitError ? null : (submitError ?? this.submitError),
      submitUncertain: submitUncertain ?? this.submitUncertain,
      portalOnly: portalOnly ?? this.portalOnly,
      submissionSuccess: clearSubmissionSuccess
          ? null
          : (submissionSuccess ?? this.submissionSuccess),
      selectedRequest: selectedRequest ?? this.selectedRequest,
      subView: subView ?? this.subView,
      statusFilter: clearStatusFilter ? null : (statusFilter ?? this.statusFilter),
      categoryFilter: clearCategoryFilter ? null : (categoryFilter ?? this.categoryFilter),
      search: search ?? this.search,
      dateFromIso: dateFromIso ?? this.dateFromIso,
      dateToIso: dateToIso ?? this.dateToIso,
      newestFirst: newestFirst ?? this.newestFirst,
      appliedDateIso: appliedDateIso ?? this.appliedDateIso,
      hourlyOutTime: hourlyOutTime ?? this.hourlyOutTime,
      hourlyInTime: hourlyInTime ?? this.hourlyInTime,
      hourlyReason: hourlyReason ?? this.hourlyReason,
      hourlyMeals: hourlyMeals ?? this.hourlyMeals,
      multiDepDateIso: multiDepDateIso ?? this.multiDepDateIso,
      multiDepTime: multiDepTime ?? this.multiDepTime,
      multiRetDateIso: multiRetDateIso ?? this.multiRetDateIso,
      multiRetTime: multiRetTime ?? this.multiRetTime,
      multiReason: multiReason ?? this.multiReason,
      multiMeals: multiMeals ?? this.multiMeals,
    );
  }
}

class OutpassController extends StateNotifier<OutpassState> {
  OutpassController(this._ref, {bool? outpassEnabled})
      : _outpassEnabled = outpassEnabled,
        super(_initialState());

  final bool? _outpassEnabled;
  bool get isFeatureEnabled =>
      _outpassEnabled ?? FeatureFlags.HOSTEL_OUTPASS_ENABLED;

  static OutpassState _initialState() {
    final today = IstClock.parts().dateIso;
    final tomorrow = IstClock.addDaysIso(today, 1);
    return OutpassState(
      appliedDateIso: today,
      multiDepDateIso: today,
      multiRetDateIso: tomorrow,
    );
  }

  final Ref _ref;
  bool _initialized = false;
  CancelToken? _historyToken;
  CancelToken? _eligToken;
  final Set<String> _usedSubmissionKeys = <String>{};

  @override
  void dispose() {
    _historyToken?.cancel();
    _eligToken?.cancel();
    super.dispose();
  }

  Future<void> ensureLoaded({bool forceRefresh = false}) async {
    if (!isFeatureEnabled) return;
    if (_initialized && !forceRefresh && state.records.isNotEmpty) return;
    _initialized = true;
    await refreshAll(forceRefresh: forceRefresh);
  }

  Future<void> refreshAll({bool forceRefresh = false, String? targetDateIso}) async {
    if (!isFeatureEnabled) return;
    await Future.wait([
      _fetchFirstPage(forceRefresh: forceRefresh),
      checkEligibility(
        dateIso: targetDateIso ?? state.activeDate,
        forceRefresh: forceRefresh,
      ),
    ]);
  }

  Future<void> _fetchFirstPage({bool forceRefresh = false}) async {
    final repo = _ref.read(outpassRepositoryProvider);
    _historyToken?.cancel();
    final token = CancelToken();
    _historyToken = token;
    state = state.copyWith(
      loadingInitial: true,
      clearHistoryError: true,
      clearPartialPageError: true,
    );
    try {
      final res = await repo.fetchHistoryPage(
        page: 1,
        forceRefresh: forceRefresh,
        cancelToken: token,
      );
      if (!mounted || token.isCancelled || _historyToken != token) return;
      final page = res.value;
      state = state.copyWith(
        loadingInitial: false,
        records: page.records,
        capabilities: page.capabilities,
        currentPage: page.currentPage,
        totalPages: page.totalPages,
        totalItems: page.totalItems,
        hasNextPage: page.hasNextPage,
        nextPage: page.nextPage,
        clearNextPage: page.nextPage == null,
        exceededMaxPages: page.exceededMaxPages,
      );
      await _ref
          .read(notificationsControllerProvider.notifier)
          .syncOutpassRequests(page.records);

      if (page.hasNextPage && page.totalPages > 1 && !page.exceededMaxPages) {
        await _fetchRemainingPages(
          totalPages: page.totalPages,
          maxPages: page.maxPages,
          forceRefresh: forceRefresh,
          token: token,
        );
      }
    } catch (e) {
      if (!mounted || token.isCancelled || _historyToken != token) return;
      if (e is ApiException && e.kind == ApiErrorKind.cancelled) return;
      if (e is ApiException && e.triggersLogout) {
        await _ref.read(authControllerProvider.notifier).handleSessionExpired(e.message);
      }
      if (!mounted) return;
      state = state.copyWith(loadingInitial: false, historyError: e);
    }
  }

  Future<void> _fetchRemainingPages({
    required int totalPages,
    required int maxPages,
    required bool forceRefresh,
    required CancelToken token,
  }) async {
    final repo = _ref.read(outpassRepositoryProvider);
    final limit = totalPages < maxPages ? totalPages : maxPages;
    if (limit < 2) return;

    state = state.copyWith(loadingMore: true, clearPartialPageError: true);
    var currentRecords = state.records;
    var lastPage = state.currentPage;
    String? partialErr;

    for (var p = 2; p <= limit; p += 2) {
      if (!mounted || token.isCancelled || _historyToken != token) return;
      final batch = <int>[p, if (p + 1 <= limit) p + 1];
      final results = await Future.wait(
        batch.map((pageNum) async {
          try {
            final res = await repo.fetchHistoryPage(
              page: pageNum,
              forceRefresh: forceRefresh,
              cancelToken: token,
            );
            return (ok: true, page: res.value, error: null);
          } catch (e) {
            return (ok: false, page: null, error: e);
          }
        }),
      );
      if (!mounted || token.isCancelled || _historyToken != token) return;

      for (final item in results) {
        if (item.ok && item.page != null) {
          currentRecords = OutpassEngine.mergePages(
            currentRecords,
            item.page!.records,
          ).records;
          if (item.page!.currentPage > lastPage) {
            lastPage = item.page!.currentPage;
          }
        } else if (item.error != null) {
          partialErr = item.error.toString();
        }
      }

      state = state.copyWith(
        records: currentRecords,
        currentPage: lastPage,
        hasNextPage: false,
        clearNextPage: true,
        partialPageError: partialErr,
      );
    }

    if (!mounted || token.isCancelled || _historyToken != token) return;
    state = state.copyWith(
      loadingMore: false,
      partialPageError: partialErr,
    );
  }

  Future<void> loadNextPage() async {
    if (!isFeatureEnabled) return;
    if (state.loadingMore ||
        state.loadingInitial ||
        !state.hasNextPage ||
        state.nextPage == null) {
      return;
    }
    final targetPage = state.nextPage!;
    final repo = _ref.read(outpassRepositoryProvider);
    state = state.copyWith(loadingMore: true, clearPartialPageError: true);
    try {
      final res = await repo.fetchHistoryPage(page: targetPage);
      if (!mounted) return;
      final page = res.value;
      final merged = OutpassEngine.mergePages(state.records, page.records).records;
      state = state.copyWith(
        loadingMore: false,
        records: merged,
        currentPage: page.currentPage,
        totalPages: page.totalPages,
        totalItems: page.totalItems,
        hasNextPage: page.hasNextPage,
        nextPage: page.nextPage,
        clearNextPage: page.nextPage == null,
        exceededMaxPages: page.exceededMaxPages,
      );
    } catch (e) {
      if (!mounted) return;
      if (e is ApiException && e.triggersLogout) {
        await _ref.read(authControllerProvider.notifier).handleSessionExpired(e.message);
        return;
      }
      state = state.copyWith(
        loadingMore: false,
        partialPageError:
            '${e is ApiException ? e.message : e.toString()} Previously loaded records are preserved.',
      );
    }
  }

  Future<void> checkEligibility({required String dateIso, bool forceRefresh = false}) async {
    if (!isFeatureEnabled) return;
    final repo = _ref.read(outpassRepositoryProvider);
    _eligToken?.cancel();
    final token = CancelToken();
    _eligToken = token;
    state = state.copyWith(loadingEligibility: true, clearEligibilityError: true);
    try {
      final res = await repo.fetchEligibility(
        dateIso: dateIso,
        forceRefresh: forceRefresh,
        cancelToken: token,
      );
      if (!mounted || token.isCancelled || _eligToken != token) return;
      state = state.copyWith(
        loadingEligibility: false,
        eligibilityResp: res.value,
        portalOnly: false,
        capabilities: res.value.capabilities,
      );
    } catch (e) {
      if (!mounted || token.isCancelled || _eligToken != token) return;
      if (e is ApiException && e.kind == ApiErrorKind.cancelled) return;
      if (e is ApiException && e.triggersLogout) {
        await _ref.read(authControllerProvider.notifier).handleSessionExpired(e.message);
        return;
      }
      if (!mounted) return;
      state = state.copyWith(
        loadingEligibility: false,
        eligibilityError: e,
        clearEligibilityResp: true,
      );
    }
  }

  void setSubView(OutpassSubView next, {OutpassRequest? request}) {
    if (state.submitting) return;
    state = state.copyWith(
      subView: next,
      selectedRequest: request ?? state.selectedRequest,
      clearSubmitError: true,
      submitUncertain: false,
      clearSubmissionSuccess: true,
    );
    if (_initialized && state.eligibilityResp?.targetDateIso != state.activeDate &&
        (next == OutpassSubView.applyHours || next == OutpassSubView.applyDays)) {
      checkEligibility(dateIso: state.activeDate, forceRefresh: true);
    }
  }

  void clearSubmissionFeedback() {
    state = state.copyWith(
      clearSubmitError: true,
      submitUncertain: false,
      clearSubmissionSuccess: true,
    );
  }

  Future<bool> submitHourlyRequest({required String submissionKey, int? nowMs}) =>
      submitRequest(submissionKey: submissionKey, home: false, nowMs: nowMs);

  Future<bool> submitRequest({
    required String submissionKey,
    required bool home,
    int? nowMs,
  }) async {
    if (!isFeatureEnabled) {
      state = state.copyWith(
        submitError: 'Hostel Outpass is temporarily disabled.',
        submitUncertain: false,
      );
      return false;
    }
    if (state.submitting) return false;
    final account = _ref.read(authControllerProvider);
    if (!account.isAuthenticated || account.isOfflineMode || account.isReauthRequired) {
      state = state.copyWith(submitError: 'Reconnect and verify your ERP session to apply.');
      return false;
    }
    if ((home && (state.subView != OutpassSubView.applyDays || !state.directHomeVerified)) ||
        (!home && (state.subView == OutpassSubView.applyDays || !state.directSubmissionVerified))) {
      state = state.copyWith(submitError: 'Refresh eligibility or continue on KL ERP.');
      return false;
    }
    if (_usedSubmissionKeys.contains(submissionKey)) {
      state = state.copyWith(
        submitError:
            'This outpass request has already been submitted or had an uncertain response. Check Request History before trying again.',
        submitUncertain: true,
      );
      return false;
    }

    final validation = home ? OutpassEngine.validateMultiDayDraft(
      departureDateIso: state.multiDepDateIso,
      departureTime: state.multiDepTime,
      returnDateIso: state.multiRetDateIso,
      returnTime: state.multiRetTime,
      reason: state.multiReason,
      nowMs: nowMs,
    ) : OutpassEngine.validateHourlyDraft(
      appliedDateIso: state.appliedDateIso,
      outTime: state.hourlyOutTime,
      inTime: state.hourlyInTime,
      reason: state.hourlyReason,
      nowMs: nowMs,
    );
    if (!validation.valid) {
      state = state.copyWith(
        submitError: validation.errors.values.first,
        submitUncertain: false,
      );
      return false;
    }

    final elig = state.dailyEligibility;
    if (!elig.canApply) {
      state = state.copyWith(
        submitError: elig.message,
        submitUncertain: false,
      );
      return false;
    }

    _usedSubmissionKeys.add(submissionKey);
    state = state.copyWith(
      submitting: true,
      clearSubmitError: true,
      submitUncertain: false,
      clearSubmissionSuccess: true,
    );

    final req = OutpassSubmissionRequest(
      appliedDateIso: home ? state.multiDepDateIso : state.appliedDateIso,
      returnDateIso: home ? state.multiRetDateIso : null,
      outTime: OutpassEngine.formatTime24h(home ? state.multiDepTime : state.hourlyOutTime),
      inTime: OutpassEngine.formatTime24h(home ? state.multiRetTime : state.hourlyInTime),
      reason: home ? state.multiReason.trim() : state.hourlyReason.trim(),
      meals: state.hourlyMeals,
      submissionKey: submissionKey,
    );

    try {
      final res = await _ref.read(outpassRepositoryProvider).submitHourlyOutpass(req);
      if (!mounted) return false;
      if (!res.submitted || !res.upstreamVerified) {
        state = state.copyWith(
          submitting: false,
          submitError: 'Check request history before submitting again.',
          submitUncertain: true,
        );
        return false;
      }

      final sid = _ref.read(authControllerProvider).activeStudentId;
      if (sid.isNotEmpty) {
        _ref.read(sessionCacheProvider).invalidatePrefix(sid, 'outpass:');
      }

      state = state.copyWith(
        submitting: false,
        submissionSuccess: res,
        multiReason: home ? '' : null,
        hourlyOutTime: home ? null : '',
        hourlyInTime: home ? null : '',
        hourlyReason: home ? null : '',
        clearSubmitError: true,
        submitUncertain: false,
      );
      await refreshAll(forceRefresh: true, targetDateIso: req.appliedDateIso);
      return true;
    } on ApiException catch (e) {
      if (!mounted) return false;
      if (e.triggersLogout) {
        await _ref.read(authControllerProvider.notifier).handleSessionExpired(e.message);
        if (mounted) {
          state = state.copyWith(submitting: false, submitError: e.message);
        }
        return false;
      }
      if (e.code == 'OUTPASS_SUBMIT_UNVERIFIED') {
        state = state.copyWith(
          submitting: false,
          portalOnly: true,
          submitUncertain: false,
          submitError: 'The ERP form changed. Review your draft and continue on KL ERP.',
        );
        return false;
      }
      final uncertain = e.isConnectivityIssue ||
          (e.statusCode ?? 0) >= 500 ||
          e.code == 'OUTPASS_SUBMIT_TIMEOUT' ||
          e.code == 'OUTPASS_SUBMIT_NETWORK_ERROR' ||
          e.code == 'OUTPASS_UNCERTAIN_SUBMISSION';
      state = state.copyWith(
        submitting: false,
        submitError: e.message,
        submitUncertain: uncertain,
      );
      return false;
    } catch (e) {
      if (!mounted) return false;
      state = state.copyWith(
        submitting: false,
        submitError: 'Check request history before submitting again.',
        submitUncertain: true,
      );
      return false;
    }
  }

  void openDetails(OutpassRequest req) {
    state = state.copyWith(subView: OutpassSubView.details, selectedRequest: req);
  }

  void setStatusFilter(OutpassApprovalStatus? status) {
    state = state.copyWith(
      statusFilter: status,
      clearStatusFilter: status == null,
    );
  }

  void setCategoryFilter(OutpassCategory? cat) {
    state = state.copyWith(
      categoryFilter: cat,
      clearCategoryFilter: cat == null,
    );
  }

  void setSearch(String value) => state = state.copyWith(search: value);
  void setDateRange(String fromIso, String toIso) =>
      state = state.copyWith(dateFromIso: fromIso, dateToIso: toIso);
  void toggleSort() => state = state.copyWith(newestFirst: !state.newestFirst);

  void setHourlyDate(String dateIso) {
    state = state.copyWith(
      appliedDateIso: dateIso,
      hourlyOutTime: '',
      hourlyInTime: '',
    );
    checkEligibility(dateIso: dateIso);
  }

  void setHourlyOutTime(String val) => state = state.copyWith(
        hourlyOutTime: val,
        hourlyInTime: '',
      );
  void setHourlyInTime(String val) => state = state.copyWith(hourlyInTime: val);
  void setHourlyReason(String val) => state = state.copyWith(hourlyReason: val);
  void setHourlyMeals(OutpassMealPreferences meals) =>
      state = state.copyWith(hourlyMeals: meals);

  void setMultiDepDate(String dateIso) {
    final ret = state.multiRetDateIso.compareTo(dateIso) < 0
        ? dateIso
        : state.multiRetDateIso;
    state = state.copyWith(multiDepDateIso: dateIso, multiRetDateIso: ret);
    checkEligibility(dateIso: dateIso);
  }

  void setMultiDepTime(String val) => state = state.copyWith(multiDepTime: val);
  void setMultiRetDate(String dateIso) => state = state.copyWith(multiRetDateIso: dateIso);
  void setMultiRetTime(String val) => state = state.copyWith(multiRetTime: val);
  void setMultiReason(String val) => state = state.copyWith(multiReason: val);
}

final outpassControllerProvider =
    StateNotifierProvider<OutpassController, OutpassState>((ref) {
  ref.watch(authControllerProvider.select((s) => s.activeStudentId));
  return OutpassController(ref,
      outpassEnabled: ref.watch(remoteFeatureFlagsProvider.select((f) => f.hostelOutpass)));
});
