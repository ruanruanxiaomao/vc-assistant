import assert from 'node:assert/strict'
import { test } from 'node:test'

;(globalThis as Record<string, unknown>).__API_ORIGIN__ = 'https://api.deepseek.com'

const {
  KY_VOCAB_NOT_SYNCED_REASON,
  matchKyVocabInWorkspace,
  matchKyVocabText,
} = await import('../src/services/connectors/kyVocabMatcher.js')
const { prepareToolArguments } = await import('../src/services/agent/toolArgs.js')
const { requiredCapabilityForTool } = await import('../src/services/agent/toolPermissions.js')

const dict = {
  words: [
    ['adapt', '适应；改编', 100],
    ['adopt', '采纳；收养', 90],
    ['adept', '熟练的', 80],
    ['according to', '根据', 120],
    ['forbid', '禁止', 110],
    ['analysis', '分析', 105],
    ['criterion', '标准', 95],
    ['undermine', '暗中破坏', 85],
    ['study', '学习；研究', 200],
    ['meeting', '会议', 150],
    ['meet', '遇见', 190],
    ['interesting', '有趣的', 140],
    ['interest', '兴趣', 180],
    ['art', '艺术', 70],
    ['article', '文章', 160],
    ['well-known', '著名的', 60],
    ['the', '这个', 500],
    ['and', '和', 400],
    ['to', '到', 450],
  ] as Array<[string, string, number]>,
  inflections: {
    forbade: 'forbid',
    analyses: 'analysis',
    criteria: 'criterion',
    undermined: 'undermine',
    studied: 'study',
    adapted: 'adapt',
  },
  stopwords: ['the', 'and', 'to'],
  simGroups: [
    {
      g: [
        { w: 'adapt', ipa: '/əˈdæpt/', pos: 'v.', cn: '适应；改编' },
        { w: 'adopt', ipa: '/əˈdɑːpt/', pos: 'v.', cn: '采纳；收养' },
      ],
      tip: 'adapt 强调适应；adopt 强调采纳。',
    },
  ],
  synGroups: [
    {
      s: [
        { w: 'study', pos: 'v.', cn: '学习；研究' },
        { w: 'learn', pos: 'v.', cn: '学会' },
      ],
      diff: 'study 偏系统研究；learn 偏习得。',
      ex: 'She studies the problem.',
    },
  ],
}

const state = {
  syncedAt: '2026-01-01T00:00:00Z',
  srs: {
    adapt: { s: 1, due: '2020-01-01', lapses: 2 },
    forbid: { s: 0, due: '', lapses: 0 },
    analysis: { s: 1, due: '2020-01-01', lapses: 0 },
    criterion: { s: 2, due: '2999-01-01', lapses: 0 },
    study: { s: 1, due: '2999-01-01', lapses: 0 },
  },
  fav: ['forbid'],
}

test('phrase longest match and punctuation guard work', () => {
  const { matches } = matchKyVocabText('According to the study, according, to is not a phrase.', dict, state)
  const phrase = matches.find((item) => item.lemma === 'according to')
  assert.ok(phrase)
  assert.equal(phrase?.count, 1)
  assert.deepEqual(phrase?.surfaces, ['According to'])
  assert.equal(matches.some((item) => item.lemma === 'the'), false)
})

test('irregular inflections resolve and independent derivatives stay intact', () => {
  const text =
    'He forbade it; analyses of criteria undermined the study. meeting interesting well-known.'
  const { matches } = matchKyVocabText(text, dict, state, { mode: 'all' })
  const lemmas = matches.map((item) => item.lemma)
  for (const lemma of ['forbid', 'analysis', 'criterion', 'undermine', 'study', 'meeting', 'interesting', 'well-known']) {
    assert.ok(lemmas.includes(lemma), `missing ${lemma}`)
  }
  assert.equal(lemmas.includes('meet'), false)
  assert.equal(lemmas.includes('interest'), false)
})

