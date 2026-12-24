import assert from 'node:assert/strict'
import { test } from 'node:test'
import { extractWorkspacePaths } from '../src/components/messages/workspacePaths.js'

test('extracts mentioned workspace files and ignores external citation labels', () => {
  const text = `报告已保存到 knowledge/expert/run-1/report.md 和 \`knowledge/expert/run-1/report.html\`。

参考来源：
1. [docs.python.org/3/library/asyncio.html](https://docs.python.org/3/library/asyncio.html)
2. [dev.mysql.com/doc/refman/8.0/en/choosing-engine.html](https://dev.mysql.com/doc/refman/8.0/en/choosing-engine.html)
3. https://example.com/files/sample.pdf
4. docs.example.com/guide/intro.html
`
  assert.deepEqual(extractWorkspacePaths(text), [
    'knowledge/expert/run-1/report.md',
    'knowledge/expert/run-1/report.html',
  ])
})

test('keeps local Markdown links to workspace files and image snippets', () => {
  const text = '打开 [报告](knowledge/expert/run-1/report.html) 或查看 assets/chart-1.png。'
  assert.deepEqual(extractWorkspacePaths(text), [
    'knowledge/expert/run-1/report.html',
    'assets/chart-1.png',
  ])
})
