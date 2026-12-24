const LATEX_ESCAPES: Record<string, string> = {
  '\\': '\\textbackslash{}',
  '{': '\\{',
  '}': '\\}',
  $: '\\$',
  '&': '\\&',
  '#': '\\#',
  _: '\\_',
  '%': '\\%',
  '~': '\\textasciitilde{}',
  '^': '\\textasciicircum{}',
  '<': '\\textless{}',
  '>': '\\textgreater{}',
}

export const escapeLatex = (value: string): string =>
  value.replace(/[\\{}$&#_%~^<>]/g, (char) => LATEX_ESCAPES[char] ?? char)

const renderEmphasis = (value: string): string =>
  value.replace(/\*\*([^*]+)\*\*/g, '\\textbf{$1}').replace(/\*([^*]+)\*/g, '\\emph{$1}')

const renderInline = (text: string): string =>
  text
    .split(/(`[^`]+`)/g)
    .map((part) => {
      if (part.length >= 2 && part.startsWith('`') && part.endsWith('`')) {
        return `\\texttt{${escapeLatex(part.slice(1, -1))}}`
      }
      let output = ''
      let lastIndex = 0
      for (const match of part.matchAll(/\[([^\]]+)\]\(([^)\s]+)\)/g)) {
        const index = match.index ?? 0
        output += renderEmphasis(escapeLatex(part.slice(lastIndex, index)))
        const label = renderEmphasis(escapeLatex(match[1]))
        const url = match[2].replace(/[\\{}$&#_%~^<>]/g, '')
        output += `\\href{\\detokenize{${url}}}{${label}}`
        lastIndex = index + match[0].length
      }
      output += renderEmphasis(escapeLatex(part.slice(lastIndex)))
      return output
    })
    .join('')

const splitTableRow = (line: string): string[] =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim())

const isTableSeparator = (line: string): boolean =>
  /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(line)

const renderTable = (lines: string[]): string => {
  const header = splitTableRow(lines[0])
  const rows = lines.slice(2).map(splitTableRow)
  const columns = Math.max(header.length, ...rows.map((row) => row.length), 1)
  const normalize = (row: string[]) =>
    Array.from({ length: columns }, (_, index) => renderInline(row[index] ?? ''))
  const output = [
    '\\begin{table}[htbp]',
    '\\centering',
    `\\begin{tabular}{${'l'.repeat(columns)}}`,
    '\\hline',
    `${normalize(header).join(' & ')} \\\\`,
    '\\hline',
    ...rows.map((row) => `${normalize(row).join(' & ')} \\\\`),
    '\\hline',
    '\\end{tabular}',
    '\\end{table}',
  ]
  return output.join('\n')
}

export type LatexDocumentInput = {
  title: string
  author?: string
  content: string
}

export const renderAcademicLatex = (input: LatexDocumentInput): string => {
  const lines = input.content.replace(/\r\n?/g, '\n').split('\n')
  const body: string[] = []
  let paragraph: string[] = []
  const flushParagraph = () => {
    if (paragraph.length > 0) {
      body.push(renderInline(paragraph.join(' ')))
      paragraph = []
    }
  }

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index].trimEnd()
    if (/^\s*```/.test(line)) {
      flushParagraph()
      const code: string[] = []
      index += 1
      while (index < lines.length && !/^\s*```/.test(lines[index])) {
        code.push(lines[index])
        index += 1
      }
      body.push(`\\begin{verbatim}\n${code.join('\n')}\n\\end{verbatim}`)
      continue
    }
    const heading = /^(#{1,6})\s+(.+)$/.exec(line)
    if (heading) {
      flushParagraph()
      const commands = [
        'section',
        'subsection',
        'subsubsection',
        'paragraph',
        'subparagraph',
        'subparagraph',
      ]
      const command = commands[heading[1].length - 1]
      body.push(`\\${command}{${renderInline(heading[2])}}`)
      continue
    }
    if (
      line.trim().startsWith('|') &&
      index + 1 < lines.length &&
      isTableSeparator(lines[index + 1])
    ) {
      flushParagraph()
      const tableLines = [line, lines[index + 1]]
      index += 2
      while (index < lines.length && lines[index].trim().startsWith('|')) {
        tableLines.push(lines[index])
        index += 1
      }
      index -= 1
      body.push(renderTable(tableLines))
      continue
    }
    const bullet = /^\s*[-*+]\s+(.+)$/.exec(line)
    if (bullet) {
      flushParagraph()
      const items = [bullet[1]]
      while (index + 1 < lines.length) {
        const next = /^\s*[-*+]\s+(.+)$/.exec(lines[index + 1])
        if (!next) {
          break
        }
        items.push(next[1])
        index += 1
      }
      body.push(
        `\\begin{itemize}\n${items.map((item) => `  \\item ${renderInline(item)}`).join('\n')}\n\\end{itemize}`
      )
      continue
    }
    const numbered = /^\s*\d+[.)]\s+(.+)$/.exec(line)
    if (numbered) {
      flushParagraph()
      const items = [numbered[1]]
      while (index + 1 < lines.length) {
        const next = /^\s*\d+[.)]\s+(.+)$/.exec(lines[index + 1])
        if (!next) {
          break
        }
        items.push(next[1])
        index += 1
      }
      body.push(
        `\\begin{enumerate}\n${items.map((item) => `  \\item ${renderInline(item)}`).join('\n')}\n\\end{enumerate}`
      )
      continue
    }
    if (!line.trim()) {
      flushParagraph()
      continue
    }
    paragraph.push(line.trim())
  }
  flushParagraph()

  const author = input.author?.trim() ? `\n\\author{${escapeLatex(input.author.trim())}}` : ''
  return [
    '\\documentclass[12pt]{ctexart}',
    '\\usepackage{geometry}',
    '\\geometry{a4paper,margin=1in}',
    '\\usepackage{amsmath,amssymb}',
    '\\usepackage{graphicx}',
    '\\usepackage{hyperref}',
    `\\title{${escapeLatex(input.title)}}${author}`,
    '\\date{\\today}',
    '',
    '\\begin{document}',
    '\\maketitle',
    '',
    body.join('\n\n'),
    '',
    '\\end{document}',
    '',
  ].join('\n')
}
