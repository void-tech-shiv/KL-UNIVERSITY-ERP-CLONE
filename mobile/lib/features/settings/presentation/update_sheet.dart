import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/theme/app_theme.dart';
import '../../../core/widgets/attendly_card.dart';
import '../domain/update_models.dart';
import 'settings_controller.dart';

Future<void> showUpdateAvailableBottomSheet(BuildContext context) {
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    showDragHandle: true,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
    ),
    builder: (_) => const NativeUpdateBottomSheet(),
  );
}

class NativeUpdateBottomSheet extends ConsumerWidget {
  const NativeUpdateBottomSheet({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final c = context.colors;
    final eval = ref.watch(updateControllerProvider);
    final ctrl = ref.read(updateControllerProvider.notifier);

    if (eval == null) return const SizedBox(height: 160);

    final isDownloading = eval.state == UpdateCheckState.downloading;
    final isVerifying = eval.state == UpdateCheckState.verifying;
    final isReady = eval.state == UpdateCheckState.readyToInstall;
    final isFailed = eval.state == UpdateCheckState.verificationFailed ||
        eval.state == UpdateCheckState.error;
    final frac = eval.progressFraction;
    final pct = frac != null ? '${(frac * 100).round()}%' : '...';

    return SafeArea(
      top: false,
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(18, 0, 18, 22),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Container(
                  width: 40,
                  height: 40,
                  decoration: BoxDecoration(
                    color: c.accentSoft,
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: Icon(Icons.system_update_rounded, color: c.accentDark),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'KLAttendly Update Available',
                        style: Theme.of(context).textTheme.titleLarge,
                      ),
                      Text(
                        'Installed v${eval.installedVersionName} -> Available v${eval.availableVersionName ?? ''}',
                        style: Theme.of(context).textTheme.bodySmall,
                      ),
                    ],
                  ),
                ),
                StatusPill(
                  label: eval.releaseChannel.toUpperCase(),
                  backgroundColor: c.mint,
                  foregroundColor: c.mintInk,
                ),
              ],
            ),
            const SizedBox(height: 14),
            AttendlyCard(
              color: c.cardSubtle,
              padding: const EdgeInsets.all(12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          'Installed: v${eval.installedVersionName} (${eval.installedVersionCode})',
                          style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600),
                        ),
                      ),
                      Expanded(
                        child: Text(
                          'Available: v${eval.availableVersionName ?? '—'} (${eval.availableVersionCode ?? '—'})',
                          textAlign: TextAlign.end,
                          style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700),
                        ),
                      ),
                    ],
                  ),
                  if (eval.sizeBytes != null && eval.sizeBytes! > 0) ...[
                    const SizedBox(height: 4),
                    Text(
                      'Download size: ${AppUpdateEvaluation.formatBytes(eval.sizeBytes!)} (${eval.selectedArtifact?.abi ?? 'universal'})',
                      style: Theme.of(context).textTheme.bodySmall,
                    ),
                  ],
                ],
              ),
            ),
            if (eval.releaseNotesList.isNotEmpty) ...[
              const SizedBox(height: 12),
              Text("What's New", style: Theme.of(context).textTheme.titleMedium),
              const SizedBox(height: 6),
              for (final line in eval.releaseNotesList)
                Padding(
                  padding: const EdgeInsets.only(bottom: 4),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('• ', style: TextStyle(color: c.accent, fontWeight: FontWeight.w800)),
                      Expanded(
                        child: Text(line, style: const TextStyle(fontSize: 13)),
                      ),
                    ],
                  ),
                ),
            ],
            const SizedBox(height: 14),
            if (isDownloading || isVerifying) ...[
              Row(
                children: [
                  Expanded(
                    child: Text(
                      eval.statusText,
                      style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13),
                    ),
                  ),
                  Text(
                    pct,
                    style: TextStyle(
                      fontWeight: FontWeight.w800,
                      fontFeatures: const [FontFeature.tabularFigures()],
                      color: c.accentDark,
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              ClipRRect(
                borderRadius: BorderRadius.circular(8),
                child: LinearProgressIndicator(
                  value: isVerifying ? null : frac,
                  minHeight: 8,
                ),
              ),
              const SizedBox(height: 6),
              Text(
                eval.totalBytes > 0
                    ? '${AppUpdateEvaluation.formatBytes(eval.downloadedBytes)} / ${AppUpdateEvaluation.formatBytes(eval.totalBytes)}'
                    : AppUpdateEvaluation.formatBytes(eval.downloadedBytes),
                style: Theme.of(context).textTheme.bodySmall,
              ),
              const SizedBox(height: 14),
              OutlinedButton(
                onPressed: ctrl.cancelDownload,
                child: const Text('Cancel'),
              ),
            ] else if (isReady) ...[
              AttendlyCard(
                color: eval.requiresInstallPermission ? c.warningSoft : c.successSoft,
                borderColor: eval.requiresInstallPermission ? c.warning : c.success,
                padding: const EdgeInsets.all(12),
                child: Text(
                  eval.statusText,
                  style: TextStyle(
                    fontSize: 12.5,
                    fontWeight: FontWeight.w600,
                    color: eval.requiresInstallPermission ? c.warning : c.success,
                  ),
                ),
              ),
              const SizedBox(height: 12),
              Row(
                children: [
                  Expanded(
                    child: OutlinedButton(
                      onPressed: () {
                        ctrl.markPromptDismissed(eval.availableVersionCode);
                        Navigator.of(context).pop();
                      },
                      child: const Text('Later'),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: FilledButton.icon(
                      onPressed: () => ctrl.triggerInstallerWithConsent(),
                      icon: Icon(
                        eval.requiresInstallPermission
                            ? Icons.security_rounded
                            : Icons.install_mobile_rounded,
                        size: 18,
                      ),
                      label: Text(
                        eval.requiresInstallPermission
                            ? 'Allow & Install'
                            : 'Install Update',
                      ),
                    ),
                  ),
                ],
              ),
            ] else ...[
              if (isFailed) ...[
                AttendlyCard(
                  color: c.dangerSoft,
                  borderColor: c.danger,
                  padding: const EdgeInsets.all(12),
                  child: Text(
                    eval.statusText,
                    style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: c.danger),
                  ),
                ),
                const SizedBox(height: 12),
              ],
              Row(
                children: [
                  if (!eval.mandatory) ...[
                    Expanded(
                      child: OutlinedButton(
                        onPressed: () {
                          ctrl.markPromptDismissed(eval.availableVersionCode);
                          Navigator.of(context).pop();
                        },
                        child: const Text('Later'),
                      ),
                    ),
                    const SizedBox(width: 10),
                  ],
                  Expanded(
                    child: FilledButton.icon(
                      onPressed: () => ctrl.startDownloadAndInstall(),
                      icon: const Icon(Icons.download_rounded, size: 18),
                      label: Text(isFailed ? 'Retry Update' : 'Update Now'),
                    ),
                  ),
                ],
              ),
            ],
          ],
        ),
      ),
    );
  }
}
