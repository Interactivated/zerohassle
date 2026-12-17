export type CsvParseStrategy = 'strict' | 'lenient-line';

export interface CsvParseOutcome {
  rows: string[][];
  delimiter: string;
  strategy: CsvParseStrategy;
  strictRowCount: number;
  lenientRowCount: number;
}

// RFC 4180 parser (strict) – supports multiline quoted fields.
export function parseCsvStrict(raw: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let current = '';
  let inQuotes = false;
  let fields: string[] = [];
  let i = 0;

  while (i < raw.length) {
    const ch = raw[i];

    if (inQuotes) {
      if (ch === '"') {
        const next = i + 1 < raw.length ? raw[i + 1] : '';

        if (next === '"') {
          current += '"';
          i += 2;
        } else if (
          next === delimiter ||
          next === '\n' ||
          next === '\r' ||
          i + 1 >= raw.length
        ) {
          inQuotes = false;
          i++;
        } else {
          current += '"';
          i++;
        }
      } else {
        current += ch;
        i++;
      }
    } else {
      if (ch === '"' && current.length === 0) {
        inQuotes = true;
        i++;
      } else if (ch === delimiter) {
        fields.push(current);
        current = '';
        i++;
      } else if (ch === '\n' || ch === '\r') {
        fields.push(current);
        current = '';

        if (fields.some((f) => f.trim() !== '')) {
          rows.push(fields);
        }
        fields = [];

        if (ch === '\r' && i + 1 < raw.length && raw[i + 1] === '\n') {
          i += 2;
        } else {
          i++;
        }
      } else {
        current += ch;
        i++;
      }
    }
  }

  fields.push(current);
  if (fields.some((f) => f.trim() !== '')) {
    rows.push(fields);
  }

  return rows;
}

// Lenient parser: parses line-by-line to recover from malformed CSV with broken quotes.
function parseCsvLenientByLine(raw: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  const lines = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');

  for (const line of lines) {
    if (!line.trim()) continue;

    const fields: string[] = [];
    let current = '';
    let inQuotes = false;

    for (let i = 0; i < line.length; i++) {
      const ch = line[i];

      if (ch === '"' && current.length === 0 && !inQuotes) {
        inQuotes = true;
        continue;
      }

      if (ch === '"' && inQuotes) {
        const next = i + 1 < line.length ? line[i + 1] : '';
        if (next === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = false;
        }
        continue;
      }

      if (ch === delimiter && !inQuotes) {
        fields.push(current);
        current = '';
      } else {
        current += ch;
      }
    }

    fields.push(current);
    if (fields.some((f) => f.trim() !== '')) {
      rows.push(fields);
    }
  }

  return rows;
}

function countDelimiterOutsideQuotes(raw: string, delimiter: string): number {
  let count = 0;
  let inQuotes = false;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '"') {
      if (inQuotes && i + 1 < raw.length && raw[i + 1] === '"') {
        i++;
        continue;
      }
      inQuotes = !inQuotes;
      continue;
    }

    if (!inQuotes && ch === delimiter) {
      count++;
    }
  }

  return count;
}

function scoreDelimiter(raw: string, delimiter: string): number {
  const sample = raw.slice(0, 300_000);
  const sampledRows = parseCsvStrict(sample, delimiter)
    .filter((row) => row.some((cell) => cell.trim() !== ''))
    .slice(0, 400);

  if (sampledRows.length === 0) return -1;

  const headerCols = sampledRows[0].length;
  if (headerCols <= 1) return -1;

  let matchingRows = 0;
  for (let i = 1; i < sampledRows.length; i++) {
    if (sampledRows[i].length === headerCols) matchingRows++;
  }

  return matchingRows * 10 + headerCols;
}

function detectDelimiter(raw: string): string {
  const candidates = ['\t', ',', ';', '|'];

  let bestDelimiter = '\t';
  let bestScore = -1;

  for (const candidate of candidates) {
    const score = scoreDelimiter(raw, candidate);
    if (score > bestScore) {
      bestScore = score;
      bestDelimiter = candidate;
    }
  }

  if (bestScore < 0) {
    const firstLineEnd = raw.indexOf('\n');
    const headerLine = firstLineEnd === -1 ? raw : raw.substring(0, firstLineEnd).replace(/\r$/, '');

    let fallbackDelimiter = ',';
    let fallbackScore = -1;
    for (const candidate of candidates) {
      const score = countDelimiterOutsideQuotes(headerLine, candidate);
      if (score > fallbackScore) {
        fallbackScore = score;
        fallbackDelimiter = candidate;
      }
    }
    return fallbackDelimiter;
  }

  return bestDelimiter;
}

function consistencyScore(rows: string[][]): number {
  if (rows.length <= 1) return 0;
  const headerCols = rows[0].length;
  if (headerCols <= 1) return 0;

  let matches = 0;
  for (let i = 1; i < rows.length; i++) {
    if (rows[i].length === headerCols) matches++;
  }

  return matches / Math.max(rows.length - 1, 1);
}

export function parseTabularContent(raw: string): CsvParseOutcome {
  const delimiter = detectDelimiter(raw);
  const strictRows = parseCsvStrict(raw, delimiter);
  const lenientRows = parseCsvLenientByLine(raw, delimiter);

  const strictScore = consistencyScore(strictRows);
  const lenientScore = consistencyScore(lenientRows);

  const shouldPreferLenient =
    lenientRows.length > strictRows.length * 1.2 &&
    lenientScore >= strictScore - 0.1;

  return {
    rows: shouldPreferLenient ? lenientRows : strictRows,
    delimiter,
    strategy: shouldPreferLenient ? 'lenient-line' : 'strict',
    strictRowCount: strictRows.length,
    lenientRowCount: lenientRows.length,
  };
}
