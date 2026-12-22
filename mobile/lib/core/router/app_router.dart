import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../config/feature_flags.dart';
import '../../features/auth/domain/auth_models.dart';
import '../../features/auth/presentation/auth_controller.dart';
import '../../features/auth/presentation/login_screen.dart';
import '../../features/auth/presentation/splash_screen.dart';
import '../../features/cloud_sync/presentation/cloud_v8_providers.dart';
import '../../features/workspace/presentation/workspace_shell.dart';

class _RouterRefreshNotifier extends ChangeNotifier {
  _RouterRefreshNotifier(this.ref) {
    ref.listen<RemoteFeatureFlags>(remoteFeatureFlagsProvider, (_, _) {
      notifyListeners();
    });
    ref.listen<AuthSession>(authControllerProvider, (_, _) {
      notifyListeners();
    });
  }
  final Ref ref;
}

final appRouterProvider = Provider<GoRouter>((ref) {
  final refreshNotifier = _RouterRefreshNotifier(ref);
  ref.onDispose(refreshNotifier.dispose);

  return GoRouter(
    initialLocation: '/splash',
    refreshListenable: refreshNotifier,
    redirect: (context, state) {
      final session = ref.read(authControllerProvider);
      final loc = state.matchedLocation;

      if (session.isInitializing || session.hasRecoverableError) {
        return loc == '/splash' ? null : '/splash';
      }

      if (!session.canEnterWorkspace) {
        return loc == '/login' ? null : '/login';
      }

      if (loc == '/splash' || loc == '/login' || loc == '/') {
        return '/app/overview';
      }
      final flags = ref.read(remoteFeatureFlagsProvider);
      if (!flags.hostelOutpass &&
          (loc == '/outpass' ||
              loc.startsWith('/outpass/') ||
              loc == '/app/outpass')) {
        return '/app/overview';
      }
      if ((!flags.courseHandouts && loc == '/app/handouts') ||
          (!flags.internalMarksBeta && loc == '/app/internals')) {
        return '/app/overview';
      }
      return null;
    },
    routes: [
      GoRoute(
        path: '/splash',
        builder: (context, state) => const SplashScreen(),
      ),
      GoRoute(
        path: '/login',
        builder: (context, state) => const LoginScreen(),
      ),
      GoRoute(
        path: '/app/:tabId',
        builder: (context, state) {
          final tabId = state.pathParameters['tabId'] ?? 'overview';
          return WorkspaceShell(initialTabId: tabId);
        },
      ),
      GoRoute(
        path: '/outpass',
        builder: (context, state) =>
            const WorkspaceShell(initialTabId: 'outpass', initialOutpassSubTab: 0),
      ),
      GoRoute(
        path: '/outpass/apply-hours',
        builder: (context, state) =>
            const WorkspaceShell(initialTabId: 'outpass', initialOutpassSubTab: 1),
      ),
      GoRoute(
        path: '/outpass/apply-days',
        builder: (context, state) =>
            const WorkspaceShell(initialTabId: 'outpass', initialOutpassSubTab: 2),
      ),
      GoRoute(
        path: '/outpass/history',
        builder: (context, state) =>
            const WorkspaceShell(initialTabId: 'outpass', initialOutpassSubTab: 3),
      ),
      GoRoute(
        path: '/outpass/details',
        builder: (context, state) =>
            const WorkspaceShell(initialTabId: 'outpass', initialOutpassSubTab: 4),
      ),
    ],
  );
});
