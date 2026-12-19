import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'app.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  // Cap in-memory image cache for low-memory Android devices to avoid OOM jank.
  PaintingBinding.instance.imageCache
    ..maximumSize = 80
    ..maximumSizeBytes = 32 << 20;
  runApp(const ProviderScope(child: KLAttendlyApp()));
}
