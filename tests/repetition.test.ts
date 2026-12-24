import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isDegenerateRepetition } from '../src/services/security/repetition.js'

test('does not flag valid Markdown reports with multiple tables and repeated formatting', () => {
  const sections = Array.from({ length: 5 }, (_, index) => {
    const tag = `s${index}-${(index * 7 + 3).toString(36)}`
    return `## 第 ${index + 1} 节：性能维度 ${tag}

| 维度 ${tag} | WebAssembly ${tag} | JavaScript ${tag} |
| --- | --- | --- |
| 启动成本 ${tag} | 下载与编译 ${tag} | 解析执行 ${tag} |
| 内存模型 ${tag} | 线性内存 ${tag} | 垃圾回收 ${tag} |
| 适用场景 ${tag} | 计算内核 ${tag} | 轻量交互 ${tag} |

正文分析 ${index + 1}：${tag} 的端到端收益取决于调用边界、数据拷贝与实现质量。`
  })
  const markdown = `# 技术报告\n\n${sections.join('\n\n')}\n\n## 参考来源\n\n- https://example.com/a\n- https://example.com/b\n`
  assert.ok(markdown.length > 500)
  assert.equal(isDegenerateRepetition(markdown), false)
})

test('flags a genuinely repeated sentence loop', () => {
  const sentence = '这是一段模型陷入退化的重复内容，用来测试检测逻辑是否仍然有效。'
  const text = `正常开头。${sentence.repeat(20)}`
  assert.ok(text.length > 500)
  assert.equal(isDegenerateRepetition(text), true)
})

test('flags a repeated long line but ignores repeated table separators', () => {
  const line = '这是模型在同一行里反复输出、没有继续推进内容的退化文本。'
  const loop = `前言\n${Array.from({ length: 20 }, () => line).join('\n')}`
  assert.equal(isDegenerateRepetition(loop), true)
  const intro = Array.from(
    { length: 60 },
    (_, index) =>
      `note-${(index * 7919).toString(36)}-${(index * 104729).toString(36)}-${(index * 1299709).toString(36)}`
  ).join(' ')
  const tableOnly = `${intro}\n${Array.from({ length: 10 }, () => '| --- | --- | --- |').join('\n')}`
  assert.ok(tableOnly.length > 500)
  assert.equal(isDegenerateRepetition(tableOnly), false)
})
