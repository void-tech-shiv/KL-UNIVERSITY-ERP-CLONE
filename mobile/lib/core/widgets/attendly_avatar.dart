import 'dart:convert';
import 'dart:typed_data';

import 'package:material_ui/material_ui.dart';

import '../theme/app_theme.dart';

/// Circular white-backed avatar matching KLAttendly avatar fix (#19):
/// always uses a solid white fill, cyan border, BoxFit.contain to prevent zooming/side-gaps,
/// and falls back cleanly to student initials when no photo data URI is available.
class AttendlyAvatar extends StatelessWidget {
  const AttendlyAvatar({
    super.key,
    required this.photoUrl,
    required this.displayName,
    this.size = 44,
    this.borderWidth = 2,
  });

  final String? photoUrl;
  final String displayName;
  final double size;
  final double borderWidth;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final bytes = _decodeDataUri(photoUrl);

    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        color: Colors.white,
        border: Border.all(color: c.accent, width: borderWidth),
      ),
      clipBehavior: Clip.antiAlias,
      child: bytes != null
          ? Image.memory(
              bytes,
              fit: BoxFit.contain,
              alignment: Alignment.center,
              gaplessPlayback: true,
              errorBuilder: (_, _, _) => _InitialsFallback(name: displayName, size: size),
            )
          : _InitialsFallback(name: displayName, size: size),
    );
  }

  static Uint8List? _decodeDataUri(String? raw) {
    if (raw == null) return null;
    final trimmed = raw.trim();
    if (!trimmed.startsWith('data:')) return null;
    final comma = trimmed.indexOf(',');
    if (comma <= 5) return null;
    final header = trimmed.substring(5, comma).toLowerCase().replaceAll(' ', '');
    if (!header.startsWith('image/') || !header.contains(';base64')) return null;
    try {
      return base64Decode(trimmed.substring(comma + 1).trim());
    } catch (_) {
      return null;
    }
  }
}

class _InitialsFallback extends StatelessWidget {
  const _InitialsFallback({required this.name, required this.size});

  final String name;
  final double size;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final parts = name.trim().split(RegExp(r'\s+')).where((e) => e.isNotEmpty).toList();
    String initials = 'KL';
    if (parts.length >= 2) {
      initials = '${parts.first[0]}${parts.last[0]}'.toUpperCase();
    } else if (parts.isNotEmpty) {
      initials = parts.first.substring(0, parts.first.length >= 2 ? 2 : 1).toUpperCase();
    }
    return Container(
      color: c.accentSoft,
      alignment: Alignment.center,
      child: Text(
        initials,
        style: TextStyle(
          fontSize: size * 0.34,
          fontWeight: FontWeight.w700,
          color: c.accentDark,
        ),
      ),
    );
  }
}
