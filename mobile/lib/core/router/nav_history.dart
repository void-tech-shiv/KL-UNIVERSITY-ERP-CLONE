import 'package:flutter/foundation.dart';

import '../config/feature_flags.dart';

enum WorkspaceGroup {
  main('MAIN'),
  financial('FINANCIAL'),
  hostelServices('HOSTEL SERVICES'),
  account('ACCOUNT');

  const WorkspaceGroup(this.heading);
  final String heading;
}

@immutable
class WorkspaceTabMeta {
  const WorkspaceTabMeta({
    required this.id,
    required this.label,
    required this.group,
    this.badge,
  });

  final String id;
  final String label;
  final WorkspaceGroup group;
  final String? badge;
}

const List<WorkspaceTabMeta> _baseTabs = [
  WorkspaceTabMeta(id: 'overview', label: 'Overview', group: WorkspaceGroup.main),
  WorkspaceTabMeta(id: 'timetable', label: 'Timetable', group: WorkspaceGroup.main),
  WorkspaceTabMeta(id: 'attendance', label: 'Attendance', group: WorkspaceGroup.main),
  WorkspaceTabMeta(id: 'bunk-planner', label: 'Bunk Planner', group: WorkspaceGroup.main),
  WorkspaceTabMeta(
    id: 'internals',
    label: 'Internal Marks',
    group: WorkspaceGroup.main,
  ),
  WorkspaceTabMeta(id: 'handouts', label: 'Course Handouts', group: WorkspaceGroup.main),
  WorkspaceTabMeta(id: 'cgpa', label: 'CGPA', group: WorkspaceGroup.main),
  WorkspaceTabMeta(id: 'seating', label: 'Exam Seating', group: WorkspaceGroup.main),
  WorkspaceTabMeta(id: 'payments', label: 'Fee Payments', group: WorkspaceGroup.financial),
  WorkspaceTabMeta(id: 'profile', label: 'Profile', group: WorkspaceGroup.account),
  WorkspaceTabMeta(id: 'settings', label: 'Settings', group: WorkspaceGroup.account),
];

// Append the optional page so an asynchronous flag refresh can never change
// the page index of Profile, Settings or any other permanent destination.
const List<WorkspaceTabMeta> kAllWorkspaceTabs = [
  ..._baseTabs,
  WorkspaceTabMeta(
    id: 'outpass',
    label: 'Hostel Outpass',
    group: WorkspaceGroup.hostelServices,
  ),
];
const kWorkspaceTabs = FeatureFlags.HOSTEL_OUTPASS_ENABLED ? kAllWorkspaceTabs : _baseTabs;

@immutable
class NavHistoryEntry {
  const NavHistoryEntry({required this.tabId, this.subTab = 0});

  final String tabId;
  final int subTab;

  static bool _supportsSubTab(String tabId) =>
      tabId == 'profile' || tabId == 'payments' || tabId == 'outpass';

  @override
  bool operator ==(Object other) =>
      other is NavHistoryEntry &&
      other.tabId == tabId &&
      (!_supportsSubTab(tabId) || other.subTab == subTab);

  @override
  int get hashCode =>
      Object.hash(tabId, _supportsSubTab(tabId) ? subTab : 0);
}

/// Chronological navigation history stack supporting hardware back button & swipe navigation.
class NavHistoryStack {
  NavHistoryStack({this.maxEntries = 60, this.tabs = kWorkspaceTabs})
      : _entries = [const NavHistoryEntry(tabId: 'overview')];

  final int maxEntries;
  final List<WorkspaceTabMeta> tabs;
  final List<NavHistoryEntry> _entries;

  List<NavHistoryEntry> get entries => List.unmodifiable(_entries);
  NavHistoryEntry get current => _entries.last;

  static int indexOfTab(String tabId, {List<WorkspaceTabMeta> tabs = kWorkspaceTabs}) {
    final idx = tabs.indexWhere((t) => t.id == tabId);
    return idx >= 0 ? idx : 0;
  }

  void push(NavHistoryEntry next) {
    final normalized = NavHistoryEntry(
      tabId: tabs.any((t) => t.id == next.tabId) ? next.tabId : 'overview',
      subTab: next.tabId == 'profile'
          ? next.subTab.clamp(0, 2)
          : (next.tabId == 'payments'
              ? next.subTab.clamp(0, 1)
              : (next.tabId == 'outpass' ? next.subTab.clamp(0, 4) : 0)),
    );
    if (_entries.isNotEmpty && _entries.last == normalized) return;
    _entries.add(normalized);
    if (_entries.length > maxEntries) {
      _entries.removeAt(1); // Keep Overview anchored at index 0
    }
  }

  ({bool atRoot, NavHistoryEntry current}) pop() {
    if (_entries.length > 1) {
      _entries.removeLast();
      return (atRoot: false, current: _entries.last);
    }
    if (_entries.first.tabId != 'overview' || _entries.first.subTab != 0) {
      _entries
        ..clear()
        ..add(const NavHistoryEntry(tabId: 'overview'));
      return (atRoot: false, current: _entries.first);
    }
    return (atRoot: true, current: _entries.first);
  }

  void resetToRoot() {
    _entries
      ..clear()
      ..add(const NavHistoryEntry(tabId: 'overview'));
  }
}

class DoubleBackExitTracker {
  DoubleBackExitTracker({this.windowMs = 2000});

  final int windowMs;
  int _lastBackMs = 0;

  bool handleRootBack([int? nowMs]) {
    final now = nowMs ?? DateTime.now().millisecondsSinceEpoch;
    if (_lastBackMs > 0 && (now - _lastBackMs) <= windowMs) {
      _lastBackMs = 0;
      return true;
    }
    _lastBackMs = now;
    return false;
  }
}
