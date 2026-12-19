import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/theme/app_theme.dart';
import '../../../core/widgets/attendly_card.dart';
import 'auth_controller.dart';

class SplashScreen extends ConsumerWidget {
  const SplashScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final c = context.colors;
    final session = ref.watch(authControllerProvider);

    return Scaffold(
      backgroundColor: c.sidebar,
      body: SafeArea(
        child: Center(
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 24),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 400),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Container(
                    width: 68,
                    height: 68,
                    decoration: BoxDecoration(
                      color: Colors.white.withValues(alpha: 0.14),
                      borderRadius: BorderRadius.circular(20),
                      border: Border.all(
                        color: Colors.white.withValues(alpha: 0.24),
                      ),
                    ),
                    child: const Icon(
                      Icons.school_rounded,
                      color: Colors.white,
                      size: 36,
                    ),
                  ),
                  const SizedBox(height: 16),
                  const Text(
                    'KLAttendly',
                    style: TextStyle(
                      fontSize: 26,
                      fontWeight: FontWeight.w700,
                      letterSpacing: -0.4,
                      color: Colors.white,
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    'KL University ERP Companion',
                    style: TextStyle(
                      fontSize: 13,
                      color: Colors.white.withValues(alpha: 0.78),
                    ),
                  ),
                  const SizedBox(height: 28),
                  if (session.hasRecoverableError)
                    AttendlyCard(
                      padding: const EdgeInsets.all(18),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          Row(
                            children: [
                              Icon(Icons.cloud_off_rounded, color: c.warning, size: 22),
                              const SizedBox(width: 10),
                              Expanded(
                                child: Text(
                                  session.errorCode == 'RATE_LIMITED'
                                      ? 'Server Busy (429)'
                                      : (session.errorCode == 'NETWORK_TIMEOUT'
                                          ? 'Connection Timed Out'
                                          : 'Could Not Verify Session'),
                                  style: Theme.of(context).textTheme.titleMedium,
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 8),
                          Text(
                            session.errorMessage ??
                                'Temporary network or server issue occurred. Your saved session is preserved.',
                            style: Theme.of(context).textTheme.bodySmall,
                          ),
                          const SizedBox(height: 14),
                          FilledButton.icon(
                            onPressed: () => ref
                                .read(authControllerProvider.notifier)
                                .retryInitialization(),
                            style: FilledButton.styleFrom(
                              backgroundColor: c.accent,
                              foregroundColor: Colors.white,
                              padding: const EdgeInsets.symmetric(vertical: 12),
                            ),
                            icon: const Icon(Icons.refresh_rounded, size: 18),
                            label: const Text('Retry Connection'),
                          ),
                          if (session.hasOfflineSnapshot) ...[
                            const SizedBox(height: 8),
                            OutlinedButton.icon(
                              onPressed: () async {
                                final ok = await ref
                                    .read(authControllerProvider.notifier)
                                    .enterOfflineMode();
                                if (!ok && context.mounted) {
                                  ScaffoldMessenger.of(context).showSnackBar(
                                    const SnackBar(
                                      content: Text('Biometric verification cancelled or offline cache empty.'),
                                    ),
                                  );
                                }
                              },
                              icon: const Icon(Icons.offline_bolt_outlined, size: 18),
                              label: const Text('Open Protected Offline Mode'),
                            ),
                          ],
                          const SizedBox(height: 4),
                          TextButton(
                            onPressed: () => ref
                                .read(authControllerProvider.notifier)
                                .proceedToManualLogin(),
                            child: const Text('Sign In with CAPTCHA Instead'),
                          ),
                        ],
                      ),
                    )
                  else ...[
                    SizedBox(
                      width: 24,
                      height: 24,
                      child: CircularProgressIndicator(
                        strokeWidth: 2.5,
                        color: Colors.white.withValues(alpha: 0.9),
                      ),
                    ),
                    const SizedBox(height: 12),
                    Text(
                      'Restoring encrypted session...',
                      style: TextStyle(
                        fontSize: 12.5,
                        color: Colors.white.withValues(alpha: 0.72),
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
