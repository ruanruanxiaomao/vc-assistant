import assert from 'node:assert/strict'
import { test } from 'node:test'
import { registerPlugin } from '@capacitor/core'
import {
  AUTOLOAD_BUILTIN_SKILLS,
  BUILTIN_SKILLS,
  DEPRECATED_BUILTIN_SKILLS,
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
    'glass-html-page',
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
      assert.doesNotMatch(text, /web-resource-download|agent-reach-web-search|ky-next-connector/)
    }
  }
})

test('ensureBuiltinSkills installs references and only cleans deprecated builtin copies', async () => {
  for (const name of [
    'web-resource-download',
    'response-craft',
    'ky-next-connector',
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
    'ky-study-bridge',
    'academic-paper-workflow',
  ])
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
