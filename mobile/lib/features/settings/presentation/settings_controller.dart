import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/providers/core_providers.dart';
import '../../../core/storage/secure_store.dart';
import '../../auth/presentation/auth_controller.dart';
import '../data/update_repository.dart';
import '../domain/update_models.dart';

final themeOverrideProvider = StateProvider<ThemeMode?>((ref) => null);

final updateRepositoryProvider = Provider<UpdateRepository>((ref) {
  return UpdateRepository(ref.watch(apiClientProvider));
});

class SettingsController extends StateNotifier<StudentPrefs> {
  SettingsController(this._ref) : super(const StudentPrefs()) {
    _loadForCurrentStudent();
  }

  final Ref _ref;
  static const _displayChannel = MethodChannel('in.voidtech.attendly/display');

  String get _studentId => _ref.read(authControllerProvider).activeStudentId;

  Future<void> reload() => _loadForCurrentStudent();

  Future<void> _loadForCurrentStudent() async {
    final id = _studentId;
    if (id.isEmpty) {
      state = const StudentPrefs();
      return;
    }
    final loaded = await _ref.read(secureStoreProvider).readPrefs(id);
    state = loaded;
    await _applyPerformanceMode(loaded.performanceMode);
  }

  Future<void> updatePrefs(StudentPrefs next) async {
    state = next;
    final id = _studentId;
    if (id.isNotEmpty) {
      await _ref.read(secureStoreProvider).writePrefs(id, next);
    }
    await _applyPerformanceMode(next.performanceMode);
  }

  Future<void> _applyPerformanceMode(String mode) async {
    try {
      await _displayChannel.invokeMethod('setPerformanceMode', {'mode': mode});
    } catch (_) {
      // Platform channel unavailable during widget tests.
    }
  }
}

final settingsControllerProvider =
    StateNotifierProvider<SettingsController, StudentPrefs>((ref) {
  ref.watch(authControllerProvider.select((s) => s.activeStudentId));
  return SettingsController(ref);
});

final effectiveThemeModeProvider = Provider<ThemeMode>((ref) {
  final override = ref.watch(themeOverrideProvider);
  if (override != null) return override;
  final mode = ref.watch(settingsControllerProvider.select((s) => s.themeMode));
  return switch (mode) {
    'light' => ThemeMode.light,
    'dark' => ThemeMode.dark,
    _ => ThemeMode.system,
  };
});

class UpdateController extends StateNotifier<AppUpdateEvaluation?> {
  UpdateController(this._ref) : super(null);
  final Ref _ref;
  bool _checking = false;

  bool get isChecking => _checking;

  Future<void> check() async {
    if (_checking) return;
    _checking = true;
    final repo = _ref.read(updateRepositoryProvider);
    final pkg = await repo.readInstalledPackage();
    state = AppUpdateEvaluation(
      state: UpdateCheckState.checking,
      statusText: 'Checking for updates...',
      installedVersionName: pkg.versionName,
      installedVersionCode: pkg.versionCode,
    );
    final result = await repo.checkForUpdates();
    _checking = false;
    state = result;
  }
}

final updateControllerProvider =
    StateNotifierProvider<UpdateController, AppUpdateEvaluation?>((ref) {
  return UpdateController(ref);
});
