/**
 * Shared Course Handouts text & syllabus structuring helpers (isomorphic ESM).
 */

export function cleanHandoutText(value) {
  return String(value ?? '')
    .replace(/\uFFFD/g, ' - ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeHandoutSemester(value) {
  const cleaned = cleanHandoutText(value);
  if (!cleaned) return '';
  if (/^odd(?:\s+sem(?:ester)?)?$/i.test(cleaned)) return 'Odd Sem';
  if (/^even(?:\s+sem(?:ester)?)?$/i.test(cleaned)) return 'Even Sem';
  if (/^term\s*[-_ ]?3$/i.test(cleaned) || /^summer\s*term$/i.test(cleaned)) return 'Term3';
  return cleaned;
}

function splitTopLevelTopics(text) {
  const parts = [];
  let depth = 0;
  let current = '';
  for (const ch of text) {
    if ('([{'.includes(ch)) depth += 1;
    else if (')]}'.includes(ch)) depth = Math.max(0, depth - 1);
    if ((ch === ',' || ch === ';') && depth === 0) {
      parts.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  parts.push(current);
  return parts
    .map((p) => p.replace(/\s+/g, ' ').trim().replace(/\.$/, ''))
    .filter(Boolean);
}

const OUTCOME_VERB_RE =
  /^(explain|analy[sz]e|apply|design|implement|compare|perform|utili[sz]e|conduct|manage|plan|participate|configure|provision|develop|evaluate|understand|describe|demonstrate|identify|create|build|use|learn|discuss|illustrate|solve|write|construct|assess)\b/i;

function parseUnitBlocks(text) {
  const sentences = text
    .split(/\.\s+(?=[A-Z])/)
    .map((s) => s.trim().replace(/\.$/, ''))
    .filter(Boolean);
  const hasHeadings = sentences.some((s) => /^[^:,;]{2,80}?\s*:/.test(s));
  if (
    !hasHeadings &&
    sentences.length >= 2 &&
    sentences.filter((s) => OUTCOME_VERB_RE.test(s)).length >= 2
  ) {
    return [{ title: '', items: sentences, text: '' }];
  }

  return text
    .split(/\.\s*(?=[A-Z][^.:]{2,80}:)/)
    .map((chunk) => chunk.trim())
    .filter(Boolean)
    .map((chunk) => {
      const m = chunk.match(/^([^:,;]{2,80}?)\s*:[-\s]*(.*)$/);
      const items = splitTopLevelTopics(m ? m[2] : chunk);
      const title = m ? m[1].trim() : '';
      return items.length > 1
        ? { title, items, text: '' }
        : { title, items: [], text: items[0] || '' };
    });
}

const CO_MARKER_RE = /\bCO[\s-]?(\d{1,2})(?=[\s:-])\s*[:-]*/gi;

/**
 * Splits a raw ERP syllabus paragraph into CO blocks and unit topic lists cleanly.
 */
export function parseHandoutSyllabus(text) {
  const flat = cleanHandoutText(text);
  if (!flat) return [];

  const marks = [...flat.matchAll(CO_MARKER_RE)];
  if (marks.length === 0) {
    return parseUnitBlocks(flat).map((unit) => ({
      title: unit.title || 'Syllabus Topics',
      items: unit.items,
      text: unit.text,
      units: [],
    }));
  }

  const blocks = [];
  const lead = flat.slice(0, marks[0].index).replace(/^syllabus\s*:?/i, '').trim();
  if (lead) {
    for (const unit of parseUnitBlocks(lead)) {
      blocks.push({
        title: unit.title || 'Overview',
        items: unit.items,
        text: unit.text,
        units: [],
      });
    }
  }

  const roadmap = [];
  const content = [];
  marks.forEach((m, i) => {
    const end = i + 1 < marks.length ? marks[i + 1].index : flat.length;
    const body = flat.slice(m.index + m[0].length, end).trim();
    if (!body) return;
    const label = body.match(/^\(([^)]*)\)\s*(?:→|->)?\s*\.?$/);
    if (label) {
      roadmap.push(`CO-${m[1]} · ${label[1].trim()}`);
    } else {
      content.push({
        title: `CO-${m[1]}`,
        items: [],
        text: '',
        units: parseUnitBlocks(body),
      });
    }
  });

  if (roadmap.length > 0) {
    blocks.push({ title: 'Course Map', items: roadmap, text: '', units: [] });
  }
  blocks.push(...content);
  return blocks;
}

export function filterHandoutCourses(courses, searchQuery) {
  const list = Array.isArray(courses) ? courses : [];
  const q = cleanHandoutText(searchQuery).toLowerCase();
  if (!q) return list;
  return list.filter((c) => {
    const hay = `${c.courseCode || ''} ${c.courseName || ''} ${c.offeredBy || ''} ${c.academicYear || ''} ${c.semester || ''}`.toLowerCase();
    return hay.includes(q);
  });
}
