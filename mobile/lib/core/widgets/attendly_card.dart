import 'package:material_ui/material_ui.dart';

import '../theme/app_theme.dart';
import '../theme/attendly_tokens.dart';

class AttendlyCard extends StatelessWidget {
  const AttendlyCard({
    super.key,
    required this.child,
    this.padding = const EdgeInsets.all(14),
    this.color,
    this.borderColor,
    this.radius = AttendlyRadii.card,
    this.onTap,
  });

  final Widget child;
  final EdgeInsetsGeometry padding;
  final Color? color;
  final Color? borderColor;
  final double radius;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final body = Padding(
      padding: padding,
      child: child,
    );
    return Material(
      color: color ?? c.cardBg,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(radius),
        side: BorderSide(color: borderColor ?? c.border, width: 1),
      ),
      clipBehavior: Clip.antiAlias,
      child: onTap != null
          ? InkWell(
              onTap: onTap,
              borderRadius: BorderRadius.circular(radius),
              child: body,
            )
          : body,
    );
  }
}

class StatusPill extends StatelessWidget {
  const StatusPill({
    super.key,
    required this.label,
    required this.backgroundColor,
    required this.foregroundColor,
    this.icon,
  });

  final String label;
  final Color backgroundColor;
  final Color foregroundColor;
  final IconData? icon;

  factory StatusPill.success(BuildContext context, String label, {IconData? icon}) {
    final c = context.colors;
    return StatusPill(
      label: label,
      backgroundColor: c.successSoft,
      foregroundColor: c.success,
      icon: icon,
    );
  }

  factory StatusPill.warning(BuildContext context, String label, {IconData? icon}) {
    final c = context.colors;
    return StatusPill(
      label: label,
      backgroundColor: c.warningSoft,
      foregroundColor: c.warning,
      icon: icon,
    );
  }

  factory StatusPill.danger(BuildContext context, String label, {IconData? icon}) {
    final c = context.colors;
    return StatusPill(
      label: label,
      backgroundColor: c.dangerSoft,
      foregroundColor: c.danger,
      icon: icon,
    );
  }

  factory StatusPill.info(BuildContext context, String label, {IconData? icon}) {
    final c = context.colors;
    return StatusPill(
      label: label,
      backgroundColor: c.sky,
      foregroundColor: c.skyInk,
      icon: icon,
    );
  }

  factory StatusPill.neutral(BuildContext context, String label, {IconData? icon}) {
    final c = context.colors;
    return StatusPill(
      label: label,
      backgroundColor: c.cardSubtle,
      foregroundColor: c.textSecondary,
      icon: icon,
    );
  }

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
      decoration: BoxDecoration(
        color: backgroundColor,
        borderRadius: BorderRadius.circular(AttendlyRadii.pill),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (icon != null) ...[
            Icon(icon, size: 12, color: foregroundColor),
            const SizedBox(width: 4),
          ],
          Flexible(
            child: Text(
              label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(
                fontSize: 12,
                fontWeight: FontWeight.w600,
                color: foregroundColor,
              ),
            ),
          ),
        ],
      ),
    );
  }
}
