import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../network/api_client.dart';
import '../network/session_cache.dart';
import '../storage/app_database.dart';
import '../storage/biometric_gate.dart';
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

final appDatabaseProvider = Provider<AppDatabase>((ref) {
  final db = AppDatabase();
  ref.onDispose(() => db.close());
  return db;
});

final biometricGateProvider = Provider<BiometricGate>((ref) {
  return BiometricGate();
});
