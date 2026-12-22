const PRESERVED_UPPERCASE = new Set([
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
  'NOSQL',
  'DSA',
  'OS',
  'CN',
  'OOP',
  'OOPS',
  'API',
  'REST',
  'HTTP',
  'HTTPS',
  'UI',
  'UX',
  'IOT',
  'AWS',
  'GCP',
  'DEVOPS',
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
]);

const MIXED_ABBREVIATIONS: Record<string, string> = {
  IOT: 'IoT',
  DEVOPS: 'DevOps',
  NOSQL: 'NoSQL',
  OOPS: 'OOPs',
};

const LOWERCASE_WORDS = new Set([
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
]);

/**
 * Formats a student's ERP name or preferred nickname for natural greetings.
 * Uses nickname directly when provided; otherwise formats the first name in title case.
 */
export function formatGreetingName(nickname: string, fullName: string): string {
  const nick = nickname.trim();
  if (nick) return nick;
  const raw = fullName.trim();
  if (!raw) return 'Student';
  const firstToken = raw.split(/\s+/)[0] || '';
  if (!firstToken) return 'Student';
  return firstToken.charAt(0).toUpperCase() + firstToken.slice(1).toLowerCase();
}

/**
 * Converts all-caps ERP course titles into readable title case while preserving
 * legitimate technical abbreviations and course codes.
 */
export function formatCourseTitle(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';

  // Leave strings that already have intentional mixed case untouched.
  const hasLower = /[a-z]/.test(trimmed);
  const hasUpper = /[A-Z]/.test(trimmed);
  if (hasLower && hasUpper) return trimmed;

  const words = trimmed.split(/\s+/);
  return words
    .map((word, index) => {
      const match = word.match(/^([^A-Za-z0-9]*)([A-Za-z0-9-]+)([^A-Za-z0-9]*)$/);
      if (!match) return word;
      const [, prefix, core, suffix] = match;
      const upper = core.toUpperCase();
      if (MIXED_ABBREVIATIONS[upper]) {
        return `${prefix}${MIXED_ABBREVIATIONS[upper]}${suffix}`;
      }
      if (PRESERVED_UPPERCASE.has(upper) || /^[A-Z]{1,4}\d+[A-Z0-9]*$/.test(upper)) {
        return `${prefix}${upper}${suffix}`;
      }
      const lower = core.toLowerCase();
      if (index > 0 && index < words.length - 1 && LOWERCASE_WORDS.has(lower)) {
        return `${prefix}${lower}${suffix}`;
      }
      return `${prefix}${lower.charAt(0).toUpperCase()}${lower.slice(1)}${suffix}`;
    })
    .join(' ');
}
