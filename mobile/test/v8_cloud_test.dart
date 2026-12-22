import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:drift/drift.dart' show driftRuntimeOptions;
import 'package:drift/native.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:klattendly/core/config/feature_flags.dart';
import 'package:klattendly/core/network/api_client.dart';
import 'package:klattendly/core/providers/core_providers.dart';
import 'package:klattendly/core/storage/app_database.dart';
import 'package:klattendly/core/storage/secure_store.dart';
import 'package:klattendly/features/auth/domain/auth_models.dart';
import 'package:klattendly/features/auth/presentation/auth_controller.dart';
import 'package:klattendly/features/cloud_sync/presentation/cloud_v8_providers.dart';
import 'package:klattendly/features/notifications/data/push_token_service.dart';
import 'package:klattendly/features/notifications/domain/notification_models.dart';
import 'package:klattendly/features/notifications/presentation/notifications_controller.dart';
import 'package:klattendly/features/settings/presentation/settings_controller.dart';

class _V8MockAdapter implements HttpClientAdapter {
  _V8MockAdapter(this.handler);
  final Future<ResponseBody> Function(RequestOptions options) handler;

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) =>
      handler(options);

  @override
  void close({bool force = false}) {}
}

class _V8AuthController extends StateNotifier<AuthSession> implements AuthController {
  _V8AuthController(String studentId)
      : super(AuthSession.authenticated(studentId: studentId, csrfToken: 'csrf-v8-1'));

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

void main() {
  ResponseBody jsonResp(Object data, [int status = 200]) => ResponseBody.fromString(
        jsonEncode(data),
        status,
        headers: {
          Headers.contentTypeHeader: [Headers.jsonContentType],
        },
      );

  ProviderContainer makeContainer(_V8MockAdapter adapter, String studentId) {
    TestWidgetsFlutterBinding.ensureInitialized();
    driftRuntimeOptions.dontWarnAboutMultipleDatabases = true;
    final store = SecureStore(backend: InMemorySecureStorageBackend());
    final db = AppDatabase(NativeDatabase.memory());
    addTearDown(() => db.close());
    final api = AttendlyApiClient(
      baseUrl: 'https://klattendly.codedev.co.in',
      adapter: adapter,
    )..setCsrfToken('csrf-v8-1');

    return ProviderContainer(
      overrides: [
        apiClientProvider.overrideWithValue(api),
        appDatabaseProvider.overrideWithValue(db),
        secureStoreProvider.overrideWithValue(store),
        authControllerProvider.overrideWith((ref) => _V8AuthController(studentId)),
      ],
    );
  }

  group('V8 Cloud Preferences, Feature Flags, Ads, Announcements & Push Registration', () {
    test('hydrates cloud preferences, resolves 409 conflicts safely, and preserves local security settings', () async {
      var patchCalls = 0;
      final adapter = _V8MockAdapter((opts) async {
        if (opts.path == '/api/feature-flags') {
          return jsonResp({
            'configured': true,
            'flags': {
              'hostel_outpass': false,
              'attendance_register': true,
              'internal_marks_beta': true,
              'course_handouts': true,
              'advertisements': false,
              'admin_announcements': true,
              'cloud_settings_sync': true,
              'maintenance_mode': true,
            },
            'maintenanceMessage': 'Planned D1 maintenance.',
          });
        }
        if (opts.path == '/api/preferences' && opts.method == 'GET') {
          return jsonResp({
            'disabled': false,
            'exists': true,
            'settings': {
              'nickname': 'CloudNick',
              'theme': 'dark',
              'attendanceTarget': 88,
              'academicSessionMode': 'manual',
              'selectedAcademicYear': '2026-2027',
              'selectedSemester': 'Even Sem',
              'programmePreference': 'btech_y2_reg',
              'showCgpa': true,
              'settingsVersion': 3,
              'notificationPreferences': {
                'adminAnnouncements': true,
                'classReminderMinutes': 15,
              },
            },
          });
        }
        if (opts.path == '/api/preferences' && opts.method == 'PATCH') {
          patchCalls++;
          // Simulate 409 Conflict from newer version on another device
          return jsonResp(
            {
              'conflict': true,
              'code': 'SETTINGS_VERSION_CONFLICT',
              'serverSettings': {
                'nickname': 'NewerWebNick',
                'theme': 'light',
                'attendanceTarget': 92,
                'academicSessionMode': 'auto',
                'selectedAcademicYear': '',
                'selectedSemester': '',
                'programmePreference': '',
                'showCgpa': false,
                'settingsVersion': 4,
              },
            },
            409,
          );
        }
        if (opts.path == '/api/preferences' && opts.method == 'DELETE') {
          return jsonResp({'ok': true, 'deleted': true});
        }
        return jsonResp({'error': 'Not found'}, 404);
      });

      final container = makeContainer(adapter, '2400030199');
      addTearDown(container.dispose);

      // Keep local security/performance settings non-default before cloud sync
      final settingsCtrl = container.read(settingsControllerProvider.notifier);
      await settingsCtrl.updatePrefs(const StudentPrefs(
        offlineLockEnabled: true,
        performanceMode: 'high',
      ));

      await settingsCtrl.syncFromCloud();
      final afterSync = container.read(settingsControllerProvider);
      expect(afterSync.nickname, 'CloudNick');
      expect(afterSync.themeMode, 'dark');
      expect(afterSync.targetAttendance, 88.0);
      expect(afterSync.showCgpa, true);
      // Device-specific biometric & display refresh rate MUST remain untouched
      expect(afterSync.offlineLockEnabled, true);
      expect(afterSync.performanceMode, 'high');
      expect(container.read(cloudSettingsVersionProvider), 3);

      // Check maintenance & V9 feature flags from remote config
      final flags = container.read(remoteFeatureFlagsProvider);
      expect(flags.hostelOutpass, false);
      expect(flags.attendanceRegister, true);
      expect(flags.internalMarksBeta, true);
      expect(flags.courseHandouts, true);
      expect(flags.maintenanceMode, true);
      expect(flags.maintenanceMessage, 'Planned D1 maintenance.');

      // 409 conflict adopts newer cloud version cleanly
      await settingsCtrl.pushNowToCloud();
      expect(patchCalls, 1);
      expect(container.read(settingsControllerProvider).nickname, 'NewerWebNick');
      expect(container.read(cloudSettingsVersionProvider), 4);
      expect(container.read(cloudConflictNoticeProvider), contains('v4'));

      // Delete cloud synced copy resets version to 1 cleanly
      final deleted = await settingsCtrl.deleteCloudSyncedPreferences();
      expect(deleted, true);
      expect(container.read(cloudSettingsVersionProvider), 1);
    });

    test('syncs admin announcements distinctly, marks read on server, filters HTTPS ads, and cleans up device registration on logout', () async {
      var readCalledId = '';
      var unregistered = false;
      final adapter = _V8MockAdapter((opts) async {
        if (opts.path == '/api/notifications' && opts.method == 'GET') {
          return jsonResp({
            'enabled': true,
            'notifications': [
              {
                'id': 'ntf_admin_1',
                'title': 'Service Upgrade Notice',
                'message': 'Beta 1.2.0 adds cloud settings sync.',
                'category': 'service_announcement',
                'priority': 'high',
                'scheduledAt': DateTime.now().millisecondsSinceEpoch - 5000,
                'createdAt': DateTime.now().millisecondsSinceEpoch - 5000,
                'read': false,
              },
            ],
          });
        }
        if (opts.path == '/api/notifications/read') {
          readCalledId = (opts.data as Map)['notificationId']?.toString() ?? '';
          return jsonResp({'ok': true, 'marked': true});
        }
        if (opts.path == '/api/ads') {
          return jsonResp({
            'enabled': true,
            'ads': [
              {
                'id': 'ad_safe',
                'title': 'Campus Hackathon',
                'description': 'Register before Friday.',
                'imageUrl': '',
                'destinationUrl': 'https://events.kluniversity.in/hack',
                'placement': 'mobile_dashboard',
                'platform': 'android',
                'priority': 10,
              },
              {
                'id': 'ad_bad_http',
                'title': 'Blocked Insecure',
                'description': 'Should be dropped.',
                'imageUrl': '',
                'destinationUrl': 'http://insecure.example/x',
                'placement': 'mobile_dashboard',
                'platform': 'android',
                'priority': 99,
              },
            ],
          });
        }
        if (opts.path == '/api/devices/register') {
          return jsonResp({
            'registered': true,
            'fcmConfigured': false,
            'pushDeliveryStatus': 'pending',
          });
        }
        if (opts.path == '/api/devices/current' && opts.method == 'DELETE') {
          unregistered = true;
          return jsonResp({'ok': true, 'removed': true});
        }
        return jsonResp({'error': 'Not found'}, 404);
      });

      final container = makeContainer(adapter, '2400030199');
      addTearDown(container.dispose);

      // Announcements sync + read propagation
      final notifCtrl = container.read(notificationsControllerProvider.notifier);
      await notifCtrl.syncCloudAnnouncements();
      final items = container.read(notificationsControllerProvider).items;
      expect(items.any((i) => i.id == 'cloud:ntf_admin_1'), true);
      expect(
        items.firstWhere((i) => i.id == 'cloud:ntf_admin_1').category,
        NotificationCategory.adminAnnouncement,
      );

      await notifCtrl.markRead('cloud:ntf_admin_1');
      expect(readCalledId, 'ntf_admin_1');
      expect(
        container
            .read(notificationsControllerProvider)
            .items
            .firstWhere((i) => i.id == 'cloud:ntf_admin_1')
            .isRead,
        true,
      );

      // Ads filter only HTTPS URLs
      final ads = await container.read(cloudV8RepositoryProvider).fetchAndroidAds();
      expect(ads.length, 1);
      expect(ads.first.id, 'ad_safe');

      // Device push registration clearly reports Pending FCM configuration when server FCM is absent
      final pushRes = await container.read(pushTokenServiceProvider).syncDeviceRegistration(
            studentId: '2400030199',
            pushConsent: true,
            appVersion: '1.2.0-beta',
          );
      expect(pushRes.registered, true);
      expect(pushRes.fcmAvailable, false);
      expect(pushRes.deliveryLabel, 'Pending FCM configuration');

      await container.read(pushTokenServiceProvider).clearCurrentDeviceOnLogout();
      expect(unregistered, true);

      // Default remote feature flags stay conservative offline
      const offlineFlags = RemoteFeatureFlags();
      expect(offlineFlags.hostelOutpass, false);
      expect(offlineFlags.advertisements, false);
    });
  });
}
