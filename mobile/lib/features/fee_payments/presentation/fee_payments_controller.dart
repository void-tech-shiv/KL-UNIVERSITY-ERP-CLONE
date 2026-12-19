import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/providers/core_providers.dart';
import '../../auth/presentation/auth_controller.dart';
import '../../settings/presentation/settings_controller.dart';
import '../../timetable/presentation/timetable_controller.dart';
import '../data/fee_payments_repository.dart';
import '../domain/fee_structure_models.dart';
import '../domain/payments_models.dart';

final feePaymentsRepositoryProvider = Provider<FeePaymentsRepository>((ref) {
  return FeePaymentsRepository(
    ref.watch(apiClientProvider),
    ref.watch(cachedLoaderProvider),
  );
});

class FeePaymentsState {
  const FeePaymentsState({
    this.loadingHistory = false,
    this.loadingStructure = false,
    this.history,
    this.structure,
    this.historyError,
    this.structureError,
    this.hideAmounts = false,
    this.search = '',
    this.statusFilter = 'all',
    this.yearFilter = 'ALL',
    this.semesterFilter = 'ALL',
  });

  final bool loadingHistory;
  final bool loadingStructure;
  final PaymentsReport? history;
  final FeeStructureReport? structure;
  final Object? historyError;
  final Object? structureError;
  final bool hideAmounts;
  final String search;
  final String statusFilter;
  final String yearFilter;
  final String semesterFilter;

  FeePaymentsState copyWith({
    bool? loadingHistory,
    bool? loadingStructure,
    PaymentsReport? history,
    FeeStructureReport? structure,
    Object? historyError,
    Object? structureError,
    bool clearHistoryError = false,
    bool clearStructureError = false,
    bool? hideAmounts,
    String? search,
    String? statusFilter,
    String? yearFilter,
    String? semesterFilter,
  }) {
    return FeePaymentsState(
      loadingHistory: loadingHistory ?? this.loadingHistory,
      loadingStructure: loadingStructure ?? this.loadingStructure,
      history: history ?? this.history,
      structure: structure ?? this.structure,
      historyError: clearHistoryError ? null : (historyError ?? this.historyError),
      structureError:
          clearStructureError ? null : (structureError ?? this.structureError),
      hideAmounts: hideAmounts ?? this.hideAmounts,
      search: search ?? this.search,
      statusFilter: statusFilter ?? this.statusFilter,
      yearFilter: yearFilter ?? this.yearFilter,
      semesterFilter: semesterFilter ?? this.semesterFilter,
    );
  }
}

class FeePaymentsController extends StateNotifier<FeePaymentsState> {
  FeePaymentsController(this._ref) : super(const FeePaymentsState());
  final Ref _ref;

  Future<void> loadHistory({bool forceRefresh = false}) async {
    if (!forceRefresh && state.history != null) return;
    state = state.copyWith(loadingHistory: true, clearHistoryError: true);
    try {
      final preferredYear = _ref.read(settingsControllerProvider).currentYear;
      final res = await _ref
          .read(feePaymentsRepositoryProvider)
          .fetchPaymentHistory(
            preferredYear: preferredYear,
            forceRefresh: forceRefresh,
          );
      if (!mounted) return;
      state = state.copyWith(loadingHistory: false, history: res.value);
    } catch (e) {
      if (!mounted) return;
      state = state.copyWith(loadingHistory: false, historyError: e);
    }
  }

  /// Lazy-loaded only when the user opens the Fee Structure tab.
  /// Network/503 failures keep Payment History working and show an inline Retry state.
  Future<void> loadFeeStructure({bool forceRefresh = false}) async {
    if (!forceRefresh && state.structure != null) return;
    state = state.copyWith(loadingStructure: true, clearStructureError: true);
    try {
      final res = await _ref
          .read(feePaymentsRepositoryProvider)
          .fetchFeeStructure(forceRefresh: forceRefresh);
      if (!mounted) return;
      state = state.copyWith(loadingStructure: false, structure: res.value);
    } catch (e) {
      if (!mounted) return;
      state = state.copyWith(loadingStructure: false, structureError: e);
    }
  }

  void toggleHideAmounts() =>
      state = state.copyWith(hideAmounts: !state.hideAmounts);
  void setSearch(String v) => state = state.copyWith(search: v);
  void setStatusFilter(String v) => state = state.copyWith(statusFilter: v);
  void setYearFilter(String v) => state = state.copyWith(yearFilter: v);
  void setSemesterFilter(String v) => state = state.copyWith(semesterFilter: v);
}

final feePaymentsControllerProvider =
    StateNotifierProvider<FeePaymentsController, FeePaymentsState>((ref) {
  ref.watch(authControllerProvider.select((s) => s.activeStudentId));
  return FeePaymentsController(ref);
});
