import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../core/theme/app_theme.dart';
import '../../../core/widgets/attendly_avatar.dart';
import '../../../core/widgets/attendly_card.dart';
import '../../auth/presentation/auth_controller.dart';
import '../../notifications/presentation/notifications_controller.dart';
import '../../profile/presentation/profile_controller.dart';
import '../domain/update_models.dart';
import 'settings_controller.dart';

class SettingsScreen extends ConsumerStatefulWidget {
  const SettingsScreen({super.key});

  @override
  ConsumerState<SettingsScreen> createState() => _SettingsScreenState();
}

class _SettingsScreenState extends ConsumerState<SettingsScreen>
    with AutomaticKeepAliveClientMixin {
  final _nicknameCtrl = TextEditingController();
  bool _seeded = false;

  @override
  bool get wantKeepAlive => true;

  @override
  void initState() {
    super.initState();
    Future.microtask(() {
      ref.read(profileControllerProvider.notifier).loadOverview();
      ref.read(updateControllerProvider.notifier).check();
    });
  }

  @override
  void dispose() {
    _nicknameCtrl.dispose();
    super.dispose();
  }

  Future<void> _launchUpdateUrl(String url) async {
    if (!AppUpdateEvaluation.isApprovedDownloadUrl(url)) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Blocked unverified APK download host.')),
      );
      return;
    }
    final uri = Uri.parse(url);
    await launchUrl(uri, mode: LaunchMode.externalApplication);
  }

  @override
  Widget build(BuildContext context) {
    super.build(context);
    final c = context.colors;
    final session = ref.watch(authControllerProvider);
    final prefs = ref.watch(settingsControllerProvider);
    final ctrl = ref.read(settingsControllerProvider.notifier);
    final profile = ref.watch(profileControllerProvider).profile;
    final notifState = ref.watch(notificationsControllerProvider);
    final notifCtrl = ref.read(notificationsControllerProvider.notifier);
    final updateEval = ref.watch(updateControllerProvider);

    if (!_seeded) {
      _seeded = true;
      _nicknameCtrl.text = prefs.nickname;
    }

    final displayName = (profile?.fullName ?? '').trim().isNotEmpty
        ? profile!.fullName!
        : 'Student';

    return ListView(
      padding: const EdgeInsets.fromLTRB(14, 12, 14, 96),
      children: [
        AttendlyCard(
          padding: const EdgeInsets.all(14),
          child: Row(
            children: [
              AttendlyAvatar(
                photoUrl: profile?.photoUrl,
                displayName: displayName,
                size: 52,
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(displayName, style: Theme.of(context).textTheme.titleMedium),
                    Text(
                      'ID ${session.activeStudentId} • ${session.isOfflineMode ? 'Offline Snapshot' : 'Active Session'}',
                      style: Theme.of(context).textTheme.bodySmall,
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),
        AttendlyCard(
          padding: const EdgeInsets.all(14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('Personalization & Privacy', style: Theme.of(context).textTheme.titleMedium),
              const SizedBox(height: 10),
              TextField(
                controller: _nicknameCtrl,
                decoration: InputDecoration(
                  labelText: 'Custom Greeting Nickname',
                  hintText: 'Leave empty to use ERP full name',
                  isDense: true,
                  suffixIcon: IconButton(
                    tooltip: 'Save nickname',
                    icon: const Icon(Icons.check_rounded),
                    onPressed: () {
                      ctrl.updatePrefs(prefs.copyWith(nickname: _nicknameCtrl.text.trim()));
                      ScaffoldMessenger.of(context).showSnackBar(
                        const SnackBar(content: Text('Nickname updated')),
                      );
                    },
                  ),
                ),
              ),
              const SizedBox(height: 10),
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                title: const Text('Show CGPA on Launch'),
                subtitle: const Text('Mask CGPA until revealed when turned off'),
                value: prefs.showCgpa,
                onChanged: (v) => ctrl.updatePrefs(prefs.copyWith(showCgpa: v)),
              ),
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                title: const Text('Offline Academic Cache'),
                subtitle: const Text(
                  'Store non-financial records (Timetable, Attendance, Seating) encrypted locally',
                ),
                value: prefs.offlineModeEnabled,
                onChanged: (v) => ctrl.updatePrefs(prefs.copyWith(offlineModeEnabled: v)),
              ),
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                title: const Text('Require Biometric / Device Lock Offline'),
                subtitle: const Text('Prompt device authentication before opening offline data'),
                value: prefs.offlineLockEnabled,
                onChanged: prefs.offlineModeEnabled
                    ? (v) => ctrl.updatePrefs(prefs.copyWith(offlineLockEnabled: v))
                    : null,
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),
        AttendlyCard(
          padding: const EdgeInsets.all(14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('Appearance & Adaptive Refresh Rate', style: Theme.of(context).textTheme.titleMedium),
              const SizedBox(height: 10),
              SegmentedButton<String>(
                segments: const [
                  ButtonSegment(value: 'system', label: Text('System')),
                  ButtonSegment(value: 'light', label: Text('Light')),
                  ButtonSegment(value: 'dark', label: Text('Dark')),
                ],
                selected: {prefs.themeMode},
                onSelectionChanged: (s) {
                  ref.read(themeOverrideProvider.notifier).state = null;
                  ctrl.updatePrefs(prefs.copyWith(themeMode: s.first));
                },
              ),
              const SizedBox(height: 12),
              Text(
                'Display Smoothness (60 / 90 / 120 Hz)',
                style: Theme.of(context).textTheme.bodySmall,
              ),
              const SizedBox(height: 6),
              SegmentedButton<String>(
                segments: const [
                  ButtonSegment(value: 'auto', label: Text('Adaptive')),
                  ButtonSegment(value: 'high', label: Text('Max Hz')),
                  ButtonSegment(value: 'battery', label: Text('Battery')),
                ],
                selected: {prefs.performanceMode},
                onSelectionChanged: (s) =>
                    ctrl.updatePrefs(prefs.copyWith(performanceMode: s.first)),
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),
        AttendlyCard(
          padding: const EdgeInsets.all(14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text('Smart Notifications (V6)', style: Theme.of(context).textTheme.titleMedium),
                  ),
                  TextButton(
                    onPressed: () async {
                      final ok = await ref
                          .read(localNotificationServiceProvider)
                          .requestPermission();
                      if (!context.mounted) return;
                      ScaffoldMessenger.of(context).showSnackBar(
                        SnackBar(
                          content: Text(
                            ok ? 'Android notification permission granted' : 'Enable notifications in Android Settings',
                          ),
                        ),
                      );
                    },
                    child: const Text('Permission'),
                  ),
                ],
              ),
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                title: const Text('Enable Notifications'),
                value: notifState.prefs.masterEnabled,
                onChanged: (v) =>
                    notifCtrl.updatePrefs(notifState.prefs.copyWith(masterEnabled: v)),
              ),
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                title: const Text('Class Reminders (IST)'),
                value: notifState.prefs.classReminders,
                onChanged: notifState.prefs.masterEnabled
                    ? (v) => notifCtrl.updatePrefs(
                          notifState.prefs.copyWith(classReminders: v),
                        )
                    : null,
              ),
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                title: const Text('Exam Reminders & Seating Alerts'),
                value: notifState.prefs.examReminders,
                onChanged: notifState.prefs.masterEnabled
                    ? (v) => notifCtrl.updatePrefs(
                          notifState.prefs.copyWith(examReminders: v),
                        )
                    : null,
              ),
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                title: const Text('Attendance Target Alerts'),
                value: notifState.prefs.attendanceAlerts,
                onChanged: notifState.prefs.masterEnabled
                    ? (v) => notifCtrl.updatePrefs(
                          notifState.prefs.copyWith(attendanceAlerts: v),
                        )
                    : null,
              ),
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                title: const Text('Lock-Screen Privacy'),
                subtitle: const Text('Hide grades, marks, IDs, and amounts on lock screen'),
                value: notifState.prefs.lockScreenPrivacy,
                onChanged: (v) => notifCtrl.updatePrefs(
                  notifState.prefs.copyWith(lockScreenPrivacy: v),
                ),
              ),
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                title: const Text('Quiet Hours (10:30 PM – 07:00 AM IST)'),
                value: notifState.prefs.quietHoursEnabled,
                onChanged: (v) => notifCtrl.updatePrefs(
                  notifState.prefs.copyWith(quietHoursEnabled: v),
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),
        AttendlyCard(
          padding: const EdgeInsets.all(14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text('App Updates', style: Theme.of(context).textTheme.titleMedium),
                  ),
                  TextButton.icon(
                    onPressed: () => ref.read(updateControllerProvider.notifier).check(),
                    icon: const Icon(Icons.refresh_rounded, size: 17),
                    label: const Text('Check'),
                  ),
                ],
              ),
              const SizedBox(height: 6),
              if (updateEval != null) ...[
                Text(
                  'Installed: v${updateEval.installedVersionName} (build ${updateEval.installedVersionCode})',
                  style: Theme.of(context).textTheme.bodySmall,
                ),
                const SizedBox(height: 4),
                Text(
                  updateEval.statusText,
                  style: TextStyle(
                    fontWeight: FontWeight.w700,
                    color: updateEval.updateAvailable ? c.accentDark : c.textPrimary,
                  ),
                ),
                if (updateEval.updateAvailable && updateEval.downloadUrl != null) ...[
                  const SizedBox(height: 6),
                  Text(
                    'Latest: v${updateEval.availableVersionName} (build ${updateEval.availableVersionCode})',
                    style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600),
                  ),
                  if (updateEval.releaseNotes.isNotEmpty)
                    Padding(
                      padding: const EdgeInsets.only(top: 4),
                      child: Text(
                        updateEval.releaseNotes,
                        style: Theme.of(context).textTheme.bodySmall,
                      ),
                    ),
                  const SizedBox(height: 8),
                  FilledButton.icon(
                    onPressed: () => _launchUpdateUrl(updateEval.downloadUrl!),
                    icon: const Icon(Icons.download_rounded, size: 18),
                    label: const Text('Download Verified Update APK'),
                  ),
                ],
              ],
            ],
          ),
        ),
        const SizedBox(height: 16),
        FilledButton.icon(
          onPressed: () => ref.read(authControllerProvider.notifier).logout(),
          style: FilledButton.styleFrom(
            backgroundColor: c.danger,
            foregroundColor: Colors.white,
            padding: const EdgeInsets.symmetric(vertical: 14),
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
          ),
          icon: const Icon(Icons.logout_rounded),
          label: const Text('Logout & Clear Session Data'),
        ),
      ],
    );
  }
}
