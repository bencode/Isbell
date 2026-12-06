// Splits leading YAML frontmatter (`---\n...\n---`) from a Markdown document so rendered mode can
// show it as a compact metadata block instead of letting CommonMark turn it into an H2 heading.

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/

export function splitFrontmatter(text: string): { frontmatter: string | null; body: string } {
  const match = FRONTMATTER.exec(text)
  if (!match) return { frontmatter: null, body: text }
  const block = match[1]?.trim() ?? ''
  if (!/^[A-Za-z0-9_-]+\s*:/m.test(block)) return { frontmatter: null, body: text }
  return { frontmatter: block, body: text.slice(match[0].length) }
}
