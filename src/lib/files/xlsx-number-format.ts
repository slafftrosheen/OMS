// XLSX stores numbers independently of their display format. For an unfamiliar
// format, keep the stored cell text intact instead of guessing its meaning.
const builtIns: Record<number, string> = {
  1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00',
  // IDs 5–8 are locale-dependent. Only display currency when its symbol is in the file.
  9: '0%', 10: '0.00%', 14: 'm/d/yyyy', 15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy',
  18: 'h:mm AM/PM', 19: 'h:mm:ss AM/PM', 20: 'h:mm', 21: 'h:mm:ss', 22: 'm/d/yyyy h:mm',
  37: '#,##0;(#,##0)', 38: '#,##0;(#,##0)', 39: '#,##0.00;(#,##0.00)', 40: '#,##0.00;(#,##0.00)',
  45: 'mm:ss', 46: '[h]:mm:ss', 47: 'mm:ss.0'
};
type Display = (number: number) => string | undefined;
const dayMs = 86_400_000;
const timeUnitMs: Record<string, number> = { h: 3_600_000, m: 60_000, s: 1000 };
const isDateField = (token: string) => /^(?:yy(?:yy)?|m{1,4}|d{1,4}|h{1,2}|s{1,2}|\[[hms]\]|AM\/PM)$/i.test(token);
const pad = (value: number, length: number) => String(value).padStart(length, '0');

function literal(token: string): string | undefined {
  if (token.length >= 2 && token.startsWith('"') && token.endsWith('"')) return token.slice(1, -1);
  if (token.startsWith('\\')) return token.slice(1);
  if (token.startsWith('_') || /^\[(?:black|blue|cyan|green|magenta|red|white|yellow|color\d+)\]$/i.test(token)) return '';
  const currency = /^\[\$([^\]-]+)(?:-[^\]]+)?\]$/.exec(token);
  if (currency) return currency[1];
  if (/^[ /:.(),+\-%$€£¥]$/.test(token)) return token;
}

function dateFormat(tokens: string[], date1904: boolean, locale: string): Display | undefined {
  const fields = tokens.map(t => isDateField(t) ? t.toLowerCase() : '');
  const minutes = fields.map((f, i) => /^m{1,2}$/.test(f) && (
    /^(?:hh?|\[h\])$/.test(fields.slice(0, i).filter(Boolean).at(-1) || '') ||
    /^(?:ss?|\[s\])$/.test(fields.slice(i + 1).find(Boolean) || '')
  ));
  if (tokens.some((t, i) => !fields[i] && literal(t) === undefined &&
      !(/^\.[0]{1,3}$/.test(t) && /^(?:ss?|\[s\])$/.test(fields[i - 1])))) return;
  const hasDate = fields.some((f, i) => /^[yd]/.test(f) || f.startsWith('m') && !minutes[i]);
  const hasSeconds = fields.some(f => /^(?:ss?|\[s\])$/.test(f));
  const fractions = tokens.find(t => /^\.[0]{1,3}$/.test(t));
  const quantum = fractions ? 10 ** (4 - fractions.length) : hasSeconds ? 1000 : minutes.includes(true) ? 60_000 : 1;
  const ampm = fields.includes('am/pm');
  const names = new Map<string, Intl.DateTimeFormat>();
  for (const field of fields) {
    if (!['mmm', 'mmmm', 'ddd', 'dddd'].includes(field) || names.has(field)) continue;
    const length = field.length === 3 ? 'short' : 'long';
    names.set(field, new Intl.DateTimeFormat(locale, { timeZone: 'UTC', ...(field[0] === 'm' ? { month: length } : { weekday: length }) }));
  }
  // Excel's 1900 calendar includes a fictitious February 29 at serial 60.
  return number => {
    if (number < 0 || number >= (date1904 ? 2_957_004 : 2_958_466)) return;
    let days = Math.floor(number);
    let ms = Math.round((number - days) * dayMs / quantum) * quantum;
    if (ms === dayMs) { if (!hasDate || fields.some(f => /^(?:hh?|ss?)$/.test(f))) days++; ms = 0; }
    const phantom = !date1904 && days === 60, zero = !date1904 && days === 0;
    const date = new Date(date1904 ? Date.UTC(1904, 0, 1 + days) : Date.UTC(1899, 11, 31 + days - (days >= 60 ? 1 : 0)));
    if (date.getUTCFullYear() > 9999) return;
    const year = zero ? 1900 : date.getUTCFullYear(), month = zero ? 1 : date.getUTCMonth() + 1;
    const day = zero ? 0 : phantom ? 29 : date.getUTCDate();
    const hour = Math.floor(ms / 3_600_000), minute = Math.floor(ms / 60_000) % 60, second = Math.floor(ms / 1000) % 60;
    return tokens.map((t, i) => {
      const f = fields[i];
      if (!f) return /^\.[0]{1,3}$/.test(t) ? '.' + pad(ms % 1000, 3).slice(0, t.length - 1) : literal(t);
      if (f === 'am/pm') return hour < 12 ? 'AM' : 'PM';
      if (f.startsWith('[')) return String(Math.floor((days * dayMs + ms) / timeUnitMs[f[1]]));
      if (f[0] === 'y') return pad(f === 'yy' ? year % 100 : year, f.length);
      if (minutes[i]) return pad(minute, f.length);
      if (f[0] === 'h') return pad(ampm ? hour % 12 || 12 : hour, f.length);
      if (f[0] === 's') return pad(second, f.length);
      if (f.length <= 2) return pad(f[0] === 'm' ? month : day, f.length);
      const source = f[0] === 'm' && zero ? new Date(Date.UTC(1900, 0, 1)) :
        f[0] === 'd' && !date1904 && days < 60 ? new Date(date.getTime() - dayMs) : date;
      return names.get(f)!.format(source);
    }).join('');
  };
}