test('tiers, filters, sorting, maxWords and stopword override behave deterministically', () => {
  const text = 'The adapt forbid analysis study criterion to adapt.'
  const smart = matchKyVocabText(text, dict, state, { mode: 'smart' })
  assert.deepEqual(
    smart.matches.map((item) => [item.lemma, item.tier]),
    [
      ['adapt', 'wrong'],
      ['forbid', 'fav'],
      ['analysis', 'due'],
      ['study', 'learning'],
    ]
  )
  assert.equal(smart.matches.find((item) => item.lemma === 'adapt')?.count, 2)
  assert.equal(smart.matches[0]?.lapses, 2)
  assert.equal(smart.matches[0]?.sim?.words.length, 2)
  assert.equal(smart.matches.find((item) => item.lemma === 'study')?.syn?.diff.includes('learn'), true)
  assert.equal(smart.matches.some((item) => item.lemma === 'the'), false)
  assert.equal(smart.matches.some((item) => item.lemma === 'to'), false)

  const weak = matchKyVocabText(text, dict, state, { mode: 'weak' })
  assert.deepEqual(
    weak.matches.map((item) => item.lemma),
    ['adapt', 'forbid', 'analysis']
  )
  const all = matchKyVocabText(text, dict, state, { mode: 'all' })
  assert.ok(all.matches.some((item) => item.lemma === 'criterion' && item.tier === 'mastered'))
  const limited = matchKyVocabText(text, dict, state, { maxWords: 2 })
  assert.equal(limited.stats.total, 4)
  assert.equal(limited.matches.length, 2)
  const noRelations = matchKyVocabText(text, dict, state, { includeRelations: false })
  assert.equal(noRelations.matches[0]?.sim, undefined)

  const favStopwordState = { ...state, fav: ['the'] }
  const favStopword = matchKyVocabText('The study', dict, favStopwordState)
  assert.ok(favStopword.matches.some((item) => item.lemma === 'the' && item.tier === 'fav'))
})

test('missing KY snapshot degrades with explicit guidance', async () => {
  const result = await matchKyVocabInWorkspace('study')
  assert.deepEqual(result, { available: false, reason: KY_VOCAB_NOT_SYNCED_REASON })
})

test('match_ky_vocab schema metadata defaults and readonly permission', () => {
  const args = prepareToolArguments('match_ky_vocab', { text: 'hello' })
  assert.equal(args.mode, undefined)
  assert.equal(args.maxWords, '120')
  assert.throws(
    () => prepareToolArguments('match_ky_vocab', { text: 'hi', mode: 'off' }),
    /mode/
  )
  assert.throws(() => prepareToolArguments('match_ky_vocab', {}), /text/)
  assert.equal(requiredCapabilityForTool('match_ky_vocab'), 'readonly')
})

