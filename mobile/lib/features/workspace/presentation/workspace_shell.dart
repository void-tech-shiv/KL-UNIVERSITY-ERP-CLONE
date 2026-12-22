import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/config/feature_flags.dart';
import '../../../core/providers/core_providers.dart';
import '../../../core/router/nav_history.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/widgets/attendly_avatar.dart';
import '../../../core/widgets/attendly_card.dart';
import '../../academic_session/presentation/academic_session_sheet.dart';
import '../../attendance/presentation/attendance_screen.dart';
import '../../auth/domain/auth_models.dart';
import '../../auth/presentation/auth_controller.dart';
import '../../auth/presentation/quick_verification_dialog.dart';
import '../../bunk_planner/presentation/bunk_planner_screen.dart';
import '../../cgpa/presentation/cgpa_screen.dart';
import '../../cloud_sync/presentation/cloud_v8_providers.dart';
import '../../exam_seating/presentation/exam_seating_screen.dart';
import '../../fee_payments/presentation/fee_payments_screen.dart';
import '../../handouts/presentation/handouts_screen.dart';
import '../../internal_marks/presentation/internal_marks_screen.dart';
import '../../notifications/data/push_token_service.dart';
import '../../notifications/presentation/notification_center_sheet.dart';
import '../../notifications/presentation/notifications_controller.dart';
import '../../outpass/presentation/outpass_screen.dart';
import '../../overview/presentation/overview_screen.dart';
import '../../profile/presentation/profile_controller.dart';
import '../../profile/presentation/profile_screen.dart';
import '../../settings/domain/update_models.dart';
import '../../settings/presentation/settings_controller.dart';
import '../../settings/presentation/settings_screen.dart';
import '../../settings/presentation/update_sheet.dart';
import '../../timetable/presentation/timetable_screen.dart';

class WorkspaceShell extends ConsumerStatefulWidget {
  const WorkspaceShell({
    super.key,
    this.initialTabId = 'overview',
    this.initialOutpassSubTab = 0,
  });

  final String initialTabId;
  final int initialOutpassSubTab;

  @override
  ConsumerState<WorkspaceShell> createState() => _WorkspaceShellState();
}

class _WorkspaceShellState extends ConsumerState<WorkspaceShell> {
  final GlobalKey<ScaffoldState> _scaffoldKey = GlobalKey<ScaffoldState>();
  final NavHistoryStack _history = NavHistoryStack();
  final DoubleBackExitTracker _exitTracker = DoubleBackExitTracker();
  late final PageController _pageCtrl;

  int _currentIndex = 0;
  int _profileSubTab = 0;
  int _paymentsSubTab = 0;
  int _outpassSubTab = 0;
  bool _suppressPagePush = false;
  int _navEpoch = 0;
  int _shownReauthSeq = 0;
  bool _quickVerifyDialogOpen = false;
  bool _updateSheetOpen = false;

  Future<void> _maybeOpenQuickVerification(AuthSession session) async {
    if (!mounted || !session.isReauthRequired || _quickVerifyDialogOpen) return;
    if (session.reauthModalSeq <= _shownReauthSeq) return;
    _shownReauthSeq = session.reauthModalSeq;
    _quickVerifyDialogOpen = true;
    try {
      await showQuickVerificationDialog(context);
    } finally {
      _quickVerifyDialogOpen = false;
    }
  }

  Future<void> _maybeShowUpdateSheet(AppUpdateEvaluation? eval) async {
    if (!mounted || eval == null || _updateSheetOpen) return;
    final updateCtrl = ref.read(updateControllerProvider.notifier);
    if (eval.state == UpdateCheckState.available &&
        updateCtrl.shouldPresentPromptFor(eval)) {
      _updateSheetOpen = true;
      try {
        await showUpdateAvailableBottomSheet(context);
      } finally {
        _updateSheetOpen = false;
      }
    }
  }

