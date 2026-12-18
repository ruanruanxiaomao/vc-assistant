import assert from 'node:assert/strict'
import { test } from 'node:test'
import { prepareToolArguments } from '../src/services/agent/toolArgs.js'

test('create_skill accepts schema fields without legacy content field', () => {
  const args = prepareToolArguments('create_skill', {
    name: 'my-skill',
    description: 'desc',
    instructions: '# body',
  })
  assert.equal(args.name, 'my-skill')
  assert.equal(args.description, 'desc')
  assert.equal(args.instructions, '# body')
  assert.throws(
    () => prepareToolArguments('create_skill', { name: 'x', description: 'd' }),
    /instructions/
  )
})

test('web download/article use filename and 25MB default maxBytes', () => {
  const download = prepareToolArguments('download_web_resource', {
    url: 'https://example.com/a.bin',
    filename: 'a.bin',
  })
  assert.equal(download.filename, 'a.bin')
  assert.equal(download.maxBytes, String(25 * 1024 * 1024))
  const article = prepareToolArguments('save_web_article', {
    url: 'https://example.com/post',
    filename: 'post.md',
  })
  assert.equal(article.filename, 'post.md')
  assert.throws(
    () => prepareToolArguments('download_web_resource', { url: 'https://example.com' }),
    /filename/
  )
})

test('numeric optional defaults are not coerced from empty string to zero', () => {
  assert.equal(prepareToolArguments('search_chat_history', { query: 'q' }).limit, '5')
  assert.equal(prepareToolArguments('list_installed_apps', {}).limit, '20')
  assert.equal(
    prepareToolArguments('search_chat_history', { query: 'q', limit: 100 }).limit,
    '10'
  )
})

test('browser_act requires action', () => {
  assert.throws(() => prepareToolArguments('browser_act', {}), /action/)
  assert.equal(prepareToolArguments('browser_act', { action: 'scroll' }).action, 'scroll')
})