const goldenDict = {
  words: [
    ['find', '发现', 500], ['found', '建立', 80], ['see', '看见', 600], ['saw', '锯', 40],
    ['rise', '上升', 200], ['rose', '玫瑰', 60], ['leave', '离开', 300], ['left', '左边', 150],
    ['feel', '感觉', 300], ['felt', '毛毡', 20], ['fall', '下落', 200], ['fell', '砍伐', 20],
    ['bear', '承受', 120], ['bore', ' bore', 20], ['grind', '研磨', 30], ['ground', '地面', 200],
    ['wind', '风', 180], ['wound', '伤口', 60], ['lie', '躺', 150], ['lay', '放置', 150],
    ['be', '是', 900], ['better', '更好', 100], ['best', '最好', 100], ['good', '好', 400],
    ['worse', '更坏', 100], ['worst', '最坏', 100], ['bad', '坏', 300],
    ['labor', '劳动', 200], ['practise', '练习', 100], ['happy', '快乐', 200],
    ['serious', '严肃', 200], ['protect', '保护', 200], ['research', '研究', 200],
    ['invest', '投资', 150], ['economic', '经济的', 150], ['physical', '身体的', 150],
    ['hard', '困难的', 200], ['hardly', '几乎不', 100], ['universe', '宇宙', 80],
    ['university', '大学', 200], ['depart', '出发', 80], ['department', '部门', 200],
    ['pet', '宠物', 100], ['park', '公园', 100], ['bake', '烘焙', 80], ['care', '关心', 200],
    ['ice', '冰', 100], ['cream', '奶油', 100], ['account', '账户/解释', 200], ['factor', '因素', 150],
    ['decline', '下降', 150], ['destroy', '摧毁', 120], ['damage', '损害', 120], ['car', '汽车', 150],
    ['X-ray', 'X射线', 10], ['well-known', '著名的', 60], ['up-to-date', '最新的', 40],
    ['so-called', '所谓的', 40], ['grown-up', '成年人', 40], ['problem', '问题', 400],
    ['inspect', '检查', 100], ['policy', '政策', 100], ['fail', '失败', 100],
    ['decide', '决定', 100], ['new', '新的', 300], ['charity', '慈善', 60], ['examine', '检查', 100],
    ['room', '房间', 200], ['meet', '遇见', 200], ['being', '存在', 100],
  ] as Array<[string, string, number]>,
  inflections: {
    am: 'be', are: 'be', is: 'be', was: 'be', were: 'be', been: 'be', being: 'be',
    factors: 'factor', inspected: 'inspect', failed: 'fail', decided: 'decide',
    examined: 'examine', 'x-rays': 'X-ray', emigrants: 'emigrant', proscribed: 'proscribe', met: 'meet',
  },
  dualRole: {
    found: ['find'], saw: ['see'], rose: ['rise'], left: ['leave'], felt: ['feel'],
    fell: ['fall'], bore: ['bear'], ground: ['grind'], wound: ['wind'], lay: ['lie'],
    being: ['be'], better: ['good'], best: ['good'], worse: ['bad'], worst: ['bad'],
  },
  variants: { labour: 'labor', practice: 'practise' },
  derivations: {
    happiness: 'happy', happily: 'happy', seriously: 'serious', protection: 'protect',
    protections: 'protect', researcher: 'research', researchers: 'research',
    investor: 'invest', investors: 'invest', economically: 'economic',
    physically: 'physical', worsen: 'worse',
  },
  phrases: [
    ['ice cream', '冰淇淋', 'noun_tail'],
    ['living room', '客厅', 'noun_tail'],
    ['account for', '解释、占', 'verb_head'],
  ] as Array<[string, string, 'fixed' | 'noun_tail' | 'verb_head']>,
  stopwords: ['be', 'find', 'see', 'feel'],
  simGroups: [
    {
      g: [
        { w: 'adept', ipa: '/əˈdept/', pos: 'adj.', cn: '熟练的' },
        { w: 'morale', ipa: '/məˈræl/', pos: 'n.', cn: '士气' },
      ],
      tip: 'adept vs adapt',
    },
  ],
  synGroups: [
    {
      s: [
        { w: 'damage', pos: 'v./n.', cn: '损害' },
        { w: 'destroy', pos: 'v.', cn: '摧毁' },
      ],
      diff: 'damage 可修复；destroy 彻底摧毁。',
      ex: '',
    },
    {
      s: [
        { w: 'emigrant', pos: 'n.', cn: '移民' },
        { w: 'proscribe', pos: 'v.', cn: '禁止' },
        { w: 'allusion', pos: 'n.', cn: '暗指' },
        { w: 'emend', pos: 'v.', cn: '校订' },
      ],
      diff: '辨析词组',
      ex: '',
    },
  ],
}

const goldenState = {
  syncedAt: '2026-01-01T00:00:00Z',
  srs: {},
  fav: ['be'],
}

test('D1/D2: dual-role context disambiguation and core be irregulars', () => {
  const found = matchKyVocabText('Researchers found that the policy failed.', goldenDict, goldenState, { mode: 'all' })
  const find = found.matches.find((m) => m.lemma === 'find')
  assert.equal(find?.matchKind, 'inflection')
  assert.ok(find?.altLemmas?.includes('found'))
  const own = matchKyVocabText('They decided to found a new charity.', goldenDict, goldenState, { mode: 'all' })
  assert.equal(own.matches.find((m) => m.lemma === 'found')?.matchKind, 'exact')
  const rose = matchKyVocabText('I saw a rose on the ground.', goldenDict, goldenState, { mode: 'all' }).matches
  assert.equal(rose.find((m) => m.lemma === 'see')?.surfaces[0], 'saw')
  assert.equal(rose.find((m) => m.lemma === 'rose')?.matchKind, 'exact')
  const roseVerb = matchKyVocabText('Prices rose sharply after he left.', goldenDict, goldenState, { mode: 'all' }).matches
  assert.equal(roseVerb.find((m) => m.lemma === 'rise')?.surfaces[0], 'rose')
  assert.equal(roseVerb.find((m) => m.lemma === 'leave')?.surfaces[0], 'left')
  const leftNoun = matchKyVocabText('Turn to the left side of the road.', goldenDict, goldenState, { mode: 'all' }).matches
  assert.equal(leftNoun.find((m) => m.lemma === 'left')?.matchKind, 'exact')
  const felt = matchKyVocabText('He felt a deep wound on his arm.', goldenDict, goldenState, { mode: 'all' }).matches
  assert.equal(felt.find((m) => m.lemma === 'feel')?.surfaces[0], 'felt')
  const be = matchKyVocabText('I am, you are, he is, they were, she was, been, being', goldenDict, goldenState, { mode: 'all' })
  assert.deepEqual(be.matches.map((m) => m.lemma), ['be'])
})

