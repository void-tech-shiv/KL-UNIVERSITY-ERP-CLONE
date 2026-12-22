import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'core/router/app_router.dart';
import 'core/theme/app_theme.dart';
import 'features/academic_session/presentation/academic_session_controller.dart';
import 'features/auth/presentation/auth_controller.dart';
import 'features/settings/presentation/settings_controller.dart';

class KLAttendlyApp extends ConsumerStatefulWidget {
  const KLAttendlyApp({super.key});

  @override
  ConsumerState<KLAttendlyApp> createState() => _KLAttendlyAppState();
}

class _KLAttendlyAppState extends ConsumerState<KLAttendlyApp>
    with WidgetsBindingObserver {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    Future.microtask(() {
      ref.read(authControllerProvider.notifier).initialize();
      ref.read(updateControllerProvider.notifier).checkOnStartupOnce();
    });
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      ref.read(academicSessionProvider.notifier).recalculate();
      ref.read(updateControllerProvider.notifier).checkOnStartupOnce();
    }
  }

  @override
  Widget build(BuildContext context) {
    final router = ref.watch(appRouterProvider);
    final themeMode = ref.watch(effectiveThemeModeProvider);

    return MaterialApp.router(
      title: 'KLAttendly',
      debugShowCheckedModeBanner: false,
      theme: AppTheme.light(),
      darkTheme: AppTheme.dark(),
      themeMode: themeMode,
      routerConfig: router,
    );
  }
}
