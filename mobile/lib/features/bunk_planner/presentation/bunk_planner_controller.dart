import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../attendance/presentation/attendance_controller.dart';
import '../../auth/presentation/auth_controller.dart';
import '../../timetable/presentation/timetable_controller.dart';
import '../domain/bunk_planner_engine.dart';
import '../domain/bunk_planner_models.dart';

class BunkPlannerState {
  const BunkPlannerState({
    this.preset = PlannerDatePreset.today,
    this.customStartIso = '',
    this.customEndIso = '',
    this.actionsByItemId = const {},
  });

  final PlannerDatePreset preset;
  final String customStartIso;
  final String customEndIso;
  final Map<String, PlanAction> actionsByItemId;

  BunkPlannerState copyWith({
    PlannerDatePreset? preset,
    String? customStartIso,
    String? customEndIso,
    Map<String, PlanAction>? actionsByItemId,
  }) {
    return BunkPlannerState(
      preset: preset ?? this.preset,
      customStartIso: customStartIso ?? this.customStartIso,
      customEndIso: customEndIso ?? this.customEndIso,
      actionsByItemId: actionsByItemId ?? this.actionsByItemId,
    );
  }
}

class BunkPlannerController extends StateNotifier<BunkPlannerState> {
  BunkPlannerController() : super(const BunkPlannerState());

  void setPreset(PlannerDatePreset preset) {
    state = state.copyWith(preset: preset);
  }

  void setCustomRange(String startIso, String endIso) {
    state = state.copyWith(
      preset: PlannerDatePreset.custom,
      customStartIso: startIso,
      customEndIso: endIso,
    );
  }

  void setItemAction(String itemId, PlanAction action) {
    final next = Map<String, PlanAction>.from(state.actionsByItemId);
    if (action == PlanAction.unplanned) {
      next.remove(itemId);
    } else {
      next[itemId] = action;
    }
    state = state.copyWith(actionsByItemId: next);
  }

  void setDayAction(List<PlannedClassItem> dayItems, PlanAction action) {
    final next = Map<String, PlanAction>.from(state.actionsByItemId);
    for (final item in dayItems) {
      if (action == PlanAction.unplanned) {
        next.remove(item.id);
      } else {
        next[item.id] = action;
      }
    }
    state = state.copyWith(actionsByItemId: next);
  }

  void resetAll() {
    state = state.copyWith(actionsByItemId: const {});
  }
}

final bunkPlannerControllerProvider =
    StateNotifierProvider<BunkPlannerController, BunkPlannerState>((ref) {
  ref.watch(authControllerProvider.select((s) => s.activeStudentId));
  return BunkPlannerController();
});

final bunkSimulationProvider = Provider<PlannerSimulationResult?>((ref) {
  final planner = ref.watch(bunkPlannerControllerProvider);
  final att = ref.watch(attendanceControllerProvider);
  final tt = ref.watch(timetableControllerProvider);

  if (att.report == null || tt.report == null) return null;

  final range = BunkPlannerEngine.resolveDateRange(
    preset: planner.preset,
    customStartIso: planner.customStartIso,
    customEndIso: planner.customEndIso,
  );

  return BunkPlannerEngine.simulate(
    attendanceCourses: att.report!.courses,
    timetable: tt.report!,
    dates: range.dates,
    rangeCapped: range.capped,
    actionsByItemId: planner.actionsByItemId,
    targetPercent: att.targetPercent,
  );
});
