import assert from 'node:assert/strict'
import { test } from 'node:test'
import { registerPlugin } from '@capacitor/core'
import {
  AUTOLOAD_BUILTIN_SKILLS,
  BUILTIN_SKILLS,
  DEPRECATED_BUILTIN_SKILLS,
  SKILL_ALIASES,
} from '../src/services/skills/builtinSkills.js'

const files = new Map<string, string>()
const storage = new Map<string, string>()

Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, String(value)),
    removeItem: (key: string) => storage.delete(key),
    clear: () => storage.clear(),
    key: (index: number) => [...storage.keys()][index] ?? null,
    get length() {
      return storage.size
    },
  },
})

const workspace = {
  async listFiles({ path }: { path: string }) {
    const normalized = path.replace(/^\/+|\/+$/g, '')
    const prefix = normalized ? `${normalized}/` : ''
    const entries = new Map<string, Record<string, unknown>>()
    for (const [filePath, content] of files) {
      if (!filePath.startsWith(prefix)) {
        continue
      }
      const rest = filePath.slice(prefix.length)
      const slash = rest.indexOf('/')
      if (slash === -1) {
        entries.set(rest, {
          name: rest,
          path: filePath,
          type: 'file',
          size: content.length,
          modifiedAt: 1,
        })
      } else {
        const dir = rest.slice(0, slash)
        entries.set(dir, {
          name: dir,
          path: `${prefix}${dir}`,
          type: 'directory',
          size: 0,
          modifiedAt: 1,
        })
      }
    }
    if (normalized && entries.size === 0) {
      throw new Error(`Directory does not exist: ${path}`)
    }
    return { entries: [...entries.values()] }
  },
  async readFile({ path }: { path: string }) {
    const content = files.get(path)
    if (content === undefined) {
      throw new Error(`File does not exist: ${path}`)
    }
    return { path, content, size: content.length, truncated: false }
  },
  async writeFile({ path, content }: { path: string; content: string }) {
    files.set(path, content)
    return { path, size: content.length }
  },
  async deleteFile({ path }: { path: string }) {
    for (const key of [...files.keys()]) {
      if (key === path || key.startsWith(`${path}/`)) {
        files.delete(key)
      }
    }
    return { path, deleted: true }
  },
}

registerPlugin('AgentTools', { web: workspace as never })
const skills = await import('../src/services/skills/skills.js')

const SKILL_HEADER = (name: string, description = 'test skill') =>
  `---\nname: ${name}\ndescription: ${JSON.stringify(description)}\n---\n\nTest body\n`

const loadedContent = async (skill: (typeof BUILTIN_SKILLS)[number]) =>
  skill.loadContent
    ? await skill.loadContent()
    : { instructions: skill.instructions ?? '', extraFiles: skill.extraFiles ?? {} }

test('builtin skills use progressive disclosure metadata and clean content', async () => {
  assert.equal(AUTOLOAD_BUILTIN_SKILLS.size, 0)
  assert.deepEqual(BUILTIN_SKILLS.map((skill) => skill.name).sort(), [
    'academic-paper-workflow',
    'html-design-craft',
    'kaoyan-study-engine',
    'ky-study-bridge',
    'mini-app-craft',
    'web-research-and-fetch',
  ])
  for (const skill of BUILTIN_SKILLS) {
    const content = await loadedContent(skill)
    const raw = `---\nname: ${skill.name}\ndescription: ${JSON.stringify(skill.description)}\n---\n\n${content.instructions}\n`
    const parsed = skills.parseSkillMarkdown(raw)
    assert.equal(parsed.name, skill.name)
    assert.ok(parsed.description.length > 0 && parsed.description.length <= 1024)
    assert.ok(content.instructions.trim().length > 0)
    const texts = [skill.description, content.instructions, ...Object.values(content.extraFiles)]
    for (const text of texts) {
      assert.doesNotMatch(text, /C:\\Users\\OYC|显式 Intent|\bIntent\b/)
      assert.doesNotMatch(
        text,
        /web-resource-download|agent-reach-web-search|ky-next-connector|glass-html-page/
      )
    }
  }
})

