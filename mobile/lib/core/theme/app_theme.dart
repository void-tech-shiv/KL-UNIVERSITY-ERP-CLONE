import 'package:material_ui/material_ui.dart';

/// Semantic color palette matching KLAttendly web & desktop tokens (`globals.css`).
@immutable
class AttendlyColors extends ThemeExtension<AttendlyColors> {
  const AttendlyColors({
    required this.bgPrimary,
    required this.bgSecondary,
    required this.sidebar,
    required this.sidebarHover,
    required this.navActive,
    required this.cardBg,
    required this.cardSubtle,
    required this.textPrimary,
    required this.textSecondary,
    required this.accent,
    required this.accentDark,
    required this.accentSoft,
    required this.mint,
    required this.mintInk,
    required this.lavender,
    required this.lavenderInk,
    required this.peach,
    required this.peachInk,
    required this.sky,
    required this.skyInk,
    required this.success,
    required this.successSoft,
    required this.warning,
    required this.warningSoft,
    required this.danger,
    required this.dangerSoft,
    required this.border,
    required this.borderSubtle,
  });

  final Color bgPrimary;
  final Color bgSecondary;
  final Color sidebar;
  final Color sidebarHover;
  final Color navActive;
  final Color cardBg;
  final Color cardSubtle;
  final Color textPrimary;
  final Color textSecondary;
  final Color accent;
  final Color accentDark;
  final Color accentSoft;
  final Color mint;
  final Color mintInk;
  final Color lavender;
  final Color lavenderInk;
  final Color peach;
  final Color peachInk;
  final Color sky;
  final Color skyInk;
  final Color success;
  final Color successSoft;
  final Color warning;
  final Color warningSoft;
  final Color danger;
  final Color dangerSoft;
  final Color border;
  final Color borderSubtle;

  static const AttendlyColors light = AttendlyColors(
    bgPrimary: Color(0xFFF7F9FC),
    bgSecondary: Color(0xFFF1F5F9),
    sidebar: Color(0xFF0F171F),
    sidebarHover: Color(0xFF192734),
    navActive: Color(0xFFE6F4F1),
    cardBg: Color(0xFFFFFFFF),
    cardSubtle: Color(0xFFF1F5F9),
    textPrimary: Color(0xFF0F172A),
    textSecondary: Color(0xFF64748B),
    accent: Color(0xFF0F766E),
    accentDark: Color(0xFF0D5C56),
    accentSoft: Color(0xFFE6F4F1),
    mint: Color(0xFFDCFCE7),
    mintInk: Color(0xFF065F46),
    lavender: Color(0xFFEFF6FF),
    lavenderInk: Color(0xFF1D4ED8),
    peach: Color(0xFFFEF3C7),
    peachInk: Color(0xFF92400E),
    sky: Color(0xFFE0F2FE),
    skyInk: Color(0xFF0369A1),
    success: Color(0xFF16A34A),
    successSoft: Color(0xFFECFDF5),
    warning: Color(0xFFB45309),
    warningSoft: Color(0xFFFEF3C7),
    danger: Color(0xFFDC2626),
    dangerSoft: Color(0xFFFEF2F2),
    border: Color(0xFFE2E8F0),
    borderSubtle: Color(0xFFEEF2F6),
  );

  static const AttendlyColors dark = AttendlyColors(
    bgPrimary: Color(0xFF0B1117),
    bgSecondary: Color(0xFF0F171F),
    sidebar: Color(0xFF0F171F),
    sidebarHover: Color(0xFF192734),
    navActive: Color(0xFF192734),
    cardBg: Color(0xFF141F29),
    cardSubtle: Color(0xFF192734),
    textPrimary: Color(0xFFF1F5F9),
    textSecondary: Color(0xFF94A3B8),
    accent: Color(0xFF2DD4BF),
    accentDark: Color(0xFF14B8A6),
    accentSoft: Color(0x242DD4BF),
    mint: Color(0x2910B981),
    mintInk: Color(0xFF34D399),
    lavender: Color(0x2960A5FA),
    lavenderInk: Color(0xFF93C5FD),
    peach: Color(0x29F59E0B),
    peachInk: Color(0xFFFBBF24),
    sky: Color(0x2938BDF8),
    skyInk: Color(0xFF7DD3FC),
    success: Color(0xFF34D399),
    successSoft: Color(0x2410B981),
    warning: Color(0xFFFBBF24),
    warningSoft: Color(0x24F59E0B),
    danger: Color(0xFFF87171),
    dangerSoft: Color(0x24EF4444),
    border: Color(0xFF253442),
    borderSubtle: Color(0xFF1B2734),
  );

