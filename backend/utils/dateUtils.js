const IST_TIMEZONE = 'Asia/Kolkata';

const istFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: IST_TIMEZONE,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

/**
 * Formats any valid Date, ISO date string, or D/M/YY(YY) string as DD/MM/YYYY (e.g. 09/01/2027).
 */
function formatDateDDMMYYYY(value, fallback = '-') {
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

  const parts = istFormatter.formatToParts(d);
  const day = parts.find(p => p.type === 'day')?.value || '';
  const month = parts.find(p => p.type === 'month')?.value || '';
  const year = parts.find(p => p.type === 'year')?.value || '';
  if (!day || !month || !year) return fallback;
  return `${day}/${month}/${year}`;
}

/**
 * Formats single numeric/ISO dates as DD/MM/YYYY while preserving descriptive tour date ranges (e.g. "17-26 January 2027").
 */
function formatDisplayDate(value, fallback = 'Flexible') {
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
 * Returns the effective invoice date: the latest between the stored billDate and any recorded non-future payment date.
 */
function resolveEffectiveBillDate(billDate, payments = []) {
  const baseDate = billDate ? new Date(billDate) : null;
  let effective = baseDate && !Number.isNaN(baseDate.getTime()) ? baseDate : new Date();

  const endOfTodayIST = new Date(Date.now() + 24 * 60 * 60 * 1000);
  if (Array.isArray(payments)) {
    for (const p of payments) {
      if (!p || !p.date) continue;
      const pDate = new Date(p.date);
      if (!Number.isNaN(pDate.getTime()) && pDate <= endOfTodayIST && pDate > effective) {
        effective = pDate;
      }
    }
  }

  return effective;
}

module.exports = {
  formatDateDDMMYYYY,
  formatDisplayDate,
  resolveEffectiveBillDate,
};
