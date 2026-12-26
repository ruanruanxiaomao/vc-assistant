import assert from 'node:assert/strict'
import { test } from 'node:test'
import { prepareToolArguments } from '../src/services/agent/toolArgs.js'
import { assistantTools } from '../src/services/agent/toolSchemas/assistantTools.js'
import { workspaceTools } from '../src/services/agent/toolSchemas/workspaceTools.js'

test('tool schemas do not require fields that handlers default', () => {
  const requiredOf = (tools: typeof workspaceTools, name: string) => {
    const tool = tools.find((item) => item.function.name === name)
    assert.ok(tool, `missing tool ${name}`)
    return (tool.function.parameters.required ?? []) as string[]
  }
  assert.deepEqual(requiredOf(assistantTools, 'create_scheduled_task'), [
    'title',
    'prompt',
    'date',
    'time',
    'repeat',
  ])
  assert.deepEqual(requiredOf(workspaceTools, 'stat_file'), [])
  assert.equal(
    prepareToolArguments('create_scheduled_task', {
      title: 't',
      prompt: 'p',
      date: '2026-01-01',
      time: '09:00',
      repeat: 'once',
    }).category,
    undefined
  )
  assert.equal(prepareToolArguments('stat_file', {}).path, undefined)
})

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

test('archive and move tool arguments validate arrays, levels and charset', async () => {
  const { stringListArg, passwordErrorToJson } = await import('../src/services/agent/toolRuntime.js')
  assert.deepEqual(stringListArg([' a.txt ', '', 'sub']), ['a.txt', 'sub'])
  assert.deepEqual(stringListArg('["a.pdf","b.md"]'), ['a.pdf', 'b.md'])
  assert.deepEqual(stringListArg('single.zip'), ['single.zip'])
  assert.deepEqual(stringListArg(undefined), [])

  const zipArgs = prepareToolArguments('zip_files', {
    sources: ['a.md', 'code'],
    destZip: 'out.zip',
    level: 99,
    password: 'secret',
  })
  assert.equal(zipArgs.destZip, 'out.zip')
  assert.equal(zipArgs.level, '9')
  assert.equal(zipArgs.password, 'secret')

  assert.throws(() => prepareToolArguments('zip_files', { destZip: 'out.zip' }), /sources/)
  assert.throws(
    () => prepareToolArguments('unzip_file', { srcArchive: 'a.zip', charset: 'latin1' }),
    /charset/
  )
  assert.equal(prepareToolArguments('list_archive', { path: 'a.zip' }).maxEntries, '2000')
  assert.deepEqual(prepareToolArguments('phone_zip_path', { sources: ['a'], to: 'b.zip' }), {
    sources: '["a"]',
    to: 'b.zip',
  })
  assert.equal(prepareToolArguments('phone_zip_path', { to: 'b.zip' }).sources, undefined)

  const needPass = passwordErrorToJson(Object.assign(new Error('需要密码'), { code: 'NEED_PASSWORD' }))
  assert.ok(needPass && JSON.parse(needPass).code === 'NEED_PASSWORD')
  assert.equal(passwordErrorToJson(new Error('普通错误')), null)
})

test('shared writable workspace predicate rejects empty, private and mount paths', async () => {
  const { canWriteWorkspacePath } = await import('../src/services/agent/toolRuntime.js')
  assert.equal(await canWriteWorkspacePath('notes/a.md'), true)
  for (const path of ['', 'system-files/a.txt', 'phone-files/a.pdf', 'phone-folders/m1/a.txt']) {
    assert.equal(await canWriteWorkspacePath(path), false, `expected not writable: ${path}`)
  }
})
