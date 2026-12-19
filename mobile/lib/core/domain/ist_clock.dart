/// Asia/Kolkata (UTC+05:30, fixed offset without DST) scheduling clock helpers.
class IstDateParts {
  const IstDateParts({
    required this.year,
    required this.month,
    required this.day,
    required this.hour24,
    required this.minute,
    required this.second,
    required this.weekdayShort,
    required this.dateIso,
    required this.totalMinutes,
    required this.nextMidnightMs,
  });

  final int year;
  final int month;
  final int day;
  final int hour24;
  final int minute;
  final int second;
  final String weekdayShort;
  final String dateIso;
  final int totalMinutes;
  final int nextMidnightMs;
}

class IstClock {
  IstClock._();

  static const String academicTimezone = 'Asia/Kolkata';
  static const int istOffsetMs = 330 * 60 * 1000;
  static const List<String> weekdayShortNames = [
    'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'
  ];
  static const Map<String, String> weekdayFullNames = {
    'Mon': 'Monday',
    'Tue': 'Tuesday',
    'Wed': 'Wednesday',
    'Thu': 'Thursday',
    'Fri': 'Friday',
    'Sat': 'Saturday',
    'Sun': 'Sunday',
  };
  static const List<String> _monthsShort = [
    'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
  ];
  static const List<String> _monthsFull = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];

  static String _pad2(int n) => n.abs().toString().padLeft(2, '0');

  static IstDateParts parts([int? nowMs]) {
    final epoch = nowMs ?? DateTime.now().millisecondsSinceEpoch;
    final shifted = DateTime.fromMillisecondsSinceEpoch(epoch + istOffsetMs, isUtc: true);
    final weekdayShort = weekdayShortNames[shifted.weekday % 7];
    final dateIso = '${shifted.year}-${_pad2(shifted.month)}-${_pad2(shifted.day)}';
    final nextMidUtc = DateTime.utc(shifted.year, shifted.month, shifted.day + 1);
    return IstDateParts(
      year: shifted.year,
      month: shifted.month,
      day: shifted.day,
      hour24: shifted.hour,
      minute: shifted.minute,
      second: shifted.second,
      weekdayShort: weekdayShort,
      dateIso: dateIso,
      totalMinutes: shifted.hour * 60 + shifted.minute,
      nextMidnightMs: nextMidUtc.millisecondsSinceEpoch - istOffsetMs,
    );
  }

  static DateTime? parseIsoDate(String raw) {
    final trimmed = raw.trim();
    final match = RegExp(r'^(\d{4})-(\d{2})-(\d{2})$').firstMatch(trimmed);
    if (match == null) return null;
    final y = int.parse(match.group(1)!);
    final m = int.parse(match.group(2)!);
    final d = int.parse(match.group(3)!);
    final probe = DateTime.utc(y, m, d);
    if (probe.year != y || probe.month != m || probe.day != d) return null;
    return probe;
  }

  /// Parses ERP dates like "2026-12-18", "18-12-2026", "18/12/2026", or "18 Dec 2026".
  static String? normalizeExamDateIso(String raw) {
    final trimmed = raw.trim().replaceAll(RegExp(r'\s+'), ' ');
    if (trimmed.isEmpty) return null;

    if (parseIsoDate(trimmed) != null) return trimmed;

    final dmy = RegExp(r'^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$').firstMatch(trimmed);
    if (dmy != null) {
      final d = int.parse(dmy.group(1)!);
      final m = int.parse(dmy.group(2)!);
      final y = int.parse(dmy.group(3)!);
      final iso = '$y-${_pad2(m)}-${_pad2(d)}';
      if (parseIsoDate(iso) != null) return iso;
    }

    final textDmy = RegExp(r'^(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4})$').firstMatch(trimmed);
    if (textDmy != null) {
      final d = int.parse(textDmy.group(1)!);
      final monName = textDmy.group(2)!.toLowerCase();
      final y = int.parse(textDmy.group(3)!);
      final monthIdx = _monthsShort.indexWhere((m) => monName.startsWith(m.toLowerCase()));
      if (monthIdx >= 0) {
        final iso = '$y-${_pad2(monthIdx + 1)}-${_pad2(d)}';
        if (parseIsoDate(iso) != null) return iso;
      }
    }
    return null;
  }

  static String addDaysIso(String dateIso, int days) {
    final dt = parseIsoDate(dateIso);
    if (dt == null) return dateIso;
    final next = DateTime.utc(dt.year, dt.month, dt.day + days);
    return '${next.year}-${_pad2(next.month)}-${_pad2(next.day)}';
  }

  static String weekdayForIso(String dateIso) {
    final dt = parseIsoDate(dateIso);
    if (dt == null) return 'Mon';
    return weekdayShortNames[dt.weekday % 7];
  }

  static int diffDaysInclusive(String startIso, String endIso) {
    final s = parseIsoDate(startIso);
    final e = parseIsoDate(endIso);
    if (s == null || e == null) return 0;
    return e.difference(s).inDays + 1;
  }

  static int? parseClockTimeMinutes(String raw) {
    final cleaned = raw.replaceAll(RegExp(r'\s+'), ' ').trim();
    if (cleaned.isEmpty) return null;

    final ampm = RegExp(r'^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)$', caseSensitive: false)
        .firstMatch(cleaned);
    if (ampm != null) {
      final h = int.parse(ampm.group(1)!);
      final min = int.parse(ampm.group(2)!);
      final mer = ampm.group(3)!.toUpperCase();
      if (h < 1 || h > 12 || min < 0 || min > 59) return null;
      final h24 = mer == 'AM' ? (h == 12 ? 0 : h) : (h == 12 ? 12 : h + 12);
      return h24 * 60 + min;
    }

    final h24m = RegExp(r'^(\d{1,2}):(\d{2})(?::\d{2})?$').firstMatch(cleaned);
    if (h24m != null) {
      final h = int.parse(h24m.group(1)!);
      final min = int.parse(h24m.group(2)!);
      if (h < 0 || h > 23 || min < 0 || min > 59) return null;
      return h * 60 + min;
    }
    return null;
  }

  static String formatMinutes12h(int totalMinutes) {
    final wrapped = ((totalMinutes % 1440) + 1440) % 1440;
    final h24 = wrapped ~/ 60;
    final min = wrapped % 60;
    final mer = h24 >= 12 ? 'PM' : 'AM';
    final h12 = h24 == 0 ? 12 : (h24 > 12 ? h24 - 12 : h24);
    return '$h12:${_pad2(min)} $mer';
  }

  static String formatAcademicDateShort(String dateIso) {
    final dt = parseIsoDate(dateIso);
    if (dt == null) return dateIso;
    return '${dt.day} ${_monthsShort[dt.month - 1]} ${dt.year}';
  }

  static String formatAcademicDateFull(String dateIso) {
    final dt = parseIsoDate(dateIso);
    if (dt == null) return dateIso;
    return '${dt.day} ${_monthsFull[dt.month - 1]} ${dt.year}';
  }

  static String formatRelativeTimestamp(int createdAtMs, [int? nowMs]) {
    final now = nowMs ?? DateTime.now().millisecondsSinceEpoch;
    final diffMs = (now - createdAtMs).clamp(0, 1000000000000);
    final mins = diffMs ~/ 60000;
    if (mins < 1) return 'Just now';
    if (mins < 60) return '${mins}m ago';
    final hours = mins ~/ 60;
    if (hours < 24) return '${hours}h ago';
    final days = hours ~/ 24;
    if (days == 1) return 'Yesterday';
    if (days < 7) return '${days}d ago';
    return formatAcademicDateShort(parts(createdAtMs).dateIso);
  }

  static String normalizeAcademicYearKey(String raw) {
    final clean = raw.trim().toLowerCase();
    final m = RegExp(r'^(\d{4})\s*[-/]\s*(\d{2}|\d{4})$').firstMatch(clean);
    if (m == null) return clean;
    final start = m.group(1)!;
    final end = m.group(2)!.length == 2
        ? '${start.substring(0, 2)}${m.group(2)!}'
        : m.group(2)!;
    return '$start-$end';
  }

  static String normalizeSemesterKey(String raw) {
    final clean = raw.trim().toLowerCase().replaceAll(RegExp(r'\s+'), ' ');
    if (clean == 'odd' ||
        clean == 'odd sem' ||
        clean == 'odd semester' ||
        clean == '1' ||
        clean == 'i') {
      return 'odd';
    }
    if (clean == 'even' ||
        clean == 'even sem' ||
        clean == 'even semester' ||
        clean == '2' ||
        clean == 'ii') {
      return 'even';
    }
    if (clean == 'summer' ||
        clean == 'summer term' ||
        clean == 'summer sem' ||
        clean == 'term3' ||
        clean == 'term 3' ||
        clean == '3' ||
        clean == 'iii') {
      return 'summer';
    }
    return clean;
  }

  static int? _parseStartYear(String label) {
    final m = RegExp(r'(\d{4})').firstMatch(label);
    return m != null ? int.tryParse(m.group(1)!) : null;
  }

  /// Resolves the best-matching academic year index for current IST date when
  /// no saved student preference exists (avoids blindly picking oldest ERP option).
  static int resolvePreferredAcademicYearIndex(List<String> labels, [int? nowMs]) {
    if (labels.isEmpty) return -1;
    final p = parts(nowMs);
    final expectedStart = p.month >= 7 ? p.year : p.year - 1;
    final exactIdx = labels.indexWhere((l) => _parseStartYear(l) == expectedStart);
    if (exactIdx >= 0) return exactIdx;

    var bestIdx = 0;
    var bestYear = -1;
    for (var i = 0; i < labels.length; i++) {
      final start = _parseStartYear(labels[i]) ?? -1;
      if (start > bestYear) {
        bestYear = start;
        bestIdx = i;
      }
    }
    return bestIdx;
  }

  /// Resolves the best-matching semester index for current IST calendar month.
  static int resolvePreferredSemesterIndex(List<String> labels, [int? nowMs]) {
    if (labels.isEmpty) return -1;
    final p = parts(nowMs);
    final preferredKey = (p.month >= 7 || p.month == 12)
        ? 'odd'
        : (p.month == 6 ? 'summer' : 'even');
    final direct = labels.indexWhere(
      (l) => normalizeSemesterKey(l) == preferredKey,
    );
    if (direct >= 0) return direct;

    final fallbackOdd = labels.indexWhere((l) => normalizeSemesterKey(l) == 'odd');
    return fallbackOdd >= 0 ? fallbackOdd : 0;
  }
}
