// Case-insensitive substring match against any of the given keys - a
// fragment can match from the start, middle, or end of a value, not just
// as a prefix. Used to filter an already-fetched, in-memory list against a
// single search box meant to search "the whole table" rather than one
// specific field.
export function smartSearchFilter<T>(items: T[], keys: string[], term: string): T[] {
  const normalized = term.trim().toLowerCase();
  if (!normalized) return items;
  return items.filter(item =>
    keys.some(key => String((item as any)?.[key] ?? '').toLowerCase().includes(normalized))
  );
}
