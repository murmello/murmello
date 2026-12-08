/**
 * A reply still being written, cut into the parts that can each be read as Markdown on their own: the cuts fall on
 * blank lines between two blocks, so the parts read one after another draw exactly what the whole would. Only the last
 * part is still growing, so only it has to be read again as each piece of the reply arrives; a reply read whole at
 * every piece takes longer and longer as it grows.
 *
 * No cut is made where what follows could go on with what came before: inside a fenced block, or between two lines
 * that both belong to a list, a quote, a table or an indented block. A reply that names its links apart from where
 * they are used (`[name]: address`) is not cut at all, since a part would not know the names another defines.
 */

/** A line a later line can go on with: a list's item, a quote, a table's row, or anything indented. */
const held = (line: string): boolean => /^(\s+\S|[-*+]\s|\d{1,9}[.)]\s|>|\|)/.test(line);
/** A link or footnote named apart from where it is used. */
const NAMED = /^ {0,3}\[[^\]\n]+\]:\s/m;
/** A fence's mark at the start of a line: three or more backticks or tildes. */
const FENCE = /^ {0,3}(`{3,}|~{3,})/;

export function proseParts(text: string): string[] {
  if (NAMED.test(text)) return [text];
  const cuts: number[] = [];
  // The mark of the fenced block the line is in, if any; the last line with words; and whether a blank line followed.
  let fence: string | null = null;
  let last = '';
  let blank = false;
  let start = 0;
  while (start < text.length) {
    const stop = text.indexOf('\n', start);
    const line = text.slice(start, stop < 0 ? text.length : stop);
    const mark = FENCE.exec(line)?.[1];
    if (fence) {
      // Closed by a line of its own mark, at least as long, and nothing else.
      if (mark && mark[0] === fence[0] && mark.length >= fence.length && line.trim() === mark) fence = null;
      last = line;
    } else if (!line.trim()) blank = true;
    else {
      if (blank && last && !(held(last) && held(line))) cuts.push(start);
      if (mark) fence = mark;
      blank = false;
      last = line;
    }
    if (stop < 0) break;
    start = stop + 1;
  }
  if (!cuts.length) return [text];
  return [0, ...cuts].map((from, at) => text.slice(from, cuts[at] ?? text.length));
}
