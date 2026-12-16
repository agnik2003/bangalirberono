const IST_TIMEZONE = 'Asia/Kolkata';

const istDateFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: IST_TIMEZONE,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

const istTimeFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: IST_TIMEZONE,
  hour: '2-digit',
  minute: '2-digit',
  hour12: true,
});

/**
 * Formats any valid Date, ISO string, or D/M/YY(YY) string as DD/MM/YYYY (e.g. 09/01/2027).
 */
export function formatDateDDMMYYYY(value, fallback = '-') {
  if (value === null || value === undefined || value === '') return fallback;

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return fallback;

    const isoDateOnly = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (isoDateOnly) {
      return `${isoDateOnly[3]}/${isoDateOnly[2]}/${isoDateOnly[1]}`;
    }

    const slashDate = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
    if (slashDate) {
      const dd = slashDate[1].padStart(2, '0');
      const mm = slashDate[2].padStart(2, '0');
      const yyyy = slashDate[3].length === 2 ? `20${slashDate[3]}` : slashDate[3];
      return `${dd}/${mm}/${yyyy}`;
    }
  }

  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) {
    return typeof value === 'string' && value.trim() ? value.trim() : fallback;
  }

  const parts = istDateFormatter.formatToParts(d);
  const day = parts.find(p => p.type === 'day')?.value || '';
  const month = parts.find(p => p.type === 'month')?.value || '';
  const year = parts.find(p => p.type === 'year')?.value || '';
  if (!day || !month || !year) return fallback;
  return `${day}/${month}/${year}`;
}

/**
 * Formats date + time as "DD/MM/YYYY, hh:mm am/pm".
 */
export function formatDateTimeDDMMYYYY(value, fallback = '-') {
  const datePart = formatDateDDMMYYYY(value, '');
  if (!datePart) return fallback;
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return datePart;
  return `${datePart}, ${istTimeFormatter.format(d)}`;
}

/**
 * Formats single numeric/ISO dates as DD/MM/YYYY while preserving descriptive tour date ranges (e.g. "17-26 January 2027").
 */
export function formatDisplayDate(value, fallback = 'Flexible') {
  if (value === null || value === undefined || value === '') return fallback;

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return fallback;
    if (/^\d{4}-\d{2}-\d{2}(T.*)?$/.test(trimmed) || /^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(trimmed)) {
      return formatDateDDMMYYYY(trimmed, fallback);
    }
    return trimmed;
  }

  return formatDateDDMMYYYY(value, fallback);
}

/**
 * Returns local calendar date (YYYY-MM-DD) for date input values without UTC shift.
 */
export function toLocalISODate(value = new Date()) {
  if (typeof value === 'string') {
    const isoDateOnly = value.trim().match(/^(\d{4}-\d{2}-\d{2})$/);
    if (isoDateOnly) return isoDateOnly[1];
  }
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const parts = istDateFormatter.formatToParts(d);
  const day = parts.find(p => p.type === 'day')?.value || '';
  const month = parts.find(p => p.type === 'month')?.value || '';
  const year = parts.find(p => p.type === 'year')?.value || '';
  if (!day || !month || !year) return '';
  return `${year}-${month}-${day}`;
}

export function getTodayISODate() {
  return toLocalISODate(new Date());
}

export function isValidCalendarDate(day, month, year) {
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const d = new Date(year, month - 1, day);
  return d.getFullYear() === year && d.getMonth() === month - 1 && d.getDate() === day;
}

export function isoToDDMMYYYY(iso) {
  if (!iso || typeof iso !== 'string') return '';
  const m = iso.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return '';
  return `${m[3]}/${m[2]}/${m[1]}`;
}

export function ddmmyyyyToISO(str) {
  if (!str || typeof str !== 'string') return '';
  const m = str.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return '';
  const day = parseInt(m[1], 10);
  const month = parseInt(m[2], 10);
  const year = parseInt(m[3], 10);
  if (!isValidCalendarDate(day, month, year)) return '';
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}