test('D3/D4: variants, chained derivations, blocklist and proper noun guard', () => {
  const text = 'labour laboured practice practiced practicing happiness happily seriously protections researchers investors economically physically worsened'
  const byLemma = Object.fromEntries(matchKyVocabText(text, goldenDict, goldenState, { mode: 'all' }).matches.map((m) => [m.lemma, m]))
  assert.equal(byLemma.labor?.matchKind, 'variant')
  assert.equal(byLemma.practise?.matchKind, 'variant')
  for (const [lemma, surface] of [
    ['happy', 'happiness'], ['serious', 'seriously'], ['protect', 'protections'],
    ['research', 'researchers'], ['invest', 'investors'], ['economic', 'economically'],
    ['physical', 'physically'], ['worse', 'worsened'],
  ]) {
    assert.ok(byLemma[lemma]?.surfaces.includes(surface), `${surface} -> ${lemma}`)
    assert.equal(byLemma[lemma]?.matchKind, 'derived')
  }
  const blocked = matchKyVocabText('hardly university department', goldenDict, goldenState, { mode: 'all' }).matches
  assert.deepEqual(
    blocked.map((m) => m.lemma).sort(),
    ['department', 'hardly', 'university']
  )
  const names = matchKyVocabText('Peter Parker met Baker in London.', goldenDict, goldenState, { mode: 'all' }).matches
  assert.equal(names.some((m) => ['pet', 'park', 'bake'].includes(m.lemma)), false)
  const startName = matchKyVocabText('Parker argued that pets need care.', goldenDict, goldenState, { mode: 'all' }).matches
  assert.equal(startName.some((m) => m.lemma === 'park'), false)
})

test('D5/D6/D7/D8: relation words, relatedTracked, phrases and case-sensitive SRS', () => {
  const rel = matchKyVocabText('adept morale emigrants proscribed allusions emend', goldenDict, goldenState, { mode: 'all' }).matches
  assert.equal(rel.length, 6)
  assert.equal(rel.find((m) => m.lemma === 'adept')?.matchKind, 'relation')
  const wrongState = { ...goldenState, srs: { destroy: { s: 1, due: '2999-01-01', lapses: 2 } } }
  const damage = matchKyVocabText('A damaged car.', goldenDict, wrongState, { mode: 'weak' }).matches
  assert.ok(damage.find((m) => m.lemma === 'damage')?.relatedTracked?.some((r) => r.lemma === 'destroy' && r.tier === 'wrong'))
  const ice = matchKyVocabText('The ice creams are cold.', goldenDict, goldenState, { mode: 'all' }).matches
  assert.equal(ice.find((m) => m.lemma === 'ice cream')?.surfaces[0], 'ice creams')
  const account = matchKyVocabText('These factors accounted for the decline.', goldenDict, goldenState, { mode: 'all' }).matches
  assert.equal(account.find((m) => m.lemma === 'account for')?.surfaces[0], 'accounted for')
  const xrayState = { ...goldenState, srs: { 'X-ray': { s: 1, due: '2999-01-01', lapses: 1 } } }
  assert.equal(matchKyVocabText('X-rays were found.', goldenDict, xrayState, { mode: 'all' }).matches[0].tier, 'wrong')
})

const GOLDEN_SENTENCES = [
  'It is a well-known up-to-date so-called grown-up problem.',
  'The ice creams and living rooms were inspected.',
  'These factors accounted for the decline.',
  'Researchers found that the policy failed.',
  'They decided to found a new charity.',
  'Labour practice happiness seriously protections researchers.',
  'Adept morale and emigrants were proscribed.',
  'Peter Parker met Baker in London.',
  'I am, you are, he is, they were, she was, been, being.',
  'The X-rays were examined.',
]

