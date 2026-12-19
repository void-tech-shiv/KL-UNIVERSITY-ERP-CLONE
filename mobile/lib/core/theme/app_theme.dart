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
    bgPrimary: Color(0xFFDCEEF4),
    bgSecondary: Color(0xFFEDF6F9),
    sidebar: Color(0xFF244F63),
    sidebarHover: Color(0xFF32677D),
    navActive: Color(0xFFE7F5F8),
    cardBg: Color(0xFFFFFFFF),
    cardSubtle: Color(0xFFF5FAFC),
    textPrimary: Color(0xFF183746),
    textSecondary: Color(0xFF647D89),
    accent: Color(0xFF398DA5),
    accentDark: Color(0xFF2B7287),
    accentSoft: Color(0xFFE0F1F6),
    mint: Color(0xFFBDE9DD),
    mintInk: Color(0xFF176A56),
    lavender: Color(0xFFDDD9F6),
    lavenderInk: Color(0xFF4A3F9E),
    peach: Color(0xFFF9DDC9),
    peachInk: Color(0xFF9A5226),
    sky: Color(0xFFCDE8F7),
    skyInk: Color(0xFF226085),
    success: Color(0xFF299D82),
    successSoft: Color(0xFFE6F6F1),
    warning: Color(0xFFE5A547),
    warningSoft: Color(0xFFFDF5E6),
    danger: Color(0xFFDC6262),
    dangerSoft: Color(0xFFFDECEC),
    border: Color(0xFFD8E6EB),
    borderSubtle: Color(0xFFE7F0F4),
  );

  static const AttendlyColors dark = AttendlyColors(
    bgPrimary: Color(0xFF101F29),
    bgSecondary: Color(0xFF152834),
    sidebar: Color(0xFF102C3A),
    sidebarHover: Color(0xFF194053),
    navActive: Color(0xFF101F29),
    cardBg: Color(0xFF1A3544),
    cardSubtle: Color(0xFF152C39),
    textPrimary: Color(0xFFF1F8FC),
    textSecondary: Color(0xFFA5BCC9),
    accent: Color(0xFF67C1CF),
    accentDark: Color(0xFF52ABB9),
    accentSoft: Color(0x2967C1CF),
    mint: Color(0x3D299D82),
    mintInk: Color(0xFF84E4CB),
    lavender: Color(0x38A89BF5),
    lavenderInk: Color(0xFFCFC7FF),
    peach: Color(0x38E5A547),
    peachInk: Color(0xFFF9C695),
    sky: Color(0x3867C1CF),
    skyInk: Color(0xFF9DE0EE),
    success: Color(0xFF299D82),
    successSoft: Color(0x33299D82),
    warning: Color(0xFFE5A547),
    warningSoft: Color(0x33E5A547),
    danger: Color(0xFFDC6262),
    dangerSoft: Color(0x38DC6262),
    border: Color(0xFF26485A),
    borderSubtle: Color(0xFF203E4E),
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
          borderRadius: BorderRadius.circular(18),
          side: BorderSide(color: c.border, width: 1),
        ),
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