  @override
  void initState() {
    super.initState();
    _outpassSubTab = widget.initialOutpassSubTab;
    _currentIndex = NavHistoryStack.indexOfTab(widget.initialTabId);
    if (_currentIndex != 0) {
      _history.push(NavHistoryEntry(
        tabId: kWorkspaceTabs[_currentIndex].id,
        subTab: kWorkspaceTabs[_currentIndex].id == 'outpass' ? _outpassSubTab : 0,
      ));
    }
    _pageCtrl = PageController(initialPage: _currentIndex);

    Future.microtask(() async {
      await ref.read(localNotificationServiceProvider).initialize(
            onTap: (target) {
              if (mounted) _navigateToTab(target);
            },
          );
      if (!mounted) return;
      final session = ref.read(authControllerProvider);
      if (session.isReauthRequired) {
        await _maybeOpenQuickVerification(session);
      }
      if (!mounted) return;
      final latestSession = ref.read(authControllerProvider);
      if (latestSession.isAuthenticated) {
        final pkg = await ref.read(updateRepositoryProvider).readInstalledPackage();
        final consent = await ref.read(secureStoreProvider).readPushConsent();
        await Future.wait([
          ref.read(settingsControllerProvider.notifier).syncFromCloud(),
          ref.read(notificationsControllerProvider.notifier).syncCloudAnnouncements(),
          ref.read(pushTokenServiceProvider)
              .syncDeviceRegistration(
                studentId: latestSession.activeStudentId,
                pushConsent: consent,
                appVersion: pkg.versionName,
              )
              .then((st) {
            if (mounted) ref.read(pushStatusProvider.notifier).state = st;
          }),
        ]);
      }
      if (!mounted) return;
      final updateCtrl = ref.read(updateControllerProvider.notifier);
      final eval = await updateCtrl.checkOnStartupOnce();
      if (mounted) {
        await _maybeShowUpdateSheet(eval);
      }
    });
  }

