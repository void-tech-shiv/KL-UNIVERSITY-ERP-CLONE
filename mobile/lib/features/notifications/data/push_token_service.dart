import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/providers/core_providers.dart';
import '../../cloud_sync/presentation/cloud_v8_providers.dart';

class PushRegistrationStatus {
  const PushRegistrationStatus({
    this.fcmAvailable = false,
    this.consentGranted = false,
    this.registered = false,
    this.deliveryLabel = 'Pending FCM configuration',
  });

  final bool fcmAvailable;
  final bool consentGranted;
  final bool registered;
  final String deliveryLabel;
}

class PushTokenService {
  PushTokenService(this._ref);

  final Ref _ref;
  static const _channel = MethodChannel('in.voidtech.attendly/push');

  Future<({bool fcmAvailable, String token})> readNativeFcmStatus() async {
    try {
      final res = await _channel.invokeMapMethod<String, dynamic>('getPushStatus');
      return (
        fcmAvailable: res?['fcmAvailable'] == true,
        token: res?['token']?.toString() ?? '',
      );
    } catch (_) {
      return (fcmAvailable: false, token: '');
    }
  }

  Future<PushRegistrationStatus> syncDeviceRegistration({
    required String studentId,
    required bool pushConsent,
    required String appVersion,
  }) async {
    if (studentId.isEmpty) return const PushRegistrationStatus();
    final native = await readNativeFcmStatus();
    final deviceId = await _ref.read(secureStoreProvider).readOrCreateDeviceId();

    final repo = _ref.read(cloudV8RepositoryProvider);
    final res = await repo.registerDevice(
      deviceId: deviceId,
      appVersion: appVersion,
      pushConsent: pushConsent,
      pushToken: native.token,
    );

    final label = !pushConsent
        ? 'Push opt-in disabled'
        : (res.fcmConfigured && native.fcmAvailable
            ? 'Active (FCM Ready)'
            : 'Pending FCM configuration');

    return PushRegistrationStatus(
      fcmAvailable: native.fcmAvailable && res.fcmConfigured,
      consentGranted: pushConsent,
      registered: res.registered,
      deliveryLabel: label,
    );
  }

  Future<void> clearCurrentDeviceOnLogout() async {
    final deviceId = await _ref.read(secureStoreProvider).readOrCreateDeviceId();
    await _ref.read(cloudV8RepositoryProvider).unregisterCurrentDevice(deviceId: deviceId);
  }
}

final pushTokenServiceProvider = Provider<PushTokenService>((ref) {
  return PushTokenService(ref);
});

final pushStatusProvider = StateProvider<PushRegistrationStatus>(
  (ref) => const PushRegistrationStatus(),
);
