// Building a date formatter is slow and using one is not, so each kind is built once and kept.
const kept = new Map();
export function dates(locale, options) {
  const key = locale + JSON.stringify(options);
  if (!kept.has(key)) kept.set(key, new Intl.DateTimeFormat(locale, options));
  return kept.get(key);
}
