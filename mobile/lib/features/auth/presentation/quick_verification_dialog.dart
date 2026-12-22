import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_client.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/widgets/attendly_avatar.dart';
import '../../profile/presentation/profile_controller.dart';
import '../domain/auth_models.dart';
import 'auth_controller.dart';

Future<void> showQuickVerificationDialog(BuildContext context) {
  return showDialog<void>(
    context: context,
    barrierDismissible: true,
    builder: (_) => const QuickVerificationDialog(),
  );
}

class QuickVerificationDialog extends ConsumerStatefulWidget {
  const QuickVerificationDialog({super.key});

  @override
  ConsumerState<QuickVerificationDialog> createState() =>
      _QuickVerificationDialogState();
}

class _QuickVerificationDialogState
    extends ConsumerState<QuickVerificationDialog> {
  final _captchaCtrl = TextEditingController();
  final _passwordCtrl = TextEditingController();
  ErpChallenge? _challenge;
  bool _loadingChallenge = true;
  bool _submitting = false;
  bool _obscurePassword = true;
  bool _savePassword = true;
  String? _errorText;

  @override
  void initState() {
    super.initState();
    Future.microtask(_loadChallenge);
  }

  @override
  void dispose() {
    _captchaCtrl.dispose();
    _passwordCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadChallenge({bool preserveError = false}) async {
    if (!mounted) return;
    setState(() {
      _loadingChallenge = true;
      if (!preserveError) _errorText = null;
      _captchaCtrl.clear();
    });
    try {
      final challenge =
          await ref.read(authControllerProvider.notifier).requestChallenge();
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
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _challenge = null;
        _loadingChallenge = false;
        _errorText = 'Could not load CAPTCHA image. Check your connection.';
      });
    }
  }

  Future<void> _submit() async {
    final captcha = _captchaCtrl.text.trim();
    if (captcha.isEmpty) {
      setState(() => _errorText = 'Enter the CAPTCHA characters shown above.');
      return;
    }
    if (_challenge == null) {
      await _loadChallenge();
      return;
    }

    final session = ref.read(authControllerProvider);
    final needsPassword =
        !session.hasSavedPassword || session.reauthPasswordRejected;
    final enteredPassword = _passwordCtrl.text;
    if (needsPassword && enteredPassword.isEmpty) {
      setState(() => _errorText = 'Enter your ERP password to continue.');
      return;
    }

    setState(() {
      _submitting = true;
      _errorText = null;
    });

    try {
      await ref.read(authControllerProvider.notifier).submitQuickVerification(
            captcha: captcha,
            challengeCsrf: _challenge!.csrfToken,
            newPassword: needsPassword ? enteredPassword : null,
            saveUpdatedPassword: _savePassword,
          );
      _passwordCtrl.clear();
      _captchaCtrl.clear();
      if (mounted) {
        Navigator.of(context, rootNavigator: true).pop();
      }
    } on ApiException catch (e) {
      if (!mounted) return;
      _passwordCtrl.clear();
      setState(() {
        _submitting = false;
        _errorText = e.message;
      });
      await _loadChallenge(preserveError: true);
    } catch (e) {
      if (!mounted) return;
      _passwordCtrl.clear();
      setState(() {
        _submitting = false;
        _errorText = e.toString();
      });
      await _loadChallenge(preserveError: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final session = ref.watch(authControllerProvider);
    final profile = ref.watch(profileControllerProvider).profile;
    final studentId = session.activeStudentId;
    final maskedId = studentId.length > 4
        ? '••••${studentId.substring(studentId.length - 4)}'
        : studentId;
    final fullName = (profile?.fullName ?? '').trim();
    final displayName = fullName.isNotEmpty ? fullName : 'Student';
    final needsPassword =
        !session.hasSavedPassword || session.reauthPasswordRejected;

    return Dialog(
      insetPadding: const EdgeInsets.symmetric(horizontal: 20, vertical: 24),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(22)),
      backgroundColor: c.cardBg,
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 420),
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  AttendlyAvatar(
                    photoUrl: profile?.photoUrl,
                    displayName: displayName,
                    size: 46,
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'Quick Verification',
                          style: Theme.of(context).textTheme.titleLarge,
                        ),
                        const SizedBox(height: 2),
                        Text(
                          '$displayName · $maskedId',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: Theme.of(context).textTheme.bodySmall,
                        ),
                      ],
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              Text(
                'Enter the CAPTCHA to refresh your academic data.',
                style: TextStyle(
                  fontSize: 13,
                  color: c.textSecondary,
                  fontWeight: FontWeight.w500,
                ),
              ),
              if (_errorText != null && _errorText!.isNotEmpty) ...[
                const SizedBox(height: 12),
                Container(
                  padding: const EdgeInsets.all(10),
                  decoration: BoxDecoration(
                    color: c.warningSoft,
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: c.warning.withValues(alpha: 0.35)),
                  ),
                  child: Text(
                    _errorText!,
                    style: TextStyle(
                      fontSize: 12.5,
                      color: c.textPrimary,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
              ],
              const SizedBox(height: 14),
              Row(
                children: [
                  Expanded(
                    child: Container(
                      height: 56,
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
                                  onPressed: () => _loadChallenge(),
                                  icon: const Icon(Icons.refresh_rounded, size: 18),
                                  label: const Text('Load CAPTCHA'),
                                ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  IconButton.filledTonal(
                    tooltip: 'Refresh CAPTCHA',
                    onPressed:
                        _loadingChallenge || _submitting ? null : () => _loadChallenge(),
                    icon: const Icon(Icons.refresh_rounded),
                  ),
                ],
              ),
              const SizedBox(height: 12),
              TextField(
                controller: _captchaCtrl,
                enabled: !_submitting,
                textInputAction:
                    needsPassword ? TextInputAction.next : TextInputAction.done,
                onSubmitted: needsPassword ? null : (_) => _submit(),
                decoration: const InputDecoration(
                  labelText: 'Enter CAPTCHA',
                  prefixIcon: Icon(Icons.verified_user_outlined),
                  isDense: true,
                ),
              ),
              if (needsPassword) ...[
                const SizedBox(height: 10),
                TextField(
                  controller: _passwordCtrl,
                  enabled: !_submitting,
                  obscureText: _obscurePassword,
                  textInputAction: TextInputAction.done,
                  onSubmitted: (_) => _submit(),
                  decoration: InputDecoration(
                    labelText: session.reauthPasswordRejected
                        ? 'Updated ERP Password'
                        : 'ERP Password',
                    prefixIcon: const Icon(Icons.lock_outline_rounded),
                    isDense: true,
                    suffixIcon: IconButton(
                      icon: Icon(_obscurePassword
                          ? Icons.visibility_outlined
                          : Icons.visibility_off_outlined),
                      onPressed: () =>
                          setState(() => _obscurePassword = !_obscurePassword),
                    ),
                  ),
                ),
                CheckboxListTile(
                  value: _savePassword,
                  onChanged: _submitting
                      ? null
                      : (v) => setState(() => _savePassword = v ?? true),
                  controlAffinity: ListTileControlAffinity.leading,
                  contentPadding: EdgeInsets.zero,
                  dense: true,
                  title: const Text(
                    'Remember this device for future CAPTCHA-only renewal',
                    style: TextStyle(fontSize: 12),
                  ),
                ),
              ],
              const SizedBox(height: 16),
              Row(
                children: [
                  Expanded(
                    child: OutlinedButton(
                      onPressed: _submitting
                          ? null
                          : () {
                              ref
                                  .read(authControllerProvider.notifier)
                                  .dismissQuickVerification();
                              Navigator.of(context, rootNavigator: true).pop();
                            },
                      child: const Text('Later'),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    flex: 2,
                    child: FilledButton(
                      onPressed: _submitting || _loadingChallenge ? null : _submit,
                      style: FilledButton.styleFrom(
                        backgroundColor: c.accent,
                        foregroundColor: Colors.white,
                      ),
                      child: Text(_submitting ? 'Verifying…' : 'Continue'),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              Center(
                child: TextButton(
                  onPressed: _submitting
                      ? null
                      : () async {
                          Navigator.of(context, rootNavigator: true).pop();
                          await ref
                              .read(authControllerProvider.notifier)
                              .logout(clearOfflineCache: true);
                        },
                  child: const Text('Switch Account'),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
