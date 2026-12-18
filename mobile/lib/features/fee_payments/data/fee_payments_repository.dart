import 'dart:typed_data';

import 'package:dio/dio.dart';

import '../../../core/network/api_client.dart';
import '../../../core/network/cached_repository_mixin.dart';
import '../../../core/network/session_cache.dart';
import '../domain/fee_structure_models.dart';
import '../domain/payments_models.dart';

/// Session-memory-only fee repository: NEVER persists financial records to SQLite or disk.
class FeePaymentsRepository {
  FeePaymentsRepository(this._api, this._loader);

  final AttendlyApiClient _api;
  final CachedErpLoader _loader;

  Future<SyncedData<PaymentsReport>> fetchPaymentHistory({
    String preferredYear = '',
    bool forceRefresh = false,
    CancelToken? cancelToken,
  }) {
    return _loader.load<PaymentsReport>(
      module: CacheModule.feePayments,
      cacheKey: 'payments:history',
      forceRefresh: forceRefresh,
      cancelToken: cancelToken,
      fetchRemoteJson: (token) => _api.getJson(
        '/api/erp/payments',
        queryParameters: {
          if (preferredYear.isNotEmpty) 'preferredYear': preferredYear,
        },
        cancelToken: token,
      ),
      parse: PaymentsReport.fromJson,
    );
  }

  Future<SyncedData<FeeStructureReport>> fetchFeeStructure({
    bool forceRefresh = false,
    CancelToken? cancelToken,
  }) {
    return _loader.load<FeeStructureReport>(
      module: CacheModule.feeStructure,
      cacheKey: 'payments:fee-structure',
      forceRefresh: forceRefresh,
      cancelToken: cancelToken,
      fetchRemoteJson: (token) =>
          _api.getJson('/api/erp/fee-structure', cancelToken: token),
      parse: FeeStructureReport.fromJson,
    );
  }

  Future<({String title, List<PaymentDetailEntry> entries})> fetchDetails(
    String actionToken,
  ) async {
    final json = await _api.getJson(
      '/api/erp/payments/details',
      queryParameters: {'token': actionToken},
      maxRetries: 1,
    );
    return (
      title: json['title']?.toString() ?? 'Order Details',
      entries: (json['entries'] as List? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(PaymentDetailEntry.fromJson)
          .toList(),
    );
  }

  Future<({String statusLabel, List<PaymentDetailEntry> entries})> fetchLiveStatus(
    String actionToken,
  ) async {
    final json = await _api.getJson(
      '/api/erp/payments/status',
      queryParameters: {'token': actionToken},
      maxRetries: 1,
    );
    return (
      statusLabel: json['statusLabel']?.toString() ?? 'Unknown',
      entries: (json['entries'] as List? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(PaymentDetailEntry.fromJson)
          .toList(),
    );
  }

  Future<Uint8List> downloadReceiptBytes(String actionToken) {
    return _api.getBytes(
      '/api/erp/payments/receipt',
      queryParameters: {'token': actionToken},
    );
  }
}
