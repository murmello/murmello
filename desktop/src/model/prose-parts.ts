const held = (line: string): boolean => /^(\s+\S|[-*+]\s|\d{1,9}[.)]\s|>|\|)/.test(line);
const NAMED = /^ {0,3}\[[^\]\n]+\]:\s/m;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;

export function proseParts(text: string): string[] {
  if (NAMED.test(text)) return [text];
  const cuts: number[] = [];
  let fence: string | null = null;
  let last = '';
  let blank = false;
  let start = 0;
  while (start < text.length) {
    const stop = text.indexOf('\n', start);
    const line = text.slice(start, stop < 0 ? text.length : stop);
    const mark = FENCE.exec(line)?.[1];
    if (fence) {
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