function numberFormat(tokens: string[], locale: string): Display | undefined {
  const at = tokens.findIndex(t => /^[0#]/.test(t));
  if (at === -1) {
    if (tokens.some(t => literal(t) === undefined)) return;
    return () => tokens.map(literal).join('');
  }
  const match = /^(0{1,16}|#(?:,##)?0)(?:\.(0{0,12}#{0,12}))?$/.exec(tokens[at]);
  if (!match || tokens.some((t, i) => i !== at && literal(t) === undefined)) return;
  const decimals = match[2] || '';
  if (decimals.length > 12) return;
  const formatter = new Intl.NumberFormat(locale, {
    useGrouping: match[1].includes(','), minimumIntegerDigits: Math.max(1, match[1].replace(/[^0]/g, '').length),
    minimumFractionDigits: decimals.replace(/#/g, '').length, maximumFractionDigits: decimals.length
  });
  const prefix = tokens.slice(0, at).map(literal).join(''), suffix = tokens.slice(at + 1).map(literal).join('');
  const scale = tokens.includes('%') ? 100 : 1;
  return n => Number.isFinite(n * scale) ? prefix + formatter.format(n * scale) + suffix : undefined;
}

function compile(code: string, date1904: boolean, locale: string): Display | undefined {
  if (code.length > 255) return;
  const tokens = code.match(/"[^"]*"|\\[\s\S]|_[\s\S]|\[[^\]]+\]|AM\/PM|y+|d+|m+|h+|s+|[#0,]+(?:\.[#0]+)?|\.0+|[\s\S]/gi) || [];
  if (tokens.some(t => /^\[[<>=]/.test(t))) return;
  const sections: string[][] = [[]];
  for (const token of tokens) {
    if (token === ';') sections.push([]);
    else sections.at(-1)!.push(token);
  }
  if (sections.length > 4) return;
  const displays = sections.slice(0, 3).map(t => t.some(isDateField) ? dateFormat(t, date1904, locale) : numberFormat(t, locale));
  return n => {
    const section = n < 0 && displays.length > 1 ? 1 : n === 0 && displays.length > 2 ? 2 : 0;
    // A single numeric section implicitly prefixes negative values with a minus.
    if (n < 0 && !section && !sections[0].some(isDateField)) {
      const display = displays[0]?.(-n);
      return display === undefined ? undefined : '-' + display;
    }
    return displays[section]?.(section === 1 ? -n : n);
  };
}

export function sheetNumberFormatter(custom: Map<number, string>, date1904: boolean, locale: string) {
  const formats = new Map<number, Display | undefined>();
  return (id: number | undefined, raw: string) => {
    if (id === undefined || !id || raw.length > 64 || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(raw)) return raw;
    if (!formats.has(id)) {
      const code = custom.get(id) ?? builtIns[id];
      formats.set(id, code ? compile(code, date1904, locale) : undefined);
    }
    const number = Number(raw);
    return Number.isFinite(number) ? formats.get(id)?.(number) ?? raw : raw;
  };
}
