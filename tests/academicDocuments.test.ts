import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createAcademicDocx } from '../src/services/documents/generate.js'
import { escapeLatex, renderAcademicLatex } from '../src/services/documents/latex.js'

test('escapeLatex neutralizes LaTeX control characters', () => {
  assert.equal(
    escapeLatex('a_b & 50% #1 $x^2$ {y}'),
    'a\\_b \\& 50\\% \\#1 \\$x\\textasciicircum{}2\\$ \\{y\\}'
  )
})

test('renderAcademicLatex builds a ctex article with headings, lists, tables and code', () => {
  const tex = renderAcademicLatex({
    title: 'Graph RAG 综述 & 实践',
    author: '张三',
    content: [
      '# 引言',
      '',
      '这是 **加粗** 和 *斜体*，参考 [论文](https://example.com/a_b?x=1&y=2)。',
      '',
      '- 第一点',
      '- 第二点',
      '',
      '1. 步骤一',
      '2. 步骤二',
      '',
      '| 方法 | 指标 |',
      '| --- | --- |',
      '| A & B | 95% |',
      '',
      '```ts',
      'const x = 1 < 2',
      '```',
    ].join('\n'),
  })
  assert.ok(tex.startsWith('\\documentclass[12pt]{ctexart}'))
  assert.ok(tex.includes('\\title{Graph RAG 综述 \\& 实践}'))
  assert.ok(tex.includes('\\author{张三}'))
  assert.ok(tex.includes('\\section{引言}'))
  assert.ok(tex.includes('\\textbf{加粗}'))
  assert.ok(tex.includes('\\emph{斜体}'))
  assert.ok(tex.includes('\\href{\\detokenize{https://example.com/ab?x=1y=2}}{论文}'))
  assert.ok(tex.includes('\\begin{itemize}'))
  assert.ok(tex.includes('\\item 第一点'))
  assert.ok(tex.includes('\\begin{enumerate}'))
  assert.ok(tex.includes('\\item 步骤二'))
  assert.ok(tex.includes('\\begin{tabular}{ll}'))
  assert.ok(tex.includes('A \\& B & 95\\% \\\\'))
  assert.ok(tex.includes('\\begin{verbatim}\nconst x = 1 < 2\n\\end{verbatim}'))
  assert.ok(tex.includes('\\end{document}'))
})

test('createAcademicDocx packs a valid DOCX with title, headings and three-line table', async () => {
  const bytes = await createAcademicDocx({
    format: 'docx',
    path: 'papers/review.docx',
    title: '综述',
    author: '张三',
    style: 'academic',
    content: '# 引言\n\n正文段落。\n\n| 方法 | 指标 |\n| --- | --- |\n| A | 95% |',
  })
  assert.ok(bytes.byteLength > 500)
  assert.equal(bytes[0], 0x50)
  assert.equal(bytes[1], 0x4b)
})
