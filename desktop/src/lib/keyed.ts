/**
 * Each item with a key for React from what it is, counted among equal ones ("a", "a#1"): a list that gains or loses an
 * item keeps the others' keys, which keys by place do not.
 */
export function keyed<T>(items: readonly T[], what: (item: T) => string): { item: T; key: string }[] {
  const seen = new Map<string, number>();
  return items.map((item) => {
    const base = what(item);
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    return { item, key: count ? `${base}#${count}` : base };
  });
}