const GOLDEN_EXPECTED: Array<Array<[string, string, string, string[]]>> = [
  [['be', 'inflection', 'fav', []], ['well-known', 'exact', 'new', []], ['up-to-date', 'exact', 'new', []], ['so-called', 'exact', 'new', []], ['grown-up', 'exact', 'new', []], ['problem', 'exact', 'new', []]],
  [['ice cream', 'phrase', 'new', []], ['living room', 'phrase', 'new', []], ['be', 'inflection', 'fav', []], ['inspect', 'inflection', 'new', []]],
  [['factor', 'inflection', 'new', []], ['account for', 'phrase', 'new', []], ['decline', 'exact', 'new', []]],
  [['research', 'derived', 'new', []], ['find', 'inflection', 'new', ['found']], ['policy', 'exact', 'new', []], ['fail', 'inflection', 'new', []]],
  [['decide', 'inflection', 'new', []], ['found', 'exact', 'new', ['find']], ['new', 'exact', 'new', []], ['charity', 'exact', 'new', []]],
  [['labor', 'variant', 'new', []], ['practise', 'variant', 'new', []], ['happy', 'derived', 'new', []], ['serious', 'derived', 'new', []], ['protect', 'derived', 'new', []], ['research', 'derived', 'new', []]],
  [['adept', 'relation', 'new', []], ['morale', 'relation', 'new', []], ['emigrant', 'inflection', 'new', []], ['be', 'inflection', 'fav', []], ['proscribe', 'inflection', 'new', []]],
  [['meet', 'inflection', 'new', []]],
  [['be', 'inflection', 'fav', ['being']]],
  [['X-ray', 'inflection', 'new', []], ['be', 'inflection', 'fav', []], ['examine', 'inflection', 'new', []]],
]

test('golden 10-sentence consistency with KY matchTextVocab', () => {
  for (let i = 0; i < GOLDEN_SENTENCES.length; i += 1) {
    const { matches } = matchKyVocabText(GOLDEN_SENTENCES[i], goldenDict, goldenState, { mode: 'all', maxWords: 0 })
    const actual = matches.map((m) => [m.lemma, m.matchKind, m.tier, m.altLemmas ?? []]).sort((a, b) => String(a[0]).localeCompare(String(b[0])))
    const expected = [...GOLDEN_EXPECTED[i]].sort((a, b) => a[0].localeCompare(b[0]))
    assert.deepEqual(actual, expected, GOLDEN_SENTENCES[i])
  }
})

test('extended word tuple exposes ipa, core/academic flags and cefr labels', () => {
  const extended = {
    ...goldenDict,
    words: [['abandon', '放弃', 91, '/əˈbændən/', 5, 4]] as Array<
      [string, string, number, string?, number?, number?]
    >,
  }
  const result = matchKyVocabText('abandon', extended, { syncedAt: '', srs: {}, fav: [] }, { mode: 'all' })
  const hit = result.matches.find((item) => item.lemma === 'abandon')
  assert.equal(hit?.ipa, '/əˈbændən/')
  assert.equal(hit?.isCore, true)
  assert.equal(hit?.isAcademic, true)
  assert.equal(hit?.cefr, 'B2')
  const legacy = matchKyVocabText('study', goldenDict, goldenState, { mode: 'all' })
  assert.equal(legacy.matches.find((item) => item.lemma === 'study')?.ipa, undefined)
})

test('legacy v1 dict snapshot exposes explicit warning and no truncation diagnostics', () => {
  const legacy = { ...goldenDict, variants: undefined, derivations: undefined, dualRole: undefined, phrases: undefined }
  const result = matchKyVocabText('Labour practice happiness', legacy, goldenState, { mode: 'all', maxWords: 0 })
  assert.equal(result.isV2Dict, false)
  assert.ok(result.warning?.includes('v1'))
  assert.ok(result.warning?.includes('立即同步词库到 VC'))
  assert.equal(result.truncated, false)
  const limited = matchKyVocabText('Labour practice happiness', goldenDict, goldenState, { mode: 'all', maxWords: 1 })
  assert.equal(limited.truncated, true)
})
