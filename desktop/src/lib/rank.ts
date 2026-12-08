/** How well a name answers what was typed: higher is better, and below zero is no match at all. A name that starts
 *  with the letters comes first, then one with a word that starts with them, then one that holds them anywhere, then
 *  one that only has the letters in order ("apb" finds "API builder"). */
export function score(typed: string, name: string): number {
  const wanted = typed.trim().toLowerCase();
  const text = name.toLowerCase();
  if (!wanted) return 0;
  if (text.startsWith(wanted)) return 4;
  if (text.split(/[^a-z0-9]+/).some((word) => word.startsWith(wanted))) return 3;
  if (text.includes(wanted)) return 2;
  let at = 0;
  for (const letter of wanted) {
    at = text.indexOf(letter, at);
    if (at < 0) return -1;
    at += 1;
  }
  return 1;
}

/** The items that answer what was typed, the best first; items that answer equally well keep the order given.
 *  Nothing typed keeps them all, as they came. */
export function ranked<T>(typed: string, items: T[], nameOf: (item: T) => string): T[] {
  return items
    .map((item, order) => ({ item, order, fit: score(typed, nameOf(item)) }))
    .filter((each) => each.fit >= 0)
    .sort((a, b) => b.fit - a.fit || a.order - b.order)
    .map((each) => each.item);
}