test('ensureBuiltinSkills installs references and only cleans deprecated builtin copies', async () => {
  for (const name of [
    'web-resource-download',
    'response-craft',
    'ky-next-connector',
    'glass-html-page',
    'custom-skill',
  ]) {
    files.set(`skills/${name}/SKILL.md`, SKILL_HEADER(name))
  }
  storage.set(
    'vc-assistant:skills-state',
    JSON.stringify({
      'web-resource-download': { source: 'builtin', enabled: true, builtinHash: 'old' },
      'response-craft': { source: 'builtin', enabled: true, builtinHash: 'old' },
      'ky-next-connector': { source: 'manual', enabled: true },
      'glass-html-page': { source: 'builtin', enabled: true, builtinHash: 'old' },
      'custom-skill': { source: 'manual', enabled: true },
    })
  )
  storage.set(
    'vc-assistant:selected-skills',
    JSON.stringify({
      s1: [
        'web-resource-download',
        'ky-next-connector',
        'response-craft',
        'glass-html-page',
        'academic-paper-workflow',
      ],
    })
  )

  await skills.ensureBuiltinSkills()

  for (const name of DEPRECATED_BUILTIN_SKILLS) {
    if (name === 'ky-next-connector') {
      assert.ok(files.has(`skills/${name}/SKILL.md`), 'user-overridden skill must be preserved')
    } else {
      assert.equal(files.has(`skills/${name}/SKILL.md`), false)
    }
  }
  assert.ok(files.has('skills/custom-skill/SKILL.md'))

  for (const skill of BUILTIN_SKILLS) {
    assert.ok(files.has(`skills/${skill.name}/SKILL.md`), `${skill.name} SKILL.md missing`)
    const content = await loadedContent(skill)
    for (const relativePath of Object.keys(content.extraFiles)) {
      assert.ok(
        files.has(`skills/${skill.name}/${relativePath}`),
        `${skill.name}/${relativePath} missing`
      )
    }
  }

  const installed = await skills.listInstalledSkills()
  const builtinNames = installed
    .filter((skill) => skill.source === 'builtin')
    .map((skill) => skill.name)
  assert.deepEqual(builtinNames, BUILTIN_SKILLS.map((skill) => skill.name).sort())
  assert.ok(installed.every((skill) => !skill.autoload))

  const { useSkillSelection } = await import('../src/services/skills/selection.js')
  assert.deepEqual(useSkillSelection.getState().selected.s1, [
    'web-research-and-fetch',
    'ky-next-connector',
    'html-design-craft',
    'academic-paper-workflow',
  ])
  assert.equal(SKILL_ALIASES['glass-html-page'], 'html-design-craft')
})

test('旧名别名不会劫持用户自建的同名技能', async () => {
  const { normalizeSelected } = await import('../src/services/skills/selection.js')

  storage.set(
    'vc-assistant:skills-state',
    JSON.stringify({ 'glass-html-page': { source: 'manual', enabled: true } })
  )
  assert.deepEqual(normalizeSelected(['glass-html-page']), ['glass-html-page'])

  storage.set(
    'vc-assistant:skills-state',
    JSON.stringify({ 'glass-html-page': { source: 'builtin', enabled: true } })
  )
  assert.deepEqual(normalizeSelected(['glass-html-page']), ['html-design-craft'])

  storage.clear()
  assert.deepEqual(normalizeSelected(['ky-next-connector']), ['ky-study-bridge'])
})

