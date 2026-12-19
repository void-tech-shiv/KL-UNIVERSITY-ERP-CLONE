import '../../../core/config/feature_flags.dart';
import '../../../core/network/api_client.dart';

class CloudSettingsConflictException implements Exception {
  const CloudSettingsConflictException(this.serverSettings);
  final Map<String, dynamic> serverSettings;
}

class PublicAdModel {
  const PublicAdModel({
    required this.id,
    required this.title,
    required this.description,
    required this.imageUrl,
    required this.destinationUrl,
    required this.placement,
    required this.platform,
    required this.priority,
  });

  final String id;
  final String title;
  final String description;
  final String imageUrl;
  final String destinationUrl;
  final String placement;
  final String platform;
  final int priority;

  factory PublicAdModel.fromJson(Map<String, dynamic> json) => PublicAdModel(
        id: json['id']?.toString() ?? '',
        title: json['title']?.toString() ?? '',
        description: json['description']?.toString() ?? '',
        imageUrl: json['imageUrl']?.toString() ?? '',
        destinationUrl: json['destinationUrl']?.toString() ?? '',
        placement: json['placement']?.toString() ?? 'mobile_dashboard',
        platform: json['platform']?.toString() ?? 'android',
        priority: (json['priority'] as num?)?.toInt() ?? 0,
      );
}

class ServerAnnouncementModel {
  const ServerAnnouncementModel({
    required this.id,
    required this.title,
    required this.message,
    required this.category,
    required this.priority,
    required this.scheduledAt,
    required this.createdAt,
    required this.read,
  });

  final String id;
  final String title;
  final String message;
  final String category;
  final String priority;
  final int scheduledAt;
  final int createdAt;
  final bool read;

  factory ServerAnnouncementModel.fromJson(Map<String, dynamic> json) =>
      ServerAnnouncementModel(
        id: json['id']?.toString() ?? '',
        title: json['title']?.toString() ?? '',
        message: json['message']?.toString() ?? '',
        category: json['category']?.toString() ?? 'service_announcement',
        priority: json['priority']?.toString() ?? 'normal',
        scheduledAt: (json['scheduledAt'] as num?)?.toInt() ?? 0,
        createdAt: (json['createdAt'] as num?)?.toInt() ?? 0,
        read: json['read'] == true,
      );
}

class CloudV8Repository {
  CloudV8Repository(this._api);

  final AttendlyApiClient _api;

  RemoteFeatureFlags? _cachedFlags;
  int _flagsCachedAtMs = 0;

  Future<RemoteFeatureFlags> fetchFeatureFlags({bool forceRefresh = false}) async {
    final now = DateTime.now().millisecondsSinceEpoch;
    if (!forceRefresh && _cachedFlags != null && (now - _flagsCachedAtMs) < 30000) {
      return _cachedFlags!;
    }
    try {
      final json = await _api.getJson('/api/feature-flags');
      final parsed = RemoteFeatureFlags.fromApiJson(json);
      _cachedFlags = parsed;
      _flagsCachedAtMs = now;
      return parsed;
    } catch (_) {
      return _cachedFlags ?? const RemoteFeatureFlags();
    }
  }

  Future<({bool disabled, bool exists, Map<String, dynamic>? settings})>
      fetchCloudPreferences() async {
    try {
      final json = await _api.getJson('/api/preferences');
      return (
        disabled: json['disabled'] == true,
        exists: json['exists'] == true,
        settings: json['settings'] is Map<String, dynamic>
            ? json['settings'] as Map<String, dynamic>
            : null,
      );
    } on ApiException catch (e) {
      if (e.statusCode == 503) {
        return (disabled: true, exists: false, settings: null);
      }
      rethrow;
    }
  }

  Future<Map<String, dynamic>> patchCloudPreferences(
    Map<String, dynamic> payload,
  ) async {
    final res = await _api.patchJsonWithConflict(
      '/api/preferences',
      body: payload,
    );
    if (res.statusCode == 409) {
      final serverSettings = res.body['serverSettings'];
      if (serverSettings is Map<String, dynamic>) {
        throw CloudSettingsConflictException(serverSettings);
      }
      if (serverSettings is Map) {
        throw CloudSettingsConflictException(
          Map<String, dynamic>.from(serverSettings),
        );
      }
    }
    if (res.body['settings'] is Map<String, dynamic>) {
      return res.body['settings'] as Map<String, dynamic>;
    }
    throw const ApiException(
      kind: ApiErrorKind.invalidResponse,
      message: 'Invalid cloud preferences response.',
    );
  }

  Future<bool> deleteCloudPreferences() async {
    try {
      await _api.deleteJson('/api/preferences');
      return true;
    } catch (_) {
      return false;
    }
  }

  Future<List<PublicAdModel>> fetchAndroidAds() async {
    try {
      final json = await _api.getJson(
        '/api/ads',
        queryParameters: {'platform': 'android'},
      );
      if (json['enabled'] != true || json['ads'] is! List) return const [];
      return (json['ads'] as List)
          .whereType<Map<String, dynamic>>()
          .map(PublicAdModel.fromJson)
          .where((ad) =>
              ad.title.isNotEmpty && ad.destinationUrl.startsWith('https://'))
          .toList(growable: false);
    } catch (_) {
      return const [];
    }
  }

  Future<void> trackAdEvent(String type) async {
    try {
      await _api.postJson(
        '/api/ads/track',
        body: {'type': type, 'platform': 'android'},
      );
    } catch (_) {}
  }

  Future<List<ServerAnnouncementModel>> fetchNotifications() async {
    try {
      final json = await _api.getJson(
        '/api/notifications',
        queryParameters: {'platform': 'android'},
      );
      if (json['enabled'] != true || json['notifications'] is! List) {
        return const [];
      }
      return (json['notifications'] as List)
          .whereType<Map<String, dynamic>>()
          .map(ServerAnnouncementModel.fromJson)
          .where((n) => n.id.isNotEmpty)
          .toList(growable: false);
    } catch (_) {
      return const [];
    }
  }

  Future<void> markNotificationRead(String notificationId) async {
    try {
      await _api.postJson(
        '/api/notifications/read',
        body: {'notificationId': notificationId},
      );
    } catch (_) {}
  }

  Future<void> markAllNotificationsRead() async {
    try {
      await _api.postJson(
        '/api/notifications/read-all',
        body: {'platform': 'android'},
      );
    } catch (_) {}
  }

  Future<({bool registered, bool fcmConfigured, String deliveryStatus})>
      registerDevice({
    required String deviceId,
    required String appVersion,
    required bool pushConsent,
    String pushToken = '',
  }) async {
    try {
      final json = await _api.postJson(
        '/api/devices/register',
        body: {
          'deviceId': deviceId,
          'platform': 'android',
          'appVersion': appVersion,
          'pushConsent': pushConsent,
          if (pushConsent && pushToken.isNotEmpty) 'pushToken': pushToken,
        },
      );
      return (
        registered: json['registered'] == true,
        fcmConfigured: json['fcmConfigured'] == true,
        deliveryStatus: json['pushDeliveryStatus']?.toString() ?? 'pending',
      );
    } catch (_) {
      return (registered: false, fcmConfigured: false, deliveryStatus: 'pending');
    }
  }

  Future<void> unregisterCurrentDevice({String? deviceId}) async {
    try {
      await _api.deleteJson(
        '/api/devices/current',
        queryParameters: deviceId != null ? {'deviceId': deviceId} : null,
      );
    } catch (_) {}
  }
}
