import 'package:material_ui/material_ui.dart';

import '../domain/ist_clock.dart';
import '../network/api_client.dart';
import '../theme/app_theme.dart';
import 'attendly_card.dart';

class ErrorStateView extends StatelessWidget {
  const ErrorStateView({
    super.key,
    required this.message,
    required this.onRetry,
    this.isConnectivity = false,
    this.secondaryLabel,
    this.onSecondary,
    this.embedded = false,
  });

  final String message;
  final VoidCallback onRetry;
  final bool isConnectivity;
  final String? secondaryLabel;
  final VoidCallback? onSecondary;
  final bool embedded;

  factory ErrorStateView.fromError(
    Object error, {
    required VoidCallback onRetry,
    String? secondaryLabel,
    VoidCallback? onSecondary,
    bool embedded = false,
  }) {
    final isConn = error is ApiException && error.isConnectivityIssue;
    final msg = error is ApiException ? error.message : error.toString();
    return ErrorStateView(
      message: msg,
      onRetry: onRetry,
      isConnectivity: isConn,
      secondaryLabel: secondaryLabel,
      onSecondary: onSecondary,
      embedded: embedded,
    );
  }

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final content = Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        Container(
          width: 48,
          height: 48,
          decoration: BoxDecoration(
            color: isConnectivity ? c.warningSoft : c.dangerSoft,
            shape: BoxShape.circle,
          ),
          child: Icon(
            isConnectivity ? Icons.wifi_off_rounded : Icons.error_outline_rounded,
            color: isConnectivity ? c.warning : c.danger,
            size: 26,
          ),
        ),
        const SizedBox(height: 12),
        Text(
          isConnectivity ? 'Connection Unavailable' : 'Unable to Load Data',
          style: Theme.of(context).textTheme.titleMedium,
          textAlign: TextAlign.center,
        ),
        const SizedBox(height: 6),
        Text(
          message,
          style: Theme.of(context).textTheme.bodySmall,
          textAlign: TextAlign.center,
        ),
        const SizedBox(height: 16),
        Wrap(
          spacing: 10,
          runSpacing: 8,
          alignment: WrapAlignment.center,
          children: [
            FilledButton.icon(
              onPressed: onRetry,
              icon: const Icon(Icons.refresh_rounded, size: 18),
              label: const Text('Retry'),
            ),
            if (secondaryLabel != null && onSecondary != null)
              OutlinedButton(
                onPressed: onSecondary,
                child: Text(secondaryLabel!),
              ),
          ],
        ),
      ],
    );

    if (embedded) {
      return Padding(
        padding: const EdgeInsets.symmetric(vertical: 16, horizontal: 12),
        child: content,
      );
    }

    return Center(
      child: Padding(
        padding: const EdgeInsets.all(20),
        child: AttendlyCard(
          padding: const EdgeInsets.all(20),
          child: content,
        ),
      ),
    );
  }
}

class EmptyStateView extends StatelessWidget {
  const EmptyStateView({
    super.key,
    required this.icon,
    required this.title,
    required this.subtitle,
    this.iconColor,
    this.iconBg,
    this.action,
    this.embedded = false,
  });

  final IconData icon;
  final String title;
  final String subtitle;
  final Color? iconColor;
  final Color? iconBg;
  final Widget? action;
  final bool embedded;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final content = Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        Container(
          width: 48,
          height: 48,
          decoration: BoxDecoration(
            color: iconBg ?? c.accentSoft,
            shape: BoxShape.circle,
          ),
          child: Icon(icon, color: iconColor ?? c.accent, size: 26),
        ),
        const SizedBox(height: 12),
        Text(
          title,
          style: Theme.of(context).textTheme.titleMedium,
          textAlign: TextAlign.center,
        ),
        const SizedBox(height: 6),
        Text(
          subtitle,
          style: Theme.of(context).textTheme.bodySmall,
          textAlign: TextAlign.center,
        ),
        if (action != null) ...[
          const SizedBox(height: 12),
          action!,
        ],
      ],
    );

    if (embedded) {
      return Padding(
        padding: const EdgeInsets.symmetric(vertical: 16, horizontal: 12),
        child: content,
      );
    }

    return Center(
      child: Padding(
        padding: const EdgeInsets.all(20),
        child: AttendlyCard(
          padding: const EdgeInsets.all(22),
          child: content,
        ),
      ),
    );
  }
}

class SyncStatusBanner extends StatelessWidget {
  const SyncStatusBanner({
    super.key,
    required this.syncedAtMs,
    required this.isOfflineStale,
    this.onRefresh,
  });

  final int syncedAtMs;
  final bool isOfflineStale;
  final VoidCallback? onRefresh;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final rel = IstClock.formatRelativeTimestamp(syncedAtMs);
    return Container(
      margin: const EdgeInsets.fromLTRB(14, 10, 14, 0),
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
      decoration: BoxDecoration(
        color: isOfflineStale ? c.warningSoft : c.accentSoft,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(
          color: (isOfflineStale ? c.warning : c.accent).withValues(alpha: 0.4),
        ),
      ),
      child: Row(
        children: [
          Icon(
            isOfflineStale ? Icons.offline_pin_rounded : Icons.cloud_done_rounded,
            size: 16,
            color: isOfflineStale ? c.warning : c.accentDark,
          ),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              isOfflineStale
                  ? 'Offline / Stale snapshot • Last synced $rel'
                  : 'Last synced $rel',
              style: TextStyle(
                fontSize: 12,
                fontWeight: FontWeight.w600,
                color: c.textPrimary,
              ),
            ),
          ),
          if (onRefresh != null)
            InkWell(
              onTap: onRefresh,
              child: Text(
                'Refresh',
                style: TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w700,
                  color: c.accent,
                ),
              ),
            ),
        ],
      ),
    );
  }
}