test('html-design-craft lazy loads palettes, layouts and motion references', async () => {
  const skill = BUILTIN_SKILLS.find((item) => item.name === 'html-design-craft')
  assert.ok(skill?.loadContent, 'html-design-craft should lazy load its content')
  assert.ok(
    skill.description.length >= 170 && skill.description.length <= 210,
    `html-design-craft 描述应控制在 170–210 字: ${skill.description.length}`
  )
  assert.ok(skill.builtinRevision, '懒加载内置技能需要 builtinRevision 以触发内容升级')
  const content = await loadedContent(skill)
  assert.deepEqual(Object.keys(content.extraFiles).sort(), [
    'references/layouts.md',
    'references/motion-and-controls.md',
    'references/palettes.md',
    'references/vocab-reader.md',
  ])
  const all = [content.instructions, ...Object.values(content.extraFiles)].join('\n')
  for (const archetype of [
    '暖纸报刊',
    '瑞士 Bento',
    '暗黑工坊',
    '精密蓝图',
    '轻新粗野',
    '静谧自然',
  ]) {
    assert.ok(content.instructions.includes(archetype), `missing archetype: ${archetype}`)
  }
  for (const palette of [
    'warm-paper',
    'mist-slate',
    'oat-caramel',
    'sage-calm',
    'swiss-press',
    'cream-cobalt',
    'obsidian-amber',
    'midnight-cyan',
  ]) {
    assert.ok(all.includes(`[data-palette="${palette}"]`), `missing palette: ${palette}`)
  }
  assert.ok(content.extraFiles['references/layouts.md'].includes('Editorial Flow'))
  assert.ok(content.extraFiles['references/layouts.md'].includes('Guided Steps / Timeline'))
  assert.ok(content.extraFiles['references/motion-and-controls.md'].includes('linear('))
  assert.ok(content.extraFiles['references/vocab-reader.md'].includes('ky-vocab-data'))
  assert.ok(content.extraFiles['references/vocab-reader.md'].includes('TreeWalker'))
  const readerScript = content.extraFiles['references/vocab-reader.md'].match(
    /<script>\s*([\s\S]*?)\s*<\/script>/
  )
  assert.ok(readerScript, 'vocab-reader template should embed a highlighter script')
  assert.doesNotThrow(() => new Function(readerScript[1]), 'highlighter script must parse as JS')
  assert.ok(content.instructions.includes('match_ky_vocab'))
  assert.ok(content.instructions.includes('prefers-reduced-motion'))
  assert.ok(content.instructions.includes('backdrop-filter'))
  assert.ok(content.instructions.includes('read_file'))
  const vocabReader = content.extraFiles['references/vocab-reader.md'] || ''
  assert.ok(vocabReader.includes('matchKind'))
  assert.ok(vocabReader.includes('relatedTracked'))
  assert.ok(vocabReader.includes('altLemmas'))
  assert.equal(skill.builtinRevision, 5)
  assert.equal(BUILTIN_SKILLS.find((item) => item.name === 'kaoyan-study-engine')?.builtinRevision, 3)
  assert.equal(BUILTIN_SKILLS.find((item) => item.name === 'ky-study-bridge')?.builtinRevision, 2)
  assert.ok(!('references/skeleton.html' in content.extraFiles))
})

test('懒加载内置技能仅改描述也会重装 SKILL.md', async () => {
  files.clear()
  storage.clear()
  const skill = BUILTIN_SKILLS.find((item) => item.name === 'html-design-craft')
  assert.ok(skill)
  const original = skill.description
  try {
    await skills.ensureBuiltinSkills()
    assert.ok(files.get('skills/html-design-craft/SKILL.md')?.includes(original))
    skill.description = `${original}（描述升级测试）`
    await skills.ensureBuiltinSkills()
    assert.ok(files.get('skills/html-design-craft/SKILL.md')?.includes('（描述升级测试）'))
  } finally {
    skill.description = original
  }
})

test('skills-updated 不会在参考文件写完前触发', async () => {
  files.clear()
  storage.clear()
  const partialEvents: number[] = []
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      dispatchEvent: () => {
        if (
          files.has('skills/html-design-craft/SKILL.md') &&
          !files.has('skills/html-design-craft/references/palettes.md')
        ) {
          partialEvents.push(files.size)
        }
      },
    },
  })
  try {
    await skills.ensureBuiltinSkills()
    assert.deepEqual(partialEvents, [])
  } finally {
    delete (globalThis as { window?: unknown }).window
  }
})

test('内置技能默认不常驻正文且常驻元数据有预算上限', () => {
  assert.equal(AUTOLOAD_BUILTIN_SKILLS.size, 0, '默认不应有 autoload 常驻技能正文')
  const totalDescChars = BUILTIN_SKILLS.reduce(
    (sum, skill) => sum + skill.name.length + skill.description.length,
    0
  )
  assert.ok(totalDescChars <= 2_000, `常驻技能元数据超出预算: ${totalDescChars} > 2000`)
  for (const skill of BUILTIN_SKILLS) {
    assert.ok(
      skill.description.length <= 300,
      `${skill.name} 描述过长: ${skill.description.length}`
    )
    assert.ok(!skill.name.includes('connector'), `不应再有连接器同名技能: ${skill.name}`)
    assert.ok(
      !skill.description.includes('ky_next_deliver') && !skill.description.includes('ky_next_push'),
      `${skill.name} 描述残留不存在的旧工具名`
    )
  }
})
