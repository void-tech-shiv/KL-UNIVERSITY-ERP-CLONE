/// Presentation-only text formatting helpers for student names and ERP course titles.
class AttendlyTextFormat {
  static const _preservedUppercase = <String>{
    'AI',
    'ML',
    'DL',
    'NLP',
    'LLM',
    'ERP',
    'CGPA',
    'SGPA',
    'DBMS',
    'SQL',
    'DSA',
    'OS',
    'CN',
    'OOP',
    'API',
    'REST',
    'HTTP',
    'HTTPS',
    'UI',
    'UX',
    'AWS',
    'GCP',
    'CI',
    'CD',
    'LTPS',
    'SDG',
    'SDGS',
    'II',
    'III',
    'IV',
    'VI',
    'VII',
    'VIII',
    'IX',
    'CAD',
    'CAM',
    'VLSI',
    'ECE',
    'CSE',
    'EEE',
    'IT',
    'CPU',
    'GPU',
  };

  static const _mixedAbbreviations = <String, String>{
    'IOT': 'IoT',
    'DEVOPS': 'DevOps',
    'NOSQL': 'NoSQL',
    'OOPS': 'OOPs',
  };

  static const _lowercaseWords = <String>{
    'a',
    'an',
    'and',
    'as',
    'at',
    'by',
    'for',
    'in',
    'of',
    'on',
    'or',
    'the',
    'to',
    'via',
    'with',
  };

  static String formatGreetingName(String nickname, String fullName) {
    final nick = nickname.trim();
    if (nick.isNotEmpty) return nick;
    final raw = fullName.trim();
    if (raw.isEmpty) return 'Student';
    final firstToken = raw.split(RegExp(r'\s+')).first;
    if (firstToken.isEmpty) return 'Student';
    return firstToken[0].toUpperCase() + firstToken.substring(1).toLowerCase();
  }

  static String formatCourseTitle(String raw) {
    final trimmed = raw.trim();
    if (trimmed.isEmpty) return '';

    final hasLower = RegExp(r'[a-z]').hasMatch(trimmed);
    final hasUpper = RegExp(r'[A-Z]').hasMatch(trimmed);
    if (hasLower && hasUpper) return trimmed;

    final words = trimmed.split(RegExp(r'\s+'));
    final tokenRegex = RegExp(r'^([^A-Za-z0-9]*)([A-Za-z0-9-]+)([^A-Za-z0-9]*)$');
    final codeRegex = RegExp(r'^[A-Z]{1,4}\d+[A-Z0-9]*$');

    return List.generate(words.length, (index) {
      final word = words[index];
      final m = tokenRegex.firstMatch(word);
      if (m == null) return word;
      final prefix = m.group(1)!;
      final core = m.group(2)!;
      final suffix = m.group(3)!;
      final upper = core.toUpperCase();
      if (_mixedAbbreviations.containsKey(upper)) {
        return '$prefix${_mixedAbbreviations[upper]}$suffix';
      }
      if (_preservedUppercase.contains(upper) || codeRegex.hasMatch(upper)) {
        return '$prefix$upper$suffix';
      }
      final lower = core.toLowerCase();
      if (index > 0 && index < words.length - 1 && _lowercaseWords.contains(lower)) {
        return '$prefix$lower$suffix';
      }
      return '$prefix${lower[0].toUpperCase()}${lower.substring(1)}$suffix';
    }).join(' ');
  }
}
