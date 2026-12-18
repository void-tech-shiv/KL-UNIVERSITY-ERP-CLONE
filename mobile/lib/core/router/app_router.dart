import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../features/auth/domain/auth_models.dart';
import '../../features/auth/presentation/auth_controller.dart';
import '../../features/auth/presentation/login_screen.dart';
import '../../features/workspace/presentation/workspace_shell.dart';

class _RouterRefreshNotifier extends ChangeNotifier {
  _RouterRefreshNotifier(this.ref) {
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
    initialLocation: '/login',
    refreshListenable: refreshNotifier,
    redirect: (context, state) {
      final session = ref.read(authControllerProvider);
      final onLogin = state.matchedLocation == '/login';

      if (!session.canEnterWorkspace) {
        return onLogin ? null : '/login';
      }
      if (onLogin || state.matchedLocation == '/') {
        return '/app/overview';
      }
      return null;
    },
    routes: [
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
    ],
  );
});