  @override
  void didUpdateWidget(covariant WorkspaceShell oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.initialTabId != widget.initialTabId) {
      final targetIdx = NavHistoryStack.indexOfTab(widget.initialTabId);
      if (targetIdx != _currentIndex) {
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (mounted) _jumpOrAnimateTo(targetIdx);
        });
      }
    }
  }

  @override
  void dispose() {
    _pageCtrl.dispose();
    super.dispose();
  }

  void _navigateToTab(String tabId, {int subTab = 0, bool recordHistory = true}) {
    final flags = ref.read(remoteFeatureFlagsProvider);
    final safeTabId = ((!FeatureFlags.HOSTEL_OUTPASS_ENABLED && !flags.hostelOutpass) &&
                tabId == 'outpass') ||
            (!flags.courseHandouts && tabId == 'handouts') ||
            (!flags.internalMarksBeta && tabId == 'internals')
        ? 'overview'
        : tabId;
    final nextIdx = NavHistoryStack.indexOfTab(safeTabId);
    if (recordHistory) {
      _history.push(NavHistoryEntry(
        tabId: kWorkspaceTabs[nextIdx].id,
        subTab: subTab,
      ));
    }
    if (kWorkspaceTabs[nextIdx].id == 'profile') {
      _profileSubTab = subTab;
    } else if (kWorkspaceTabs[nextIdx].id == 'payments') {
      _paymentsSubTab = subTab;
    } else if (kWorkspaceTabs[nextIdx].id == 'outpass') {
      _outpassSubTab = subTab;
    }
    _jumpOrAnimateTo(nextIdx);
    if (mounted) {
      context.go('/app/${kWorkspaceTabs[nextIdx].id}');
    }
  }

  void _jumpOrAnimateTo(int nextIdx) {
    if (!mounted) return;
    setState(() => _currentIndex = nextIdx);
    if (!_pageCtrl.hasClients) return;
    final op = ++_navEpoch;
    _suppressPagePush = true;
    final dist = (nextIdx - (_pageCtrl.page?.round() ?? _currentIndex)).abs();
    if (dist <= 2) {
      _pageCtrl
          .animateToPage(
            nextIdx,
            duration: const Duration(milliseconds: 220),
            curve: Curves.easeOutCubic,
          )
          .whenComplete(() {
        if (mounted && _navEpoch == op) {
          _suppressPagePush = false;
        }
      });
    } else {
      _pageCtrl.jumpToPage(nextIdx);
      _suppressPagePush = false;
    }
  }

  void _handleSwipePageChanged(int index) {
    if (!mounted) return;
    setState(() => _currentIndex = index);
    if (!_suppressPagePush) {
      _history.push(NavHistoryEntry(tabId: kWorkspaceTabs[index].id));
      context.go('/app/${kWorkspaceTabs[index].id}');
    }
  }

  Future<void> _handleBackPress() async {
    // 1. Close drawer if open
    if (_scaffoldKey.currentState?.isDrawerOpen ?? false) {
      _scaffoldKey.currentState?.closeDrawer();
      return;
    }
    // 2. Pop modal/sheet/dialog if open
    if (Navigator.of(context, rootNavigator: true).canPop()) {
      Navigator.of(context, rootNavigator: true).pop();
      return;
    }
    // 3. Step back chronologically in history stack
    final popResult = _history.pop();
    if (!popResult.atRoot) {
      _navigateToTab(
        popResult.current.tabId,
        subTab: popResult.current.subTab,
        recordHistory: false,
      );
      return;
    }
    // 4. Double-back to exit at root Overview
    if (_exitTracker.handleRootBack()) {
      await SystemNavigator.pop();
    } else if (mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Press back again to exit KLAttendly'),
          duration: Duration(seconds: 2),
        ),
      );
    }
  }

  int _bottomNavIndexForCurrent() {
    final id = kWorkspaceTabs[_currentIndex].id;
    return switch (id) {
      'overview' => 0,
      'timetable' => 1,
      'attendance' => 2,
      'bunk-planner' => 3,
      'seating' => 4,
      _ => 5,
    };
  }

  void _openMoreSheet() {
    final c = context.colors;
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      backgroundColor: c.cardBg,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (ctx) {
        return SafeArea(
          top: false,
          child: SingleChildScrollView(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(
                  'More Modules & Account',
                  style: Theme.of(ctx).textTheme.titleLarge,
                ),
                const SizedBox(height: 12),
                _MoreTile(
                  icon: Icons.assignment_outlined,
                  title: 'Internal Marks',
                  subtitle: 'Subject components, assessments & scores',
                  onTap: () {
                    Navigator.of(ctx).pop();
                    _navigateToTab('internals');
                  },
                ),
                if (ref.watch(remoteFeatureFlagsProvider).courseHandouts)
                  _MoreTile(
                    icon: Icons.library_books_outlined,
                    title: 'Course Handouts',
                    subtitle: 'Syllabus, COs, delivery plans & faculty',
                    onTap: () {
                      Navigator.of(ctx).pop();
                      _navigateToTab('handouts');
                    },
                  ),
                _MoreTile(
                  icon: Icons.school_outlined,
                  title: 'CGPA & Credits',
                  subtitle: 'Cumulative performance & privacy mask',
                  onTap: () {
                    Navigator.of(ctx).pop();
                    _navigateToTab('cgpa');
                  },
                ),
                _MoreTile(
                  icon: Icons.receipt_long_outlined,
                  title: 'Fee Payments',
                  subtitle: 'Verified payment history & receipts',
                  onTap: () {
                    Navigator.of(ctx).pop();
                    _navigateToTab('payments', subTab: 0);
                  },
                ),
                _MoreTile(
                  icon: Icons.account_balance_wallet_outlined,
                  title: 'Fee Structure',
                  subtitle: 'Semester, hostel, transport, fines & dues',
                  onTap: () {
                    Navigator.of(ctx).pop();
                    _navigateToTab('payments', subTab: 1);
                  },
                ),
                if (FeatureFlags.HOSTEL_OUTPASS_ENABLED)
                  _MoreTile(
                    icon: Icons.meeting_room_outlined,
                    title: 'Hostel Outpass',
                    subtitle: 'Hourly & multi-day outpasses, approvals & history',
                    onTap: () {
                      Navigator.of(ctx).pop();
                      _navigateToTab('outpass', subTab: 0);
                    },
                  ),
                _MoreTile(
                  icon: Icons.person_outline_rounded,
                  title: 'Student Profile',
                  subtitle: 'Overview, Discipline Issues & Courses History',
                  onTap: () {
                    Navigator.of(ctx).pop();
                    _navigateToTab('profile', subTab: 0);
                  },
                ),
                _MoreTile(
                  icon: Icons.tune_rounded,
                  title: 'Settings',
                  subtitle: 'Theme, 120Hz, Notifications V6 & Updates',
                  onTap: () {
                    Navigator.of(ctx).pop();
                    _navigateToTab('settings');
                  },
                ),
              ],
            ),
          ),
        );
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    ref.listen<AuthSession>(authControllerProvider, (prev, next) {
      if (next.isReauthRequired && next.reauthModalSeq > _shownReauthSeq) {
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (mounted) _maybeOpenQuickVerification(next);
        });
      } else if (prev != null && !prev.isAuthenticated && next.isAuthenticated) {
        ref.read(settingsControllerProvider.notifier).syncFromCloud();
        ref.read(notificationsControllerProvider.notifier).syncCloudAnnouncements();
      }
    });
    ref.listen<AppUpdateEvaluation?>(updateControllerProvider, (_, next) {
      if (next != null) {
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (mounted) _maybeShowUpdateSheet(next);
        });
      }
    });
    final currentTab = kWorkspaceTabs[_currentIndex];
    final session = ref.watch(authControllerProvider);
    final prefs = ref.watch(settingsControllerProvider);
    final profile = ref.watch(profileControllerProvider).profile;
    final unreadCount = ref.watch(notificationsControllerProvider.select((s) => s.unreadCount));
    final isDark = Theme.of(context).brightness == Brightness.dark;

    final fullName = (profile?.fullName ?? '').trim();
    final displayName = prefs.nickname.trim().isNotEmpty
        ? prefs.nickname.trim()
        : (fullName.isNotEmpty ? fullName : 'Student');

    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) {
          _handleBackPress();
        }
      },
      child: Scaffold(
        key: _scaffoldKey,
        backgroundColor: c.bgPrimary,
        appBar: AppBar(
          leading: IconButton(
            tooltip: 'Open workspace navigation',
            icon: const Icon(Icons.menu_rounded),
            onPressed: () => _scaffoldKey.currentState?.openDrawer(),
          ),
          titleSpacing: 0,
          title: Row(
            children: [
              Flexible(
                child: Text(
                  currentTab.label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700),
                ),
              ),
              if (currentTab.badge != null) ...[
                const SizedBox(width: 8),
                StatusPill(
                  label: currentTab.badge!,
                  backgroundColor: c.warningSoft,
                  foregroundColor: c.warning,
                ),
              ],
            ],
          ),
          actions: [
            IconButton(
              tooltip: 'Notifications',
              onPressed: () {
                Navigator.of(context).push(
                  MaterialPageRoute<void>(
                    fullscreenDialog: true,
                    builder: (_) => NotificationCenterSheet(
                      onNavigateTarget: (target) => _navigateToTab(target),
                    ),
                  ),
                );
              },
              icon: Badge(
                isLabelVisible: unreadCount > 0,
                label: Text('$unreadCount'),
                child: const Icon(Icons.notifications_none_rounded),
              ),
            ),
            IconButton(
              tooltip: isDark ? 'Switch to light theme' : 'Switch to dark theme',
              onPressed: () {
                ref.read(themeOverrideProvider.notifier).state =
                    isDark ? ThemeMode.light : ThemeMode.dark;
              },
              icon: Icon(
                isDark ? Icons.light_mode_outlined : Icons.dark_mode_outlined,
              ),
            ),
            Padding(
              padding: const EdgeInsets.only(right: 10, left: 2),
              child: InkWell(
                borderRadius: BorderRadius.circular(999),
                onTap: () => _navigateToTab('profile'),
                child: AttendlyAvatar(
                  photoUrl: profile?.photoUrl,
                  displayName: displayName,
                  size: 32,
                  borderWidth: 1.5,
                ),
              ),
            ),
          ],
        ),
        drawer: _WorkspaceDrawer(
          currentTabId: currentTab.id,
          displayName: displayName,
          studentId: session.activeStudentId,
          photoUrl: profile?.photoUrl,
          flags: ref.watch(remoteFeatureFlagsProvider),
          onSelectTab: (id) {
            Navigator.of(context).pop();
            _navigateToTab(id);
          },
          onLogout: () async {
            Navigator.of(context).pop();
            await ref.read(localNotificationServiceProvider).cancelAll();
            await ref.read(authControllerProvider.notifier).logout();
          },
        ),
        body: Column(
          children: [
            if (session.isOfflineMode || session.isReauthRequired)
              Material(
                color: session.isOfflineMode ? c.accentSoft : c.warningSoft,
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
                  child: Row(
                    children: [
                      Icon(
                        session.isOfflineMode
                            ? Icons.cloud_off_rounded
                            : Icons.verified_user_outlined,
                        size: 16,
                        color: session.isOfflineMode ? c.accentDark : c.warning,
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          session.isOfflineMode
                              ? 'Offline · Showing saved device cache'
                              : 'Session expired · Complete Quick Verification to refresh',
                          style: TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w600,
                            color: c.textPrimary,
                          ),
                        ),
                      ),
                      TextButton(
                        style: TextButton.styleFrom(
                          visualDensity: VisualDensity.compact,
                          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 2),
                        ),
                        onPressed: () {
                          if (session.isOfflineMode) {
                            ref.read(authControllerProvider.notifier).requestManualQuickVerification();
                          } else {
                            ref.read(authControllerProvider.notifier).requestManualQuickVerification();
                          }
                        },
                        child: Text(session.isOfflineMode ? 'Verify Online' : 'Verify'),
                      ),
                    ],
                  ),
                ),
              ),
            if (ref.watch(remoteFeatureFlagsProvider).maintenanceMode &&
                ref.watch(remoteFeatureFlagsProvider).maintenanceMessage.isNotEmpty)
              Container(
                width: double.infinity,
                color: c.warningSoft,
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                child: Text(
                  ref.watch(remoteFeatureFlagsProvider).maintenanceMessage,
                  style: TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w600,
                    color: c.warning,
                  ),
                ),
              ),
            Expanded(
              child: PageView(
                controller: _pageCtrl,
                physics: const ClampingScrollPhysics(),
                onPageChanged: _handleSwipePageChanged,
                children: [
                  OverviewScreen(onNavigateTab: (t) => _navigateToTab(t)),
                  const TimetableScreen(),
                  const AttendanceScreen(),
                  const BunkPlannerScreen(),
                  const InternalMarksScreen(),
                  const HandoutsScreen(),
                  const CgpaScreen(),
                  const ExamSeatingScreen(),
                  FeePaymentsScreen(initialSubTab: _paymentsSubTab),
                  if (FeatureFlags.HOSTEL_OUTPASS_ENABLED)
                    OutpassScreen(
                      initialSubTab: _outpassSubTab,
                      onSubTabChanged: (sub) {
                        _outpassSubTab = sub;
                        if (kWorkspaceTabs[_currentIndex].id == 'outpass') {
                          _history.push(NavHistoryEntry(tabId: 'outpass', subTab: sub));
                        }
                      },
                    ),
                  ProfileScreen(
                    initialSubTab: _profileSubTab,
                    onSubTabChanged: (sub) {
                      _profileSubTab = sub;
                      if (kWorkspaceTabs[_currentIndex].id == 'profile') {
                        _history.push(NavHistoryEntry(tabId: 'profile', subTab: sub));
                      }
                    },
                  ),
                  const SettingsScreen(),
                ],
              ),
            ),
          ],
        ),
        bottomNavigationBar: _AttendlyBottomBar(
          selectedIndex: _bottomNavIndexForCurrent(),
          onSelect: (idx) {
            switch (idx) {
              case 0:
                _navigateToTab('overview');
              case 1:
                _navigateToTab('timetable');
              case 2:
                _navigateToTab('attendance');
              case 3:
                _navigateToTab('bunk-planner');
              case 4:
                _navigateToTab('seating');
              default:
                _openMoreSheet();
            }
          },
        ),
      ),
    );
  }
}

