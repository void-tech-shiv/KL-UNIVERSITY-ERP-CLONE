import 'package:material_ui/material_ui.dart';

/// Centralized V10 design tokens (4/8px spacing scale, radius scale, motion durations).
abstract final class AttendlySpacing {
  static const double xxs = 4;
  static const double xs = 8;
  static const double sm = 12;
  static const double md = 16;
  static const double lg = 20;
  static const double xl = 24;
  static const double xxl = 32;
  static const double section = 40;
}

abstract final class AttendlyRadii {
  static const double control = 8;
  static const double button = 10;
  static const double card = 14;
  static const double panel = 16;
  static const double dialog = 20;
  static const double pill = 999;
}

abstract final class AttendlyMotion {
  static const Duration fast = Duration(milliseconds: 140);
  static const Duration small = Duration(milliseconds: 180);
  static const Duration page = Duration(milliseconds: 220);
  static const Duration modal = Duration(milliseconds: 250);
  static const Curve ease = Curves.easeOutCubic;
}

abstract final class AttendlyType {
  static const List<FontFeature> tabular = [FontFeature.tabularFigures()];

  static TextStyle stat(BuildContext context, {Color? color}) => TextStyle(
        fontSize: 30,
        height: 1.1,
        fontWeight: FontWeight.w700,
        letterSpacing: -0.6,
        fontFeatures: tabular,
        color: color,
      );

  static TextStyle sectionTitle(BuildContext context, {Color? color}) => TextStyle(
        fontSize: 18,
        height: 1.25,
        fontWeight: FontWeight.w600,
        letterSpacing: -0.3,
        color: color,
      );

  static TextStyle cardTitle(BuildContext context, {Color? color}) => TextStyle(
        fontSize: 15,
        height: 1.3,
        fontWeight: FontWeight.w600,
        letterSpacing: -0.15,
        color: color,
      );
}
