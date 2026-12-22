import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/config/feature_flags.dart';
import '../../../core/providers/core_providers.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/widgets/attendly_avatar.dart';
import '../../../core/widgets/attendly_card.dart';
import '../../academic_session/presentation/academic_session_controller.dart';
import '../../academic_session/presentation/academic_session_sheet.dart';
import '../../auth/presentation/auth_controller.dart';
import '../../notifications/data/push_token_service.dart';
import '../../notifications/presentation/notifications_controller.dart';
import '../../profile/presentation/profile_controller.dart';
import '../domain/update_models.dart';
import 'settings_controller.dart';
import 'update_sheet.dart';

class SettingsScreen extends ConsumerStatefulWidget {
  const SettingsScreen({super.key});

  @override
  ConsumerState<SettingsScreen> createState() => _SettingsScreenState();
}

class _SettingsScreenState extends ConsumerState<SettingsScreen>
    with AutomaticKeepAliveClientMixin {
  final _nicknameCtrl = TextEditingController();
  bool _nicknameDirty = false;

  @override
  bool get wantKeepAlive => true;

  @override
  void initState() {
    super.initState();
    Future.microtask(() {
      if (!mounted) return;
      ref.read(profileControllerProvider.notifier).loadOverview();
      ref.read(updateControllerProvider.notifier).check();
    });
  }

  @override
  void dispose() {
    _nicknameCtrl.dispose();
    super.dispose();
  }

  Future<String?> _pickClockTime(String currentHhMm) async {
    final parts = currentHhMm.split(':');
    final initial = TimeOfDay(
      hour: parts.length == 2 ? (int.tryParse(parts[0]) ?? 7) : 7,
      minute: parts.length == 2 ? (int.tryParse(parts[1]) ?? 30) : 30,
    );
    final picked = await showTimePicker(context: context, initialTime: initial);
    if (picked == null) return null;
    final hh = picked.hour.toString().padLeft(2, '0');
    final mm = picked.minute.toString().padLeft(2, '0');
    return '$hh:$mm';
  }

  @override
  Widget build(BuildContext context) {
    super.build(context);
    final c = context.colors;
    final session = ref.watch(authControllerProvider);
    final academicSession = ref.watch(academicSessionProvider);
    final academicCtrl = ref.read(academicSessionProvider.notifier);
    final prefs = ref.watch(settingsControllerProvider);
    final ctrl = ref.read(settingsControllerProvider.notifier);
    final profile = ref.watch(profileControllerProvider).profile;
    final notifState = ref.watch(notificationsControllerProvider);
    final notifCtrl = ref.read(notificationsControllerProvider.notifier);
    final updateEval = ref.watch(updateControllerProvider);
    final rememberLogin = ref.watch(rememberLoginProvider).valueOrNull ?? true;
    final rememberDevice = ref.watch(rememberDeviceProvider).valueOrNull ?? false;
    final cloudSyncStatus = ref.watch(cloudSyncStatusProvider);
    final cloudSyncVersion = ref.watch(cloudSettingsVersionProvider);
    final cloudConflictNotice = ref.watch(cloudConflictNoticeProvider);
    final pushStatus = ref.watch(pushStatusProvider);

    if (!_nicknameDirty && _nicknameCtrl.text != prefs.nickname) {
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
              Text('Cloud Sync & Privacy Notice', style: Theme.of(context).textTheme.titleMedium),
              const SizedBox(height: 6),
              _PrefKvRow('Cloud Sync Status', '$cloudSyncStatus (v$cloudSyncVersion)'),
              if (cloudConflictNotice.isNotEmpty) ...[
                const SizedBox(height: 4),
                Text(
                  cloudConflictNotice,
                  style: TextStyle(fontSize: 12, color: c.accentDark, fontWeight: FontWeight.w600),
                ),
              ],
              const SizedBox(height: 6),
              Text(
                'Only theme, nickname, attendance target, academic session choices, CGPA toggle, and notification preferences sync under an anonymized ID. Biometric lock and 120Hz display mode stay strictly on this device.',
                style: Theme.of(context).textTheme.bodySmall,
              ),
              const SizedBox(height: 10),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  OutlinedButton.icon(
                    onPressed: () => ctrl.resetSyncedPreferencesToDefault(),
                    icon: const Icon(Icons.restart_alt_rounded, size: 17),
                    label: const Text('Reset Defaults'),
                  ),
                  OutlinedButton.icon(
                    onPressed: () => ctrl.deleteCloudSyncedPreferences(),
                    icon: Icon(Icons.cloud_off_rounded, size: 17, color: c.danger),
                    label: Text('Delete Cloud Copy', style: TextStyle(color: c.danger)),
                  ),
                ],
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
                onChanged: (_) => _nicknameDirty = true,
                decoration: InputDecoration(
                  labelText: 'Custom Greeting Nickname',
                  hintText: 'Leave empty to use ERP full name',
                  isDense: true,
                  suffixIcon: IconButton(
                    tooltip: 'Save nickname',
                    icon: const Icon(Icons.check_rounded),
                    onPressed: () {
                      _nicknameDirty = false;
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
                title: const Text('Remember Login (University ID)'),
                subtitle: const Text(
                  'Keep active encrypted sessions across restarts and prefill University ID only',
                ),
                value: rememberLogin,
                onChanged: (v) =>
                    ref.read(authControllerProvider.notifier).setRememberLogin(v),
              ),
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                title: const Text('Remember This Device (Keystore)'),
                subtitle: const Text(
                  'Store credentials encrypted in Android Keystore so session renewal asks CAPTCHA only',
                ),
                value: rememberDevice,
                onChanged: (v) =>
                    ref.read(authControllerProvider.notifier).setRememberDevice(v),
              ),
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
              Text('Cloud Sync & Privacy Notice', style: Theme.of(context).textTheme.titleMedium),
              const SizedBox(height: 6),
              _PrefKvRow('Cloud Sync Status', '$cloudSyncStatus (v$cloudSyncVersion)'),
              if (cloudConflictNotice.isNotEmpty) ...[
                const SizedBox(height: 4),
                Text(
                  cloudConflictNotice,
                  style: TextStyle(fontSize: 12, color: c.accentDark, fontWeight: FontWeight.w600),
                ),
              ],
              const SizedBox(height: 6),
              Text(
                'Only theme, nickname, attendance target, academic session choices, CGPA toggle, and notification preferences sync under an anonymized ID. Biometric lock and 120Hz display mode stay strictly on this device.',
                style: Theme.of(context).textTheme.bodySmall,
              ),
              const SizedBox(height: 10),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  OutlinedButton.icon(
                    onPressed: () => ctrl.resetSyncedPreferencesToDefault(),
                    icon: const Icon(Icons.restart_alt_rounded, size: 17),
                    label: const Text('Reset Defaults'),
                  ),
                  OutlinedButton.icon(
                    onPressed: () => ctrl.deleteCloudSyncedPreferences(),
                    icon: Icon(Icons.cloud_off_rounded, size: 17, color: c.danger),
                    label: Text('Delete Cloud Copy', style: TextStyle(color: c.danger)),
                  ),
                ],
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
              Text('Cloud Sync & Privacy Notice', style: Theme.of(context).textTheme.titleMedium),
              const SizedBox(height: 6),
              _PrefKvRow('Cloud Sync Status', '$cloudSyncStatus (v$cloudSyncVersion)'),
              if (cloudConflictNotice.isNotEmpty) ...[
                const SizedBox(height: 4),
                Text(
                  cloudConflictNotice,
                  style: TextStyle(fontSize: 12, color: c.accentDark, fontWeight: FontWeight.w600),
                ),
              ],
              const SizedBox(height: 6),
              Text(
                'Only theme, nickname, attendance target, academic session choices, CGPA toggle, and notification preferences sync under an anonymized ID. Biometric lock and 120Hz display mode stay strictly on this device.',
                style: Theme.of(context).textTheme.bodySmall,
              ),
              const SizedBox(height: 10),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  OutlinedButton.icon(
                    onPressed: () => ctrl.resetSyncedPreferencesToDefault(),
                    icon: const Icon(Icons.restart_alt_rounded, size: 17),
                    label: const Text('Reset Defaults'),
                  ),
                  OutlinedButton.icon(
                    onPressed: () => ctrl.deleteCloudSyncedPreferences(),
                    icon: Icon(Icons.cloud_off_rounded, size: 17, color: c.danger),
                    label: Text('Delete Cloud Copy', style: TextStyle(color: c.danger)),
                  ),
                ],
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
              if (notifState.prefs.masterEnabled && notifState.prefs.classReminders) ...[
                Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Class reminder lead time',
                        style: Theme.of(context).textTheme.bodySmall,
                      ),
                      const SizedBox(height: 6),
                      Wrap(
                        spacing: 6,
                        children: [
                          for (final mins in const [5, 10, 15, 30])
                            ChoiceChip(
                              label: Text('$mins min'),
                              selected: notifState.prefs.classReminderMinutes == mins,
                              onSelected: (_) => notifCtrl.updatePrefs(
                                notifState.prefs.copyWith(classReminderMinutes: mins),
                              ),
                            ),
                        ],
                      ),
                    ],
                  ),
                ),
              ],
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                title: const Text('Daily Morning Briefing (IST)'),
                subtitle: Text('Scheduled daily at ${notifState.prefs.dailyBriefingTime}'),
                value: notifState.prefs.dailyBriefing,
                onChanged: notifState.prefs.masterEnabled
                    ? (v) => notifCtrl.updatePrefs(
                          notifState.prefs.copyWith(dailyBriefing: v),
                        )
                    : null,
              ),
              if (notifState.prefs.masterEnabled && notifState.prefs.dailyBriefing)
                Align(
                  alignment: Alignment.centerLeft,
                  child: OutlinedButton.icon(
                    onPressed: () async {
                      final picked = await _pickClockTime(notifState.prefs.dailyBriefingTime);
                      if (picked != null) {
                        await notifCtrl.updatePrefs(
                          notifState.prefs.copyWith(dailyBriefingTime: picked),
                        );
                      }
                    },
                    icon: const Icon(Icons.schedule_rounded, size: 17),
                    label: Text('Briefing Time: ${notifState.prefs.dailyBriefingTime}'),
                  ),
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
                title: const Text('Fee & Academic Sync Alerts'),
                value: notifState.prefs.feeReminders,
                onChanged: notifState.prefs.masterEnabled
                    ? (v) => notifCtrl.updatePrefs(
                          notifState.prefs.copyWith(
                            feeReminders: v,
                            academicUpdates: v,
                          ),
                        )
                    : null,
              ),
              if (FeatureFlags.HOSTEL_OUTPASS_ENABLED)
                SwitchListTile(
                  contentPadding: EdgeInsets.zero,
                  title: const Text('Hostel Outpass Alerts'),
                  value: notifState.prefs.hostelOutpassAlerts,
                  onChanged: notifState.prefs.masterEnabled
                      ? (v) => notifCtrl.updatePrefs(
                            notifState.prefs.copyWith(hostelOutpassAlerts: v),
                          )
                      : null,
                ),
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                title: const Text('KLAttendly Announcements'),
                subtitle: const Text('Maintenance & release alerts (separate from ERP)'),
                value: notifState.prefs.adminAnnouncements,
                onChanged: notifState.prefs.masterEnabled
                    ? (v) async {
                        await notifCtrl.updatePrefs(
                          notifState.prefs.copyWith(adminAnnouncements: v),
                        );
                        ctrl.notifyNotificationPrefsChanged();
                      }
                    : null,
              ),
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                title: const Text('Android Push Opt-In'),
                subtitle: Text('Delivery: ${pushStatus.deliveryLabel}'),
                value: pushStatus.consentGranted,
                onChanged: (v) async {
                  await ref.read(secureStoreProvider).writePushConsent(v);
                  final next = await ref.read(pushTokenServiceProvider).syncDeviceRegistration(
                        studentId: session.activeStudentId,
                        pushConsent: v,
                        appVersion: '1.3.0-beta',
                      );
                  ref.read(pushStatusProvider.notifier).state = next;
                },
              ),
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                title: const Text('Notification Sound'),
                value: notifState.prefs.sound,
                onChanged: notifState.prefs.masterEnabled
                    ? (v) => notifCtrl.updatePrefs(
                          notifState.prefs.copyWith(sound: v),
                        )
                    : null,
              ),
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                title: const Text('Vibration'),
                value: notifState.prefs.vibration,
                onChanged: notifState.prefs.masterEnabled
                    ? (v) => notifCtrl.updatePrefs(
                          notifState.prefs.copyWith(vibration: v),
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
                title: Text(
                  'Quiet Hours (${notifState.prefs.quietHoursStart} – ${notifState.prefs.quietHoursEnd} IST)',
                ),
                value: notifState.prefs.quietHoursEnabled,
                onChanged: (v) => notifCtrl.updatePrefs(
                  notifState.prefs.copyWith(quietHoursEnabled: v),
                ),
              ),
              if (notifState.prefs.quietHoursEnabled)
                Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [
                      OutlinedButton.icon(
                        onPressed: () async {
                          final picked = await _pickClockTime(notifState.prefs.quietHoursStart);
                          if (picked != null) {
                            await notifCtrl.updatePrefs(
                              notifState.prefs.copyWith(quietHoursStart: picked),
                            );
                          }
                        },
                        icon: const Icon(Icons.nightlight_round, size: 16),
                        label: Text('Start: ${notifState.prefs.quietHoursStart}'),
                      ),
                      OutlinedButton.icon(
                        onPressed: () async {
                          final picked = await _pickClockTime(notifState.prefs.quietHoursEnd);
                          if (picked != null) {
                            await notifCtrl.updatePrefs(
                              notifState.prefs.copyWith(quietHoursEnd: picked),
                            );
                          }
                        },
                        icon: const Icon(Icons.wb_sunny_outlined, size: 16),
                        label: Text('End: ${notifState.prefs.quietHoursEnd}'),
                      ),
                    ],
                  ),
                ),
              const SizedBox(height: 6),
              SizedBox(
                width: double.infinity,
                child: OutlinedButton.icon(
                  onPressed: notifState.prefs.masterEnabled
                      ? () async {
                          final ok = await notifCtrl.sendTestNotification();
                          if (!context.mounted) return;
                          ScaffoldMessenger.of(context).showSnackBar(
                            SnackBar(
                              content: Text(
                                ok
                                    ? 'Test notification sent and recorded in Notification Center'
                                    : 'Enable Android notifications in Settings to see banner alerts',
                              ),
                            ),
                          );
                        }
                      : null,
                  icon: const Icon(Icons.notifications_active_outlined, size: 18),
                  label: const Text('Send Test Notification'),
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
              Text('Cloud Sync & Privacy Notice', style: Theme.of(context).textTheme.titleMedium),
              const SizedBox(height: 6),
              _PrefKvRow('Cloud Sync Status', '$cloudSyncStatus (v$cloudSyncVersion)'),
              if (cloudConflictNotice.isNotEmpty) ...[
                const SizedBox(height: 4),
                Text(
                  cloudConflictNotice,
                  style: TextStyle(fontSize: 12, color: c.accentDark, fontWeight: FontWeight.w600),
                ),
              ],
              const SizedBox(height: 6),
              Text(
                'Only theme, nickname, attendance target, academic session choices, CGPA toggle, and notification preferences sync under an anonymized ID. Biometric lock and 120Hz display mode stay strictly on this device.',
                style: Theme.of(context).textTheme.bodySmall,
              ),
              const SizedBox(height: 10),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  OutlinedButton.icon(
                    onPressed: () => ctrl.resetSyncedPreferencesToDefault(),
                    icon: const Icon(Icons.restart_alt_rounded, size: 17),
                    label: const Text('Reset Defaults'),
                  ),
                  OutlinedButton.icon(
                    onPressed: () => ctrl.deleteCloudSyncedPreferences(),
                    icon: Icon(Icons.cloud_off_rounded, size: 17, color: c.danger),
                    label: Text('Delete Cloud Copy', style: TextStyle(color: c.danger)),
                  ),
                ],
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
                    child: Text('Academic Preferences', style: Theme.of(context).textTheme.titleMedium),
                  ),
                  TextButton.icon(
                    onPressed: () => showAcademicSessionSheet(context, ref),
                    icon: const Icon(Icons.edit_calendar_outlined, size: 17),
                    label: const Text('Change'),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              if (academicCtrl.calendar != null && academicSession != null) ...[
                DropdownButtonFormField<String>(
                  key: ValueKey('set_prog_${academicSession.programme.programmeId}'),
                  initialValue: academicSession.programme.programmeId,
                  isExpanded: true,
                  decoration: const InputDecoration(
                    labelText: 'Academic Programme',
                    isDense: true,
                  ),
                  items: academicCtrl.calendar!.programmes
                      .map(
                        (p) => DropdownMenuItem(
                          value: p.id,
                          child: Text(
                            '${p.label}${p.cohort.isNotEmpty ? ' (${p.cohort})' : ''}',
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                      )
                      .toList(),
                  onChanged: (v) {
                    if (v != null) academicCtrl.setProgramme(v);
                  },
                ),
                const SizedBox(height: 10),
                _PrefKvRow(
                  'Current Year of Study',
                  academicSession.programme.hasGraduated
                      ? '${academicSession.programme.yearOrdinalLabel} (Completed)'
                      : academicSession.programme.yearOrdinalLabel,
                ),
                _PrefKvRow('Academic Year', academicSession.academicYear),
                _PrefKvRow('Semester / Trimester', academicSession.displayTermLabel),
                _PrefKvRow('Calendar Version', academicSession.calendarVersion),
                if (academicSession.programme.needsUserConfirmation)
                  Padding(
                    padding: const EdgeInsets.only(top: 6),
                    child: Text(
                      academicSession.programme.reason,
                      style: TextStyle(fontSize: 12, color: c.warning, fontWeight: FontWeight.w600),
                    ),
                  ),
              ],
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                title: const Text('Automatic Academic Session'),
                subtitle: const Text('Use official KL University calendar dates in Asia/Kolkata'),
                value: prefs.academicSessionAuto,
                onChanged: (v) async {
                  if (v) {
                    await academicCtrl.applyManualSession(
                      academicYear: null,
                      termLabel: null,
                      resetToAutomatic: true,
                    );
                  } else {
                    await showAcademicSessionSheet(context, ref);
                  }
                },
              ),
              SizedBox(
                width: double.infinity,
                child: OutlinedButton.icon(
                  onPressed: () async {
                    await academicCtrl.applyManualSession(
                      academicYear: null,
                      termLabel: null,
                      resetToAutomatic: true,
                    );
                    if (!context.mounted) return;
                    ScaffoldMessenger.of(context).showSnackBar(
                      const SnackBar(content: Text('Academic session reset to automatic')),
                    );
                  },
                  icon: const Icon(Icons.restart_alt_rounded, size: 18),
                  label: const Text('Reset to Automatic'),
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
              Text('Cloud Sync & Privacy Notice', style: Theme.of(context).textTheme.titleMedium),
              const SizedBox(height: 6),
              _PrefKvRow('Cloud Sync Status', '$cloudSyncStatus (v$cloudSyncVersion)'),
              if (cloudConflictNotice.isNotEmpty) ...[
                const SizedBox(height: 4),
                Text(
                  cloudConflictNotice,
                  style: TextStyle(fontSize: 12, color: c.accentDark, fontWeight: FontWeight.w600),
                ),
              ],
              const SizedBox(height: 6),
              Text(
                'Only theme, nickname, attendance target, academic session choices, CGPA toggle, and notification preferences sync under an anonymized ID. Biometric lock and 120Hz display mode stay strictly on this device.',
                style: Theme.of(context).textTheme.bodySmall,
              ),
              const SizedBox(height: 10),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  OutlinedButton.icon(
                    onPressed: () => ctrl.resetSyncedPreferencesToDefault(),
                    icon: const Icon(Icons.restart_alt_rounded, size: 17),
                    label: const Text('Reset Defaults'),
                  ),
                  OutlinedButton.icon(
                    onPressed: () => ctrl.deleteCloudSyncedPreferences(),
                    icon: Icon(Icons.cloud_off_rounded, size: 17, color: c.danger),
                    label: Text('Delete Cloud Copy', style: TextStyle(color: c.danger)),
                  ),
                ],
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
              Text('Application Updates', style: Theme.of(context).textTheme.titleMedium),
              const SizedBox(height: 6),
              if (updateEval != null) ...[
                _PrefKvRow(
                  'Installed Version',
                  'v${updateEval.installedVersionName} (build ${updateEval.installedVersionCode})',
                ),
                _PrefKvRow(
                  'Release Channel',
                  updateEval.releaseChannel.isNotEmpty
                      ? '${updateEval.releaseChannel[0].toUpperCase()}${updateEval.releaseChannel.substring(1)}'
                      : 'Stable',
                ),
                const SizedBox(height: 4),
                Text(
                  updateEval.statusText,
                  style: TextStyle(
                    fontWeight: FontWeight.w700,
                    color: updateEval.state == UpdateCheckState.verificationFailed ||
                            updateEval.state == UpdateCheckState.error
                        ? c.danger
                        : (updateEval.updateAvailable ? c.accentDark : c.textPrimary),
                  ),
                ),
              ],
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                title: const Text('Automatically Check for Updates'),
                subtitle: const Text('Check once per startup session without blocking dashboard'),
                value: prefs.autoCheckUpdates,
                onChanged: (v) => ctrl.updatePrefs(prefs.copyWith(autoCheckUpdates: v)),
              ),
              const SizedBox(height: 6),
              Row(
                children: [
                  Expanded(
                    child: OutlinedButton.icon(
                      onPressed: () => ref.read(updateControllerProvider.notifier).check(),
                      icon: const Icon(Icons.refresh_rounded, size: 18),
                      label: const Text('Check for Updates'),
                    ),
                  ),
                  if (updateEval != null && updateEval.updateAvailable) ...[
                    const SizedBox(width: 8),
                    Expanded(
                      child: FilledButton.icon(
                        onPressed: () => showUpdateAvailableBottomSheet(context),
                        icon: const Icon(Icons.system_update_rounded, size: 18),
                        label: Text(
                          updateEval.state == UpdateCheckState.readyToInstall
                              ? 'Install'
                              : 'Update Now',
                        ),
                      ),
                    ),
                  ],
                ],
              ),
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

class _PrefKvRow extends StatelessWidget {
  const _PrefKvRow(this.label, this.value);
  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 3),
      child: Row(
        children: [
          Expanded(
            flex: 2,
            child: Text(
              label,
              style: TextStyle(fontSize: 12.5, color: c.textSecondary, fontWeight: FontWeight.w600),
            ),
          ),
          const SizedBox(width: 8),
          Expanded(
            flex: 3,
            child: Text(
              value,
              textAlign: TextAlign.end,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700),
            ),
          ),
        ],
      ),
    );
  }
}
