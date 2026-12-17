// SQLite trigram cannot match a query shorter than three code points.
// Store distinct one- and two-character tokens in a positionless companion index.
function token(char: string) {
  return "x" + char.codePointAt(0)!.toString(16);
}

export function shortGrams(lower: string): string {
  const grams = new Set<string>();
  let previous = "";
  for (const char of lower) {
    if (/\s/u.test(char)) {
      previous = "";
      continue;
    }
    const current = token(char);
    grams.add(current);
    if (previous) grams.add(previous + current);
    previous = current;
  }
  return [...grams].join(" ");
}

export function matchExpressions(terms: string[]) {
  const long: string[] = [];
  const short: string[] = [];
  for (const term of terms) {
    const chars = Array.from(term);
    if (chars.length < 3) short.push(chars.map(token).join(""));
    else long.push('"' + term.replaceAll('"', '""') + '"');
  }
  return { long: long.join(" AND "), short: short.join(" AND ") };
}