  @override
  AttendlyColors copyWith({
    Color? bgPrimary,
    Color? bgSecondary,
    Color? sidebar,
    Color? sidebarHover,
    Color? navActive,
    Color? cardBg,
    Color? cardSubtle,
    Color? textPrimary,
    Color? textSecondary,
    Color? accent,
    Color? accentDark,
    Color? accentSoft,
    Color? mint,
    Color? mintInk,
    Color? lavender,
    Color? lavenderInk,
    Color? peach,
    Color? peachInk,
    Color? sky,
    Color? skyInk,
    Color? success,
    Color? successSoft,
    Color? warning,
    Color? warningSoft,
    Color? danger,
    Color? dangerSoft,
    Color? border,
    Color? borderSubtle,
  }) {
    return AttendlyColors(
      bgPrimary: bgPrimary ?? this.bgPrimary,
      bgSecondary: bgSecondary ?? this.bgSecondary,
      sidebar: sidebar ?? this.sidebar,
      sidebarHover: sidebarHover ?? this.sidebarHover,
      navActive: navActive ?? this.navActive,
      cardBg: cardBg ?? this.cardBg,
      cardSubtle: cardSubtle ?? this.cardSubtle,
      textPrimary: textPrimary ?? this.textPrimary,
      textSecondary: textSecondary ?? this.textSecondary,
      accent: accent ?? this.accent,
      accentDark: accentDark ?? this.accentDark,
      accentSoft: accentSoft ?? this.accentSoft,
      mint: mint ?? this.mint,
      mintInk: mintInk ?? this.mintInk,
      lavender: lavender ?? this.lavender,
      lavenderInk: lavenderInk ?? this.lavenderInk,
      peach: peach ?? this.peach,
      peachInk: peachInk ?? this.peachInk,
      sky: sky ?? this.sky,
      skyInk: skyInk ?? this.skyInk,
      success: success ?? this.success,
      successSoft: successSoft ?? this.successSoft,
      warning: warning ?? this.warning,
      warningSoft: warningSoft ?? this.warningSoft,
      danger: danger ?? this.danger,
      dangerSoft: dangerSoft ?? this.dangerSoft,
      border: border ?? this.border,
      borderSubtle: borderSubtle ?? this.borderSubtle,
    );
  }

  @override
  AttendlyColors lerp(ThemeExtension<AttendlyColors>? other, double t) {
    if (other is! AttendlyColors) return this;
    return AttendlyColors(
      bgPrimary: Color.lerp(bgPrimary, other.bgPrimary, t)!,
      bgSecondary: Color.lerp(bgSecondary, other.bgSecondary, t)!,
      sidebar: Color.lerp(sidebar, other.sidebar, t)!,
      sidebarHover: Color.lerp(sidebarHover, other.sidebarHover, t)!,
      navActive: Color.lerp(navActive, other.navActive, t)!,
      cardBg: Color.lerp(cardBg, other.cardBg, t)!,
      cardSubtle: Color.lerp(cardSubtle, other.cardSubtle, t)!,
      textPrimary: Color.lerp(textPrimary, other.textPrimary, t)!,
      textSecondary: Color.lerp(textSecondary, other.textSecondary, t)!,
      accent: Color.lerp(accent, other.accent, t)!,
      accentDark: Color.lerp(accentDark, other.accentDark, t)!,
      accentSoft: Color.lerp(accentSoft, other.accentSoft, t)!,
      mint: Color.lerp(mint, other.mint, t)!,
      mintInk: Color.lerp(mintInk, other.mintInk, t)!,
      lavender: Color.lerp(lavender, other.lavender, t)!,
      lavenderInk: Color.lerp(lavenderInk, other.lavenderInk, t)!,
      peach: Color.lerp(peach, other.peach, t)!,
      peachInk: Color.lerp(peachInk, other.peachInk, t)!,
      sky: Color.lerp(sky, other.sky, t)!,
      skyInk: Color.lerp(skyInk, other.skyInk, t)!,
      success: Color.lerp(success, other.success, t)!,
      successSoft: Color.lerp(successSoft, other.successSoft, t)!,
      warning: Color.lerp(warning, other.warning, t)!,
      warningSoft: Color.lerp(warningSoft, other.warningSoft, t)!,
      danger: Color.lerp(danger, other.danger, t)!,
      dangerSoft: Color.lerp(dangerSoft, other.dangerSoft, t)!,
      border: Color.lerp(border, other.border, t)!,
      borderSubtle: Color.lerp(borderSubtle, other.borderSubtle, t)!,
    );
  }
}

extension AttendlyThemeContext on BuildContext {
  AttendlyColors get colors =>
      Theme.of(this).extension<AttendlyColors>() ?? AttendlyColors.light;
}

class AppTheme {
  AppTheme._();

  static ThemeData light() => _build(Brightness.light, AttendlyColors.light);
  static ThemeData dark() => _build(Brightness.dark, AttendlyColors.dark);

