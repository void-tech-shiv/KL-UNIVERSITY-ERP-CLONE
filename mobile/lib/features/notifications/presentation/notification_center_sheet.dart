import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../cloud_sync/presentation/cloud_v8_providers.dart';
import '../../../core/domain/ist_clock.dart';
import '../../../core/storage/app_database.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/widgets/attendly_card.dart';
import '../../../core/widgets/state_views.dart';
import '../domain/notification_models.dart';
import 'notifications_controller.dart';

class NotificationCenterSheet extends ConsumerWidget {
  const NotificationCenterSheet({
    super.key,
    required this.onNavigateTarget,
  });

  final void Function(String targetView) onNavigateTarget;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final c = context.colors;
    final state = ref.watch(notificationsControllerProvider);
    final ctrl = ref.read(notificationsControllerProvider.notifier);

    final allowedItems = ref.watch(remoteFeatureFlagsProvider).hostelOutpass
        ? state.items
        : state.items
            .where((i) =>
                i.category != NotificationCategory.hostelOutpass &&
                i.targetView != 'outpass')
            .toList(growable: false);
    final items = state.filterUnreadOnly
        ? allowedItems.where((i) => !i.isRead).toList()
        : allowedItems;

    final todayIso = IstClock.parts().dateIso;
    final yesterdayIso = IstClock.addDaysIso(todayIso, -1);

    final todayItems = <StoredNotificationItem>[];
    final yesterdayItems = <StoredNotificationItem>[];
    final earlierItems = <StoredNotificationItem>[];

    for (final item in items) {
      final iso = IstClock.parts(item.createdAtMs).dateIso;
      if (iso == todayIso) {
        todayItems.add(item);
      } else if (iso == yesterdayIso) {
        yesterdayItems.add(item);
      } else {
        earlierItems.add(item);
      }
    }

    return Scaffold(
      backgroundColor: c.bgPrimary,
      appBar: AppBar(
        title: const Text('Notifications'),
        actions: [
          if (state.unreadCount > 0)
            TextButton(
              onPressed: ctrl.markAllRead,
              child: const Text('Mark all read'),
            ),
          if (state.items.isNotEmpty)
            IconButton(
              tooltip: 'Clear history',
              onPressed: ctrl.clearAllHistory,
              icon: const Icon(Icons.delete_sweep_outlined),
            ),
        ],
      ),
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(14, 10, 14, 6),
            child: Row(
              children: [
                ChoiceChip(
                  label: Text('All (${state.items.length})'),
                  selected: !state.filterUnreadOnly,
                  onSelected: (_) => ctrl.setFilterUnread(false),
                ),
                const SizedBox(width: 8),
                ChoiceChip(
                  label: Text('Unread (${state.unreadCount})'),
                  selected: state.filterUnreadOnly,
                  onSelected: (_) => ctrl.setFilterUnread(true),
                ),
              ],
            ),
          ),
          Expanded(
            child: items.isEmpty
                ? const EmptyStateView(
                    icon: Icons.notifications_none_rounded,
                    title: 'All Caught Up',
                    subtitle: 'No academic or fee notifications in this view.',
                  )
                : ListView(
                    padding: const EdgeInsets.fromLTRB(14, 6, 14, 24),
                    children: [
                      if (todayItems.isNotEmpty) ...[
                        _GroupLabel('Today'),
                        for (final item in todayItems)
                          _NotificationTile(item: item, onTap: onNavigateTarget),
                      ],
                      if (yesterdayItems.isNotEmpty) ...[
                        _GroupLabel('Yesterday'),
                        for (final item in yesterdayItems)
                          _NotificationTile(item: item, onTap: onNavigateTarget),
                      ],
                      if (earlierItems.isNotEmpty) ...[
                        _GroupLabel('Earlier'),
                        for (final item in earlierItems)
                          _NotificationTile(item: item, onTap: onNavigateTarget),
                      ],
                    ],
                  ),
          ),
        ],
      ),
    );
  }
}

class _GroupLabel extends StatelessWidget {
  const _GroupLabel(this.text);
  final String text;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 8),
      child: Text(text, style: Theme.of(context).textTheme.titleMedium),
    );
  }
}

class _NotificationTile extends ConsumerWidget {
  const _NotificationTile({required this.item, required this.onTap});
  final StoredNotificationItem item;
  final void Function(String targetView) onTap;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final c = context.colors;
    final ctrl = ref.read(notificationsControllerProvider.notifier);

    final icon = switch (item.category) {
      NotificationCategory.classReminders => Icons.schedule_rounded,
      NotificationCategory.examAlerts => Icons.event_seat_outlined,
      NotificationCategory.attendanceAlerts => Icons.warning_amber_rounded,
      NotificationCategory.feeReminders => Icons.account_balance_wallet_outlined,
      NotificationCategory.hostelOutpass => Icons.meeting_room_outlined,
      NotificationCategory.appUpdates => Icons.system_update_rounded,
      NotificationCategory.adminAnnouncement => Icons.campaign_rounded,
      _ => Icons.notifications_active_outlined,
    };

    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: AttendlyCard(
        color: item.isRead ? c.cardBg : c.accentSoft,
        padding: const EdgeInsets.all(12),
        child: InkWell(
          onTap: () {
            ctrl.markRead(item.id);
            Navigator.of(context).pop();
            final target = !ref.read(remoteFeatureFlagsProvider).hostelOutpass && item.targetView == 'outpass'
                ? 'overview'
                : item.targetView;
            onTap(target);
          },
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Icon(icon, color: c.accent, size: 22),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            item.title,
                            style: const TextStyle(
                              fontWeight: FontWeight.w700,
                              fontSize: 13.5,
                            ),
                          ),
                        ),
                        Text(
                          IstClock.formatRelativeTimestamp(item.createdAtMs),
                          style: Theme.of(context).textTheme.bodySmall,
                        ),
                      ],
                    ),
                    if (item.category == NotificationCategory.adminAnnouncement)
                      Padding(
                        padding: const EdgeInsets.only(top: 3, bottom: 2),
                        child: Text(
                          'KLAttendly Team · Service Announcement',
                          style: TextStyle(
                            fontSize: 10.5,
                            fontWeight: FontWeight.w800,
                            color: c.accentDark,
                          ),
                        ),
                      ),
                    const SizedBox(height: 3),
                    Text(item.body, style: const TextStyle(fontSize: 12.5)),
                  ],
                ),
              ),
              IconButton(
                tooltip: 'Dismiss notification',
                icon: const Icon(Icons.close_rounded, size: 18),
                onPressed: () => ctrl.deleteOne(item.id),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
