import 'dart:math' as math;

enum LtpsPart { l, t, p, s }

extension LtpsPartX on LtpsPart {
  String get code => switch (this) {
        LtpsPart.l => 'L',
        LtpsPart.t => 'T',
        LtpsPart.p => 'P',
        LtpsPart.s => 'S',
      };

  String get fullName => switch (this) {
        LtpsPart.l => 'Lecture',
        LtpsPart.t => 'Tutorial',
        LtpsPart.p => 'Practical',
        LtpsPart.s => 'Skill',
      };

  double get weight => switch (this) {
        LtpsPart.l => 1.0,
        LtpsPart.t => 0.5,
        LtpsPart.p => 0.5,
        LtpsPart.s => 0.25,
      };

  static LtpsPart? tryParse(String? raw) {
    switch ((raw ?? '').trim().toUpperCase()) {
      case 'L':
      case 'LECTURE':
        return LtpsPart.l;
      case 'T':
      case 'TUTORIAL':
        return LtpsPart.t;
      case 'P':
      case 'PRACTICAL':
        return LtpsPart.p;
      case 'S':
      case 'SKILL':
        return LtpsPart.s;
      default:
        return null;
    }
  }
}

class ComponentCount {
  const ComponentCount({required this.attended, required this.conducted});

  final int attended;
  final int conducted;

  factory ComponentCount.fromJson(Map<String, dynamic> json) => ComponentCount(
        attended: (json['attended'] as num?)?.toInt() ?? 0,
        conducted: (json['conducted'] as num?)?.toInt() ?? 0,
      );

  Map<String, dynamic> toJson() => {
        'attended': attended,
        'conducted': conducted,
      };
}

class WeightedTotals {
  const WeightedTotals({
    required this.weightedAttended,
    required this.weightedConducted,
    required this.percentage,
  });

  final double weightedAttended;
  final double weightedConducted;
  final double? percentage;
}

class ComponentProjection {
  const ComponentProjection({
    required this.canMiss,
    required this.mustAttend,
  });

  final int canMiss;
  final int? mustAttend;
}

class LtpsCalculator {
  LtpsCalculator._();

  static WeightedTotals totals(Map<LtpsPart, ComponentCount> components) {
    var a = 0.0;
    var t = 0.0;
    for (final part in LtpsPart.values) {
      final count = components[part];
      if (count != null) {
        a += count.attended * part.weight;
        t += count.conducted * part.weight;
      }
    }
    return WeightedTotals(
      weightedAttended: a,
      weightedConducted: t,
      percentage: t > 0 ? (100.0 * a / t) : null,
    );
  }

  /// Exact parity with frontend/lib/calculator.ts projection()
  static ComponentProjection projection({
    required double weightedAttended,
    required double weightedConducted,
    required double targetPercent,
    required LtpsPart part,
  }) {
    if (weightedConducted <= 0 || targetPercent <= 0 || targetPercent >= 100) {
      if (weightedConducted <= 0) {
        return const ComponentProjection(canMiss: 0, mustAttend: null);
      }
    }
    final p = targetPercent / 100.0;
    final w = part.weight;
    final canMiss = p > 0
        ? math.max(0, ((weightedAttended / p - weightedConducted) / w + 1e-9).floor())
        : 0;
    final mustAttend = weightedAttended / weightedConducted >= p - 1e-12
        ? 0
        : (1.0 - p) > 1e-12
            ? math.max(0, ((p * weightedConducted - weightedAttended) / (w * (1.0 - p)) - 1e-9).ceil())
            : null;
    return ComponentProjection(canMiss: canMiss, mustAttend: mustAttend);
  }

  static String formatPct(double? p) => p == null ? '—' : '${p.toStringAsFixed(2)}%';
}
