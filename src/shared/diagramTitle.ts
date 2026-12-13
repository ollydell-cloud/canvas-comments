/**
 * Words to recognise a diagram by in History: its `title` (front matter or `title` line) if it
 * has one, otherwise its first line that isn't a comment, directive or front matter.
 */
export function diagramTitle(source: string): string {
  const lines = source.split("\n").map((l) => l.trim());
  for (const line of lines) {
    const m = /^title:?\s+(.+)$/i.exec(line);
    if (m) return m[1]!.replace(/^["']|["']$/g, "");
  }
  let inFrontMatter = false;
  for (const line of lines) {
    if (line === "---") {
      inFrontMatter = !inFrontMatter;
      continue;
    }
    if (inFrontMatter || !line || line.startsWith("%%")) continue;
    return line;
  }
  return "";
}