  static ThemeData _build(Brightness brightness, AttendlyColors c) {
    final isDark = brightness == Brightness.dark;
    final scheme = ColorScheme(
      brightness: brightness,
      primary: c.accent,
      onPrimary: isDark ? const Color(0xFF0A2029) : Colors.white,
      primaryContainer: c.accentSoft,
      onPrimaryContainer: c.textPrimary,
      secondary: c.success,
      onSecondary: Colors.white,
      secondaryContainer: c.mint,
      onSecondaryContainer: c.mintInk,
      tertiary: c.lavenderInk,
      onTertiary: Colors.white,
      tertiaryContainer: c.lavender,
      onTertiaryContainer: c.lavenderInk,
      error: c.danger,
      onError: Colors.white,
      errorContainer: c.dangerSoft,
      onErrorContainer: c.danger,
      surface: c.cardBg,
      onSurface: c.textPrimary,
      surfaceContainerHighest: c.bgSecondary,
      onSurfaceVariant: c.textSecondary,
      outline: c.border,
      outlineVariant: c.borderSubtle,
    );

    return ThemeData(
      useMaterial3: true,
      fontFamily: 'Inter',
      brightness: brightness,
      colorScheme: scheme,
      scaffoldBackgroundColor: c.bgPrimary,
      extensions: [c],
      pageTransitionsTheme: const PageTransitionsTheme(
        builders: {
          TargetPlatform.android: PredictiveBackPageTransitionsBuilder(),
        },
      ),
      cardTheme: CardThemeData(
        color: c.cardBg,
        elevation: 0,
        margin: EdgeInsets.zero,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(14),
          side: BorderSide(color: c.border, width: 1),
        ),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          minimumSize: const Size(0, 46),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
          textStyle: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600),
        ),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          minimumSize: const Size(0, 46),
          side: BorderSide(color: c.border),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
          textStyle: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600),
        ),
      ),
      chipTheme: ChipThemeData(
        backgroundColor: c.cardSubtle,
        selectedColor: c.accentSoft,
        side: BorderSide(color: c.border),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
        labelStyle: TextStyle(fontSize: 13, fontWeight: FontWeight.w500, color: c.textPrimary),
      ),
      bottomSheetTheme: BottomSheetThemeData(
        backgroundColor: c.cardBg,
        surfaceTintColor: Colors.transparent,
        shape: const RoundedRectangleBorder(
          borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
        ),
      ),
      dialogTheme: DialogThemeData(
        backgroundColor: c.cardBg,
        surfaceTintColor: Colors.transparent,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(20),
          side: BorderSide(color: c.border),
        ),
      ),
      snackBarTheme: SnackBarThemeData(
        behavior: SnackBarBehavior.floating,
        backgroundColor: isDark ? const Color(0xFF1E293B) : const Color(0xFF0F172A),
        contentTextStyle: const TextStyle(color: Colors.white, fontSize: 13.5),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
      ),
      appBarTheme: AppBarTheme(
        backgroundColor: c.cardBg,
        foregroundColor: c.textPrimary,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        scrolledUnderElevation: 0,
      ),
      navigationBarTheme: NavigationBarThemeData(
        backgroundColor: c.cardBg,
        surfaceTintColor: Colors.transparent,
        indicatorColor: c.accentSoft,
        elevation: 0,
        height: 66,
        labelTextStyle: WidgetStateProperty.resolveWith((states) {
          final selected = states.contains(WidgetState.selected);
          return TextStyle(
            fontSize: 11,
            fontWeight: selected ? FontWeight.w700 : FontWeight.w500,
            color: selected ? c.accent : c.textSecondary,
          );
        }),
        iconTheme: WidgetStateProperty.resolveWith((states) {
          final selected = states.contains(WidgetState.selected);
          return IconThemeData(
            size: 22,
            color: selected ? c.accent : c.textSecondary,
          );
        }),
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: c.cardSubtle,
        contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(14),
          borderSide: BorderSide(color: c.border),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(14),
          borderSide: BorderSide(color: c.border),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(14),
          borderSide: BorderSide(color: c.accent, width: 1.5),
        ),
      ),
      dividerTheme: DividerThemeData(color: c.borderSubtle, thickness: 1, space: 1),
      textTheme: TextTheme(
        headlineMedium: TextStyle(
          fontSize: 22,
          fontWeight: FontWeight.w700,
          letterSpacing: -0.3,
          color: c.textPrimary,
        ),
        titleLarge: TextStyle(
          fontSize: 17,
          fontWeight: FontWeight.w700,
          color: c.textPrimary,
        ),
        titleMedium: TextStyle(
          fontSize: 15,
          fontWeight: FontWeight.w600,
          color: c.textPrimary,
        ),
        bodyMedium: TextStyle(
          fontSize: 14,
          fontWeight: FontWeight.w400,
          color: c.textPrimary,
        ),
        bodySmall: TextStyle(
          fontSize: 12,
          fontWeight: FontWeight.w500,
          color: c.textSecondary,
        ),
      ),
    );
  }
}
