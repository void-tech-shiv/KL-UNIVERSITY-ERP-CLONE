import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../network/api_client.dart';
import '../network/session_cache.dart';
import '../storage/app_database.dart';
import '../storage/biometric_gate.dart';
import '../storage/offline_cipher.dart';
import '../storage/secure_store.dart';

final apiClientProvider = Provider<AttendlyApiClient>((ref) {
  return AttendlyApiClient();
});

final sessionCacheProvider = Provider<SessionMemoryCache>((ref) {
  return SessionMemoryCache();
});

final secureStoreProvider = Provider<SecureStore>((ref) {
  return SecureStore();
});

final offlineCipherProvider = Provider<OfflineCipher>((ref) {
  return OfflineCipher(ref.watch(secureStoreProvider));
});

final appDatabaseProvider = Provider<AppDatabase>((ref) {
  final db = AppDatabase(null, ref.watch(offlineCipherProvider));
  ref.onDispose(() => db.close());
  return db;
});

final biometricGateProvider = Provider<BiometricGate>((ref) {
  return BiometricGate();
});