class _AttendlyBottomBar extends StatelessWidget {
  const _AttendlyBottomBar({
    required this.selectedIndex,
    required this.onSelect,
  });

  final int selectedIndex;
  final ValueChanged<int> onSelect;

  static const _items = [
    (icon: Icons.dashboard_outlined, activeIcon: Icons.dashboard_rounded, label: 'Overview'),
    (icon: Icons.schedule_outlined, activeIcon: Icons.schedule_rounded, label: 'Timetable'),
    (icon: Icons.menu_book_outlined, activeIcon: Icons.menu_book_rounded, label: 'Attendance'),
    (icon: Icons.calculate_outlined, activeIcon: Icons.calculate_rounded, label: 'Bunk Planner'),
    (icon: Icons.event_seat_outlined, activeIcon: Icons.event_seat_rounded, label: 'Exam Seating'),
    (icon: Icons.grid_view_outlined, activeIcon: Icons.grid_view_rounded, label: 'More'),
  ];

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    return DecoratedBox(
      decoration: BoxDecoration(
        color: c.cardBg,
        border: Border(top: BorderSide(color: c.border, width: 1)),
      ),
      child: SafeArea(
        top: false,
        child: ConstrainedBox(
          constraints: const BoxConstraints(minHeight: 64),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 6),
            child: IntrinsicHeight(
              child: Row(
                children: [
                  for (var i = 0; i < _items.length; i++)
                    Expanded(
                      flex: i == selectedIndex ? 16 : 9,
                      child: InkWell(
                        borderRadius: BorderRadius.circular(14),
                        onTap: () => onSelect(i),
                        child: AnimatedContainer(
                          duration: const Duration(milliseconds: 180),
                          curve: Curves.easeOutCubic,
                          margin: const EdgeInsets.symmetric(horizontal: 1.5),
                          padding: EdgeInsets.symmetric(
                            horizontal: i == selectedIndex ? 6 : 2,
                            vertical: 4,
                          ),
                          decoration: BoxDecoration(
                            color: i == selectedIndex ? c.accentSoft : Colors.transparent,
                            borderRadius: BorderRadius.circular(14),
                          ),
                          child: Column(
                            mainAxisSize: MainAxisSize.min,
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: [
                              Icon(
                                i == selectedIndex ? _items[i].activeIcon : _items[i].icon,
                                size: 20,
                                color: i == selectedIndex ? c.accentDark : c.textSecondary,
                              ),
                              const SizedBox(height: 2),
                              Flexible(
                                child: FittedBox(
                                  fit: BoxFit.scaleDown,
                                  child: Text(
                                    _items[i].label,
                                    maxLines: 1,
                                    softWrap: false,
                                    style: TextStyle(
                                      fontSize: i == selectedIndex ? 10.5 : 9.5,
                                      fontWeight: i == selectedIndex
                                          ? FontWeight.w700
                                          : FontWeight.w500,
                                      color: i == selectedIndex
                                          ? c.accentDark
                                          : c.textSecondary,
                                    ),
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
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

class _MoreTile extends StatelessWidget {
  const _MoreTile({
    required this.icon,
    required this.title,
    required this.subtitle,
    required this.onTap,
  });

  final IconData icon;
  final String title;
  final String subtitle;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    return ListTile(
      dense: true,
      contentPadding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
      leading: Container(
        width: 38,
        height: 38,
        decoration: BoxDecoration(
          color: c.accentSoft,
          borderRadius: BorderRadius.circular(11),
        ),
        child: Icon(icon, color: c.accentDark, size: 20),
      ),
      title: Row(
        children: [
          Flexible(
            child: Text(
              title,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14),
            ),
          ),
        ],
      ),
      subtitle: Text(subtitle, style: Theme.of(context).textTheme.bodySmall),
      trailing: const Icon(Icons.chevron_right_rounded),
      onTap: onTap,
    );
  }
}

class _WorkspaceDrawer extends StatelessWidget {
  const _WorkspaceDrawer({
    required this.currentTabId,
    required this.displayName,
    required this.studentId,
    required this.photoUrl,
    required this.flags,
    required this.onSelectTab,
    required this.onLogout,
  });

  final String currentTabId;
  final String displayName;
  final String studentId;
  final String? photoUrl;
  final RemoteFeatureFlags flags;
  final void Function(String tabId) onSelectTab;
  final VoidCallback onLogout;

  bool _isVisible(WorkspaceTabMeta tab) {
    if (tab.id == 'handouts') return flags.courseHandouts;
    if (tab.id == 'internals') return flags.internalMarksBeta;
    return true;
  }

  IconData _iconFor(String id) => switch (id) {
        'overview' => Icons.dashboard_rounded,
        'timetable' => Icons.schedule_rounded,
        'attendance' => Icons.menu_book_rounded,
        'bunk-planner' => Icons.calculate_rounded,
        'internals' => Icons.assignment_rounded,
        'handouts' => Icons.library_books_rounded,
        'cgpa' => Icons.school_rounded,
        'seating' => Icons.event_seat_rounded,
        'payments' => Icons.account_balance_wallet_rounded,
        'outpass' => Icons.meeting_room_rounded,
        'profile' => Icons.person_rounded,
        _ => Icons.settings_rounded,
      };

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final maskedId = studentId.length > 4
        ? '••••${studentId.substring(studentId.length - 4)}'
        : studentId;

    return Drawer(
      backgroundColor: c.sidebar,
      child: SafeArea(
        child: Column(
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 14, 16, 12),
              child: Column(
                children: [
                  Row(
                    children: [
                      AttendlyAvatar(
                        photoUrl: photoUrl,
                        displayName: displayName,
                        size: 46,
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              displayName,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(
                                color: Colors.white,
                                fontWeight: FontWeight.w700,
                                fontSize: 15,
                              ),
                            ),
                            Text(
                              'ID $maskedId',
                              style: TextStyle(
                                color: Colors.white.withValues(alpha: 0.75),
                                fontSize: 12,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 10),
                  const AcademicSessionPill(compact: true, onDark: true),
                ],
              ),
            ),
            Divider(color: Colors.white.withValues(alpha: 0.14)),
            Expanded(
              child: ListView(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                children: [
                  for (final group in WorkspaceGroup.values)
                    if (kWorkspaceTabs.any((t) => t.group == group && _isVisible(t))) ...[
                      Padding(
                        padding: const EdgeInsets.fromLTRB(10, 10, 10, 4),
                        child: Text(
                          group.heading,
                          style: TextStyle(
                            fontSize: 10.5,
                            fontWeight: FontWeight.w800,
                            letterSpacing: 1.0,
                            color: Colors.white.withValues(alpha: 0.58),
                          ),
                        ),
                      ),
                      for (final tab in kWorkspaceTabs.where((t) => t.group == group && _isVisible(t)))
                      Padding(
                        padding: const EdgeInsets.only(bottom: 3),
                        child: ListTile(
                          dense: true,
                          selected: tab.id == currentTabId,
                          selectedTileColor: c.navActive,
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(14),
                          ),
                          leading: Icon(
                            _iconFor(tab.id),
                            color: tab.id == currentTabId
                                ? c.accentDark
                                : Colors.white.withValues(alpha: 0.85),
                            size: 20,
                          ),
                          title: Text(
                            tab.label,
                            style: TextStyle(
                              fontWeight: tab.id == currentTabId
                                  ? FontWeight.w700
                                  : FontWeight.w500,
                              color: tab.id == currentTabId
                                  ? c.textPrimary
                                  : Colors.white.withValues(alpha: 0.9),
                            ),
                          ),
                          trailing: tab.badge != null
                              ? StatusPill(
                                  label: tab.badge!,
                                  backgroundColor: c.warningSoft,
                                  foregroundColor: c.warning,
                                )
                              : null,
                          onTap: () => onSelectTab(tab.id),
                        ),
                      ),
                  ],
                ],
              ),
            ),
            Divider(color: Colors.white.withValues(alpha: 0.14)),
            ListTile(
              leading: Icon(Icons.logout_rounded, color: Colors.red.shade200),
              title: Text(
                'Logout',
                style: TextStyle(
                  color: Colors.red.shade200,
                  fontWeight: FontWeight.w700,
                ),
              ),
              onTap: onLogout,
            ),
          ],
        ),
      ),
    );
  }
}
