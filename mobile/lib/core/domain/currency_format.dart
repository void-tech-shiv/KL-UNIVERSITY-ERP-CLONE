/// Indian & multi-currency minor-unit formatter without floating-point rounding drift.
class CurrencyFormat {
  CurrencyFormat._();

  static String symbolFor(String currency) {
    switch (currency.trim().toUpperCase()) {
      case 'INR':
      case '':
        return '₹';
      case 'USD':
        return '\$';
      case 'EUR':
        return '€';
      case 'GBP':
        return '£';
      default:
        return '${currency.trim().toUpperCase()} ';
    }
  }

  static String formatMinor(int? minorUnits, {String currency = 'INR', bool masked = false}) {
    if (masked) return '••••';
    if (minorUnits == null) return '—';
    final negative = minorUnits < 0;
    final abs = minorUnits.abs();
    final major = abs ~/ 100;
    final paise = abs % 100;
    final formattedMajor = currency.trim().toUpperCase() == 'INR' || currency.isEmpty
        ? _formatIndianGrouping(major)
        : _formatWesternGrouping(major);
    final dec = paise > 0 ? '.${paise.toString().padLeft(2, '0')}' : '';
    final prefix = '${negative ? '-' : ''}${symbolFor(currency)}';
    return '$prefix$formattedMajor$dec';
  }

  static String _formatIndianGrouping(int value) {
    final s = value.toString();
    if (s.length <= 3) return s;
    final last3 = s.substring(s.length - 3);
    final rest = s.substring(0, s.length - 3);
    final buf = StringBuffer();
    for (var i = 0; i < rest.length; i++) {
      final idxFromRight = rest.length - i;
      buf.write(rest[i]);
      if (idxFromRight > 1 && idxFromRight.isOdd) {
        buf.write(',');
      }
    }
    return '${buf.toString()},$last3';
  }

  static String _formatWesternGrouping(int value) {
    final s = value.toString();
    final buf = StringBuffer();
    for (var i = 0; i < s.length; i++) {
      if (i > 0 && (s.length - i) % 3 == 0) buf.write(',');
      buf.write(s[i]);
    }
    return buf.toString();
  }
}
