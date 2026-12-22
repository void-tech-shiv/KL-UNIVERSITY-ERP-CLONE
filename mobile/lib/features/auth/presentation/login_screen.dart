import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_client.dart';
import '../../../core/providers/core_providers.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/widgets/attendly_card.dart';
import '../../settings/presentation/settings_controller.dart';
import '../domain/auth_models.dart';
import 'auth_controller.dart';

class LoginScreen extends ConsumerStatefulWidget {
  const LoginScreen({super.key});

  @override
  ConsumerState<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends ConsumerState<LoginScreen> {
  final _studentIdCtrl = TextEditingController();
  final _passwordCtrl = TextEditingController();
  final _captchaCtrl = TextEditingController();
  final _formKey = GlobalKey<FormState>();

  ErpChallenge? _challenge;
  bool _loadingChallenge = false;
  bool _submitting = false;
  bool _consent = true;
  bool _rememberId = true;
  bool _rememberDevice = false;
  bool _obscurePassword = true;
  String? _errorText;
  bool _idSeeded = false;

  @override
  void initState() {
    super.initState();
    Future.microtask(_loadInitial);
  }

  Future<void> _loadInitial() async {
    final session = ref.read(authControllerProvider);
    final remember = await ref.read(secureStoreProvider).readRememberLogin();
    final remDevice = await ref.read(secureStoreProvider).readRememberDevice();
    if (!mounted) return;
    setState(() {
      _rememberId = remember;
      _rememberDevice = remDevice;
    });
    if (!_idSeeded && session.rememberedStudentId.isNotEmpty) {
      _idSeeded = true;
      _studentIdCtrl.text = session.rememberedStudentId;
    }
    if (session.errorMessage != null && session.errorMessage!.isNotEmpty) {
      setState(() => _errorText = session.errorMessage);
    }
    await _refreshChallenge(preserveError: true);
  }

  Future<void> _refreshChallenge({bool preserveError = false}) async {
    setState(() {
      _loadingChallenge = true;
      if (!preserveError) {
        _errorText = null;
      }
      _captchaCtrl.clear();
    });
    try {
      final challenge = await ref.read(authControllerProvider.notifier).requestChallenge();
      if (!mounted) return;
      setState(() {
        _challenge = challenge;
        _loadingChallenge = false;
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _challenge = null;
        _loadingChallenge = false;
        _errorText = e.message;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _challenge = null;
        _loadingChallenge = false;
        _errorText = e.toString();
      });
    }
  }

  Future<void> _submit() async {
    if (!(_formKey.currentState?.validate() ?? false)) return;
    if (!_consent) {
      setState(() => _errorText = 'Please confirm personal-account access consent.');
      return;
    }
    if (_challenge == null) {
      await _refreshChallenge();
      return;
    }

    setState(() {
      _submitting = true;
      _errorText = null;
    });

    try {
      await ref.read(authControllerProvider.notifier).login(
            studentId: _studentIdCtrl.text.trim(),
            password: _passwordCtrl.text,
            captcha: _captchaCtrl.text.trim(),
            challengeCsrf: _challenge!.csrfToken,
            consent: _consent,
            rememberStudentId: _rememberId,
            rememberDevice: _rememberDevice,
          );
      _passwordCtrl.clear();
      _captchaCtrl.clear();
    } on ApiException catch (e) {
      if (!mounted) return;
      _passwordCtrl.clear();
      setState(() {
        _submitting = false;
        _errorText = e.message;
      });
      await _refreshChallenge();
    } catch (e) {
      if (!mounted) return;
      _passwordCtrl.clear();
      setState(() {
        _submitting = false;
        _errorText = e.toString();
      });
      await _refreshChallenge();
    }
  }

  Future<void> _openOffline() async {
    final ok = await ref.read(authControllerProvider.notifier).enterOfflineMode();
    if (!ok && mounted) {
      setState(() => _errorText = 'Offline authentication cancelled or no cached academic records found.');
    }
  }

  @override
  void dispose() {
    _studentIdCtrl.dispose();
    _passwordCtrl.dispose();
    _captchaCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final session = ref.watch(authControllerProvider);
    final isDark = Theme.of(context).brightness == Brightness.dark;

    if (!_idSeeded && session.rememberedStudentId.isNotEmpty) {
      _idSeeded = true;
      _studentIdCtrl.text = session.rememberedStudentId;
    }

    return Scaffold(
      backgroundColor: c.bgPrimary,
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 16),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 440),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(
                    children: [
                      Container(
                        width: 40,
                        height: 40,
                        decoration: BoxDecoration(
                          color: c.sidebar,
                          borderRadius: BorderRadius.circular(12),
                        ),
                        child: const Icon(
                          Icons.school_rounded,
                          color: Colors.white,
                          size: 22,
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'KLAttendly',
                              style: Theme.of(context).textTheme.headlineMedium,
                            ),
                            Text(
                              'Native Academic ERP Workspace',
                              style: Theme.of(context).textTheme.bodySmall,
                            ),
                          ],
                        ),
                      ),
                      IconButton(
                        tooltip: isDark ? 'Switch to light mode' : 'Switch to dark mode',
                        onPressed: () {
                          ref
                              .read(themeOverrideProvider.notifier)
                              .state = isDark ? ThemeMode.light : ThemeMode.dark;
                        },
                        icon: Icon(
                          isDark ? Icons.light_mode_rounded : Icons.dark_mode_rounded,
                          color: c.textPrimary,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 16),
                  AttendlyCard(
                    padding: const EdgeInsets.all(18),
                    child: Form(
                      key: _formKey,
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          Text(
                            'Student Sign In',
                            style: Theme.of(context).textTheme.titleLarge,
                          ),
                          const SizedBox(height: 4),
                          Text(
                            'Connect securely to your KL NewERP session. Optionally remember this device using Android Keystore encryption.',
                            style: Theme.of(context).textTheme.bodySmall,
                          ),
                          const SizedBox(height: 14),
                          if (_errorText != null) ...[
                            Container(
                              padding: const EdgeInsets.all(12),
                              decoration: BoxDecoration(
                                color: c.dangerSoft,
                                borderRadius: BorderRadius.circular(12),
                                border: Border.all(color: c.danger.withValues(alpha: 0.4)),
                              ),
                              child: Row(
                                children: [
                                  Icon(Icons.error_outline_rounded, color: c.danger, size: 18),
                                  const SizedBox(width: 8),
                                  Expanded(
                                    child: Text(
                                      _errorText!,
                                      style: TextStyle(
                                        fontSize: 12.5,
                                        color: c.danger,
                                        fontWeight: FontWeight.w600,
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            const SizedBox(height: 12),
                          ],
                          TextFormField(
                            controller: _studentIdCtrl,
                            keyboardType: TextInputType.number,
                            textInputAction: TextInputAction.next,
                            decoration: const InputDecoration(
                              labelText: 'University ID',
                              hintText: 'e.g. 2400030199',
                              prefixIcon: Icon(Icons.badge_outlined),
                            ),
                            validator: (v) {
                              final t = (v ?? '').trim();
                              if (!RegExp(r'^[0-9]{5,24}$').hasMatch(t)) {
                                return 'Enter a valid numeric University ID';
                              }
                              return null;
                            },
                          ),
                          const SizedBox(height: 12),
                          TextFormField(
                            controller: _passwordCtrl,
                            obscureText: _obscurePassword,
                            textInputAction: TextInputAction.next,
                            decoration: InputDecoration(
                              labelText: 'ERP Password',
                              prefixIcon: const Icon(Icons.lock_outline_rounded),
                              suffixIcon: IconButton(
                                tooltip: _obscurePassword ? 'Show password' : 'Hide password',
                                onPressed: () =>
                                    setState(() => _obscurePassword = !_obscurePassword),
                                icon: Icon(
                                  _obscurePassword
                                      ? Icons.visibility_outlined
                                      : Icons.visibility_off_outlined,
                                ),
                              ),
                            ),
                            validator: (v) {
                              if (v == null || v.isEmpty) {
                                return 'Enter your ERP password';
                              }
                              return null;
                            },
                          ),
                          const SizedBox(height: 14),
                          Text(
                            'Manual CAPTCHA Verification',
                            style: TextStyle(
                              fontSize: 12.5,
                              fontWeight: FontWeight.w700,
                              color: c.textSecondary,
                            ),
                          ),
                          const SizedBox(height: 8),
                          Row(
                            children: [
                              Expanded(
                                child: Container(
                                  height: 54,
                                  decoration: BoxDecoration(
                                    color: Colors.white,
                                    borderRadius: BorderRadius.circular(12),
                                    border: Border.all(color: c.border),
                                  ),
                                  clipBehavior: Clip.antiAlias,
                                  alignment: Alignment.center,
                                  child: _loadingChallenge
                                      ? const SizedBox(
                                          width: 22,
                                          height: 22,
                                          child: CircularProgressIndicator(strokeWidth: 2),
                                        )
                                      : _challenge != null
                                          ? Image.memory(
                                              _challenge!.imageBytes,
                                              fit: BoxFit.contain,
                                            )
                                          : TextButton.icon(
                                              onPressed: _refreshChallenge,
                                              icon: const Icon(Icons.refresh_rounded, size: 18),
                                              label: const Text('Load CAPTCHA'),
                                            ),
                                ),
                              ),
                              const SizedBox(width: 8),
                              IconButton.filledTonal(
                                tooltip: 'Refresh CAPTCHA image',
                                onPressed: _loadingChallenge ? null : _refreshChallenge,
                                icon: const Icon(Icons.refresh_rounded),
                              ),
                            ],
                          ),
                          const SizedBox(height: 10),
                          TextFormField(
                            controller: _captchaCtrl,
                            textInputAction: TextInputAction.done,
                            onFieldSubmitted: (_) => _submitting ? null : _submit(),
                            decoration: const InputDecoration(
                              labelText: 'Enter CAPTCHA Characters',
                              prefixIcon: Icon(Icons.verified_user_outlined),
                            ),
                            validator: (v) {
                              if ((v ?? '').trim().isEmpty) {
                                return 'Enter the CAPTCHA characters shown above';
                              }
                              return null;
                            },
                          ),
                          const SizedBox(height: 10),
                          CheckboxListTile(
                            value: _rememberId,
                            onChanged: (v) => setState(() => _rememberId = v ?? true),
                            controlAffinity: ListTileControlAffinity.leading,
                            contentPadding: EdgeInsets.zero,
                            dense: true,
                            title: const Text(
                              'Remember University ID on this device',
                              style: TextStyle(fontSize: 13),
                            ),
                          ),
                          CheckboxListTile(
                            value: _rememberDevice,
                            onChanged: (v) => setState(() => _rememberDevice = v ?? false),
                            controlAffinity: ListTileControlAffinity.leading,
                            contentPadding: EdgeInsets.zero,
                            dense: true,
                            title: const Text(
                              'Remember this device (CAPTCHA-only renewal)',
                              style: TextStyle(fontSize: 13),
                            ),
                            subtitle: const Text(
                              'Protects credentials in Android Keystore until logout',
                              style: TextStyle(fontSize: 11.5),
                            ),
                          ),
                          CheckboxListTile(
                            value: _consent,
                            onChanged: (v) => setState(() => _consent = v ?? false),
                            controlAffinity: ListTileControlAffinity.leading,
                            contentPadding: EdgeInsets.zero,
                            dense: true,
                            title: const Text(
                              'I authorize KLAttendly to fetch my personal ERP records read-only',
                              style: TextStyle(fontSize: 12.5),
                            ),
                          ),
                          const SizedBox(height: 10),
                          FilledButton.icon(
                            onPressed: _submitting ? null : _submit,
                            style: FilledButton.styleFrom(
                              backgroundColor: c.accent,
                              foregroundColor: Colors.white,
                              padding: const EdgeInsets.symmetric(vertical: 14),
                              shape: RoundedRectangleBorder(
                                borderRadius: BorderRadius.circular(14),
                              ),
                            ),
                            icon: _submitting
                                ? const SizedBox(
                                    width: 18,
                                    height: 18,
                                    child: CircularProgressIndicator(
                                      strokeWidth: 2,
                                      color: Colors.white,
                                    ),
                                  )
                                : const Icon(Icons.login_rounded, size: 19),
                            label: Text(_submitting ? 'Verifying Session...' : 'Connect to KL ERP'),
                          ),
                          if (session.hasOfflineSnapshot) ...[
                            const SizedBox(height: 10),
                            OutlinedButton.icon(
                              onPressed: _submitting ? null : _openOffline,
                              style: OutlinedButton.styleFrom(
                                padding: const EdgeInsets.symmetric(vertical: 12),
                                shape: RoundedRectangleBorder(
                                  borderRadius: BorderRadius.circular(14),
                                ),
                              ),
                              icon: const Icon(Icons.offline_bolt_outlined, size: 18),
                              label: const Text('View Cached Offline Records'),
                            ),
                          ],
                        ],
                      ),
                    ),
                  ),
                  const SizedBox(height: 12),
                  Text(
                    'Independent student project • Not affiliated with KL University',
                    textAlign: TextAlign.center,
                    style: Theme.of(context).textTheme.bodySmall,
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
