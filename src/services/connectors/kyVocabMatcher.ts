import { AgentTools } from '../agent/agentToolsPlugin.js'

export type VocabTier = 'wrong' | 'fav' | 'due' | 'learning' | 'new' | 'mastered' | 'article'
export type VocabFilterMode = 'smart' | 'weak' | 'unmastered' | 'all' | 'off'

/** 命中路径类型：与 KY matcher.ts 完全一致 */
export type MatchKind =
  | 'exact'
  | 'inflection'
  | 'variant'
  | 'derived'
  | 'phrase'
  | 'relation'
  | 'article'

export type RelatedTrackedHint = {
  lemma: string
  tier: 'wrong' | 'fav' | 'due'
  kind: 'sim' | 'syn'
}

export type KyVocabMatchSummary = {
  lemma: string
  surfaces: string[]
  cn: string
  freq: number
  tier: VocabTier
  matchKind: MatchKind
  lapses: number
  fav: boolean
  due: string
  count: number
  ipa?: string
  isCore?: boolean
  isAcademic?: boolean
  cefr?: string
  altLemmas?: string[]
  relatedTracked?: RelatedTrackedHint[]
  sim?: { words: Array<{ w: string; ipa: string; pos: string; cn: string }>; tip: string }
  syn?: { words: Array<{ w: string; pos: string; cn: string }>; diff: string; ex?: string }
}

export type KyVocabStats = {
  total: number
  wrong: number
  fav: number
  due: number
  learning: number
  new: number
  mastered: number
  article: number
}

export type KyVocabMatchResult =
  | {
      available: true
      stats: KyVocabStats
      matches: KyVocabMatchSummary[]
      dictSyncedAt: string
      dictVersion: string
      isV2Dict: boolean
      truncated: boolean
      warning?: string
    }
  | { available: false; reason: string }

export type MatchKyVocabOptions = {
  mode?: VocabFilterMode
  maxWords?: number
  includeRelations?: boolean
}

type WordTuple = [
  string,
  string,
  number,
  ipa?: string,
  flags?: number,
  cefr?: number,
]
type WordInfo = {
  word: string
  cn: string
  freq: number
  pos?: string
  ipa?: string
  isCore?: boolean
  isAcademic?: boolean
  cefr?: string
}
type SimGroup = { g: Array<{ w: string; ipa: string; pos: string; cn: string }>; tip: string }
type SynGroup = { s: Array<{ w: string; pos: string; cn: string }>; diff: string; ex: string }
type PhraseEntry = [string, string, 'fixed' | 'noun_tail' | 'verb_head']
type PhraseInfo = { words: string[]; type: PhraseEntry[2] }
type Resolved = { lemma: string; matchKind: MatchKind; altLemmas?: string[] }

type DictSnapshot = {
  words: WordTuple[]
  inflections: Record<string, string>
  stopwords: string[]
  simGroups: SimGroup[]
  synGroups: SynGroup[]
  variants?: Record<string, string>
  derivations?: Record<string, string>
  dualRole?: Record<string, string[]>
  phrases?: PhraseEntry[]
  dictVersion?: string
}

type StateRecord = { s: number; due: string; lapses: number }
type StateSnapshot = { syncedAt: string; srs: Record<string, StateRecord>; fav: string[] }
type KyVocabMeta = {
  dictVersion: string
  stateSyncedAt: string
  wordCount: number
  trackedCount: number
}

type VocabIndex = {
  wordMap: Map<string, WordInfo>
  relationWordMap: Map<string, WordInfo>
  phraseMap: Map<string, WordInfo>
  phraseByFirst: Map<string, PhraseInfo[]>
  inflections: Record<string, string>
  dualRole: Record<string, string[]>
  variants: Record<string, string>
  derivations: Record<string, string>
  blocklist: ReadonlySet<string>
  stopwords: Set<string>
  simIndex: Map<string, number>
  synIndex: Map<string, number>
}

type Token = {
  raw: string
  lower: string
  start: number
  end: number
  isTitleCase: boolean
  isSentenceStart: boolean
}

type MatchState = {
  index: VocabIndex
  srs: Map<string, StateRecord>
  fav: Set<string>
  today: string
}

const SNAPSHOT_DIR = 'imports/ky-next'
const META_PATH = `${SNAPSHOT_DIR}/vocab_meta.json`
const DICT_PATH = `${SNAPSHOT_DIR}/vocab_dict.json`
const STATE_PATH = `${SNAPSHOT_DIR}/vocab_state.json`
const MAX_SNAPSHOT_BYTES = 10 * 1024 * 1024
const SEGMENTER = new Intl.Segmenter('en', { granularity: 'word' })
const POSSESSIVE = /^(.+)['’]s$/i
const SENTENCE_END = /[.!?。！？\n]|[”"’']\s*[.!?。！？\n]/
const CEFR_LABELS = ['', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const
const TIER_ORDER: Record<VocabTier, number> = {
  wrong: 0,
  fav: 1,
  due: 2,
  learning: 3,
  new: 4,
  mastered: 5,
  article: 6,
}

const DET_OR_ADJ = new Set([
  'a',
  'an',
  'the',
  'this',
  'that',
  'these',
  'those',
  'my',
  'your',
  'his',
  'her',
  'its',
  'our',
  'their',
  'one',
  'two',
  'some',
  'any',
  'every',
  'each',
  'no',
  'red',
  'white',
  'wild',
  'fresh',
  'deep',
  'open',
  'solid',
  'common',
  'middle',
  'higher',
  'moral',
  'hand',
  'chain',
  'power',
  'electric',
  'wool',
])
const AUX_OR_MODAL = new Set([
  'to',
  'will',
  'would',
  'can',
  'could',
  'shall',
  'should',
  'may',
  'might',
  'must',
  'do',
  'does',
  'did',
])
const PERFECT_OR_PASSIVE = new Set([
  'be',
  'am',
  'is',
  'are',
  'was',
  'were',
  'been',
  'being',
  'have',
  'has',
  'had',
  'get',
  'got',
  'gotten',
])
const LEFT_NOUN_RIGHT = new Set([
  'side',
  'hand',
  'wing',
  'turn',
  'corner',
  'foot',
  'eye',
  'arm',
  'ear',
  'lane',
  'margin',
  'column',
  'bank',
])
/** 与 KY DERIVATION_BLOCKLIST 同源语义漂移防线（旧快照无该字段时启用默认集）。 */
const DEFAULT_DERIVATION_BLOCKLIST = new Set([
  'hardly',
  'lately',
  'nearly',
  'shortly',
  'scarcely',
  'actually',
  'presently',
  'directly',
  'awfully',
  'terribly',
  'university',
  'casualty',
  'faculty',
  'apartment',
  'department',
  'secretary',
  'country',
  'number',
  'corner',
  'butter',
  'letter',
  'matter',
  'water',
  'summer',
  'winter',
  'dinner',
  'finger',
  'mother',
  'father',
  'brother',
  'sister',
  'other',
  'another',
  'either',
  'neither',
  'master',
  'cluster',
  'register',
  'administration',
  'organization',
  'organise',
  'morning',
  'evening',
  'building',
  'meeting',
  'feeling',
  'meaning',
  'thing',
  'something',
  'anything',
  'everything',
  'nothing',
  'willing',
  'darling',
  'parker',
  'baker',
  'miller',
  'carter',
  'walker',
  'hunter',
  'turner',
  'cooper',
])

export const KY_VOCAB_NOT_SYNCED_REASON =
  '暂未读到 KY 词库快照，请在 KY 中「立即同步词库到 VC」，或保持 KY 与 VC 同时打开一次。'

type CachedSnapshot = {
  signature: string
  meta: KyVocabMeta
  index: VocabIndex
  dict: DictSnapshot
  state: StateSnapshot
}

let cachedSnapshot: CachedSnapshot | null = null
let cachedDict: { version: string; index: VocabIndex; dict: DictSnapshot } | null = null

export const invalidateKyVocabCache = (): void => {
  cachedSnapshot = null
  cachedDict = null
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)

function parseDict(raw: unknown): DictSnapshot {
  if (!isRecord(raw)) {
    throw new Error('KY 词库实体格式异常，请重新同步')
  }
  const { words, inflections, stopwords, simGroups, synGroups } = raw
  if (
    !Array.isArray(words) ||
    !isRecord(inflections) ||
    !Array.isArray(stopwords) ||
    !Array.isArray(simGroups) ||
    !Array.isArray(synGroups)
  ) {
    throw new Error('KY 词库实体缺少 words/inflections/stopwords/simGroups/synGroups')
  }
  const recordOf = (value: unknown): Record<string, string> => {
    if (!isRecord(value)) {return {}}
    const out: Record<string, string> = {}
    for (const [key, item] of Object.entries(value)) {
      if (typeof item === 'string') {out[key] = item}
    }
    return out
  }
  const arrayOfStringArray = (value: unknown): Record<string, string[]> => {
    if (!isRecord(value)) {return {}}
    const out: Record<string, string[]> = {}
    for (const [key, item] of Object.entries(value)) {
      if (Array.isArray(item)) {out[key] = item.filter((x): x is string => typeof x === 'string')}
    }
    return out
  }
  return {
    words: words as DictSnapshot['words'],
    inflections: recordOf(inflections),
    stopwords: stopwords.filter((word): word is string => typeof word === 'string'),
    simGroups: simGroups as SimGroup[],
    synGroups: synGroups as SynGroup[],
    variants: recordOf(raw.variants),
    derivations: recordOf(raw.derivations),
    dualRole: arrayOfStringArray(raw.dualRole),
    phrases: Array.isArray(raw.phrases) ? (raw.phrases as PhraseEntry[]) : [],
    dictVersion: typeof raw.dictVersion === 'string' ? raw.dictVersion : undefined,
  }
}

function parseState(raw: unknown): StateSnapshot {
  if (!isRecord(raw) || !isRecord(raw.srs) || !Array.isArray(raw.fav)) {
    throw new Error('KY 词库状态格式异常，需要 syncedAt/srs/fav')
  }
  const srs: Record<string, StateRecord> = {}
  for (const [word, value] of Object.entries(raw.srs)) {
    if (!isRecord(value)) {continue}
    const s = typeof value.s === 'number' && Number.isFinite(value.s) ? value.s : 0
    const due = typeof value.due === 'string' ? value.due : ''
    const lapses =
      typeof value.lapses === 'number' && Number.isFinite(value.lapses) ? value.lapses : 0
    srs[word.toLowerCase()] = { s, due, lapses }
  }
  const fav = raw.fav.filter((word): word is string => typeof word === 'string' && word.length > 0)
  return {
    syncedAt: typeof raw.syncedAt === 'string' ? raw.syncedAt : '',
    srs,
    fav: fav.map((word) => word.toLowerCase()),
  }
}

function parseMeta(raw: unknown): KyVocabMeta {
  if (!isRecord(raw) || typeof raw.dictVersion !== 'string' || !raw.dictVersion.trim()) {
    throw new Error('KY 词库元信息缺少 dictVersion')
  }
  return {
    dictVersion: raw.dictVersion,
    stateSyncedAt: typeof raw.stateSyncedAt === 'string' ? raw.stateSyncedAt : '',
    wordCount: typeof raw.wordCount === 'number' ? raw.wordCount : 0,
    trackedCount: typeof raw.trackedCount === 'number' ? raw.trackedCount : 0,
  }
}

function buildRelationIndex(groups: Array<{ words: Array<{ w: string }> }>): Map<string, number> {
  const index = new Map<string, number>()
  groups.forEach((group, gi) => {
    for (const item of group.words) {
      const key = item.w.toLowerCase()
      if (!index.has(key)) {index.set(key, gi)}
    }
  })
  return index
}

function buildVocabIndex(dict: DictSnapshot): VocabIndex {
  const wordMap = new Map<string, WordInfo>()
  for (const [word, cn, freq, ipa, flags, cefrCode] of dict.words) {
    if (typeof word !== 'string' || typeof cn !== 'string' || typeof freq !== 'number') {continue}
    const key = word.toLowerCase()
    if (!wordMap.has(key)) {
      wordMap.set(key, {
        word,
        cn,
        freq,
        ...(typeof ipa === 'string' && ipa ? { ipa } : {}),
        ...(typeof flags === 'number'
          ? { isCore: (flags & 1) !== 0, isAcademic: (flags & 4) !== 0 }
          : {}),
        ...(typeof cefrCode === 'number' && CEFR_LABELS[cefrCode]
          ? { cefr: CEFR_LABELS[cefrCode] }
          : {}),
      })
    }
  }
  const relationWordMap = new Map<string, WordInfo>()
  for (const group of dict.simGroups) {
    for (const item of group.g) {
      const key = item.w.toLowerCase()
      if (!wordMap.has(key) && !relationWordMap.has(key)) {
        relationWordMap.set(key, { word: item.w, cn: item.cn, freq: 0, pos: item.pos })
      }
    }
  }
  for (const group of dict.synGroups) {
    for (const item of group.s) {
      const key = item.w.toLowerCase()
      if (!wordMap.has(key) && !relationWordMap.has(key)) {
        relationWordMap.set(key, { word: item.w, cn: item.cn, freq: 0, pos: item.pos })
      }
    }
  }
  const phraseByFirst = new Map<string, PhraseInfo[]>()
  const phraseMap = new Map<string, WordInfo>()
  // 先读 phrases 保留 noun_tail / verb_head 变形能力
  for (const entry of dict.phrases ?? []) {
    if (!Array.isArray(entry) || entry.length < 3) {continue}
    const [phrase, cn, type] = entry
    if (typeof phrase !== 'string' || typeof cn !== 'string') {continue}
    const key = phrase.toLowerCase()
    if (phraseMap.has(key)) {continue}
    phraseMap.set(key, { word: phrase, cn, freq: 0 })
    const parts = key.split(/\s+/)
    const bucket = phraseByFirst.get(parts[0]) ?? []
    bucket.push({ words: parts, type })
    phraseByFirst.set(parts[0], bucket)
  }
  // 再按 fixed 兜底旧版 v1 快照 words 中的多词条目
  for (const [word, cn] of dict.words) {
    if (typeof word !== 'string' || !word.includes(' ') || typeof cn !== 'string') {continue}
    const key = word.toLowerCase()
    if (phraseMap.has(key)) {continue}
    phraseMap.set(key, { word, cn, freq: 0 })
    const parts = key.split(/\s+/)
    const bucket = phraseByFirst.get(parts[0]) ?? []
    bucket.push({ words: parts, type: 'fixed' })
    phraseByFirst.set(parts[0], bucket)
  }
  for (const bucket of phraseByFirst.values()) {
    bucket.sort(
      (a, b) =>
        b.words.length - a.words.length || b.words.join(' ').length - a.words.join(' ').length
    )
  }
  return {
    wordMap,
    relationWordMap,
    phraseMap,
    phraseByFirst,
    inflections: dict.inflections ?? {},
    dualRole: dict.dualRole ?? {},
    variants: dict.variants ?? {},
    derivations: dict.derivations ?? {},
    blocklist: DEFAULT_DERIVATION_BLOCKLIST,
    stopwords: new Set(dict.stopwords.map((word) => word.toLowerCase())),
    simIndex: buildRelationIndex(dict.simGroups.map((group) => ({ words: group.g }))),
    synIndex: buildRelationIndex(dict.synGroups.map((group) => ({ words: group.s }))),
  }
}

async function readJsonFile(path: string): Promise<unknown> {
  const file = await AgentTools.readFile({ path, maxBytes: MAX_SNAPSHOT_BYTES })
  if (file.truncated) {
    throw new Error(`KY 词库数据文件过大：${path}`)
  }
  try {
    return JSON.parse(file.content) as unknown
  } catch {
    throw new Error(`KY 词库 JSON 损坏：${path}，请在 KY 重新同步词库到 VC`)
  }
}

async function loadSnapshot(): Promise<CachedSnapshot | null> {
  let stat: Awaited<ReturnType<typeof AgentTools.stat>>
  try {
    stat = await AgentTools.stat({ path: META_PATH })
  } catch {
    return null
  }
  if (stat.type !== 'file') {return null}
  const signature = `${stat.modifiedAt}:${stat.size}`
  if (cachedSnapshot?.signature === signature) {return cachedSnapshot}
  const meta = parseMeta(await readJsonFile(META_PATH))
  if (cachedDict?.version !== meta.dictVersion) {
    const dict = parseDict(await readJsonFile(DICT_PATH))
    cachedDict = { version: meta.dictVersion, index: buildVocabIndex(dict), dict }
  }
  if (!cachedDict) {throw new Error('KY 词库词典缓存异常，请重新同步词库到 VC')}
  const state = parseState(await readJsonFile(STATE_PATH))
  cachedSnapshot = {
    signature,
    meta,
    index: cachedDict.index,
    dict: cachedDict.dict,
    state,
  }
  return cachedSnapshot
}

function tokenize(text: string): Token[] {
  const tokens: Token[] = []
  let lastEnd = 0
  let sentenceStart = true
  for (const segment of SEGMENTER.segment(text)) {
    if (!segment.isWordLike) {
      if (SENTENCE_END.test(text.slice(lastEnd, segment.index))) {sentenceStart = true}
      lastEnd = segment.index + segment.segment.length
      continue
    }
    const raw = segment.segment
    const gap = text.slice(lastEnd, segment.index)
    if (SENTENCE_END.test(gap)) {sentenceStart = true}
    tokens.push({
      raw,
      lower: raw.toLowerCase(),
      start: segment.index,
      end: segment.index + raw.length,
      isTitleCase: /^[A-Z][a-z]+$/.test(raw),
      isSentenceStart: sentenceStart,
    })
    sentenceStart = false
    lastEnd = segment.index + raw.length
  }
  return tokens
}

function inflectionCandidates(lower: string): string[] {
  const out: string[] = []
  const add = (value: string) => {
    if (value.length >= 3 && value !== lower && !out.includes(value)) {out.push(value)}
  }
  if (lower.endsWith('ies') || lower.endsWith('ied')) {add(`${lower.slice(0, -3)}y`)}
  if (lower.endsWith('es')) {
    add(lower.slice(0, -2))
    add(lower.slice(0, -1))
  } else if (lower.endsWith('s') && !lower.endsWith('ss')) {
    add(lower.slice(0, -1))
  }
  for (const suffix of ['ed', 'ing', 'est']) {
    if (!lower.endsWith(suffix)) {continue}
    const base = lower.slice(0, -suffix.length)
    add(base)
    add(`${base}e`)
    if (base.length >= 3 && base[base.length - 1] === base[base.length - 2]) {add(base.slice(0, -1))}
  }
  return out
}

function stripOneInflection(lower: string): string[] {
  const out: string[] = []
  const add = (v: string) => {
    if (v.length >= 3 && v !== lower && !out.includes(v)) {out.push(v)}
  }
  if (lower.endsWith('ies') || lower.endsWith('ied')) {add(`${lower.slice(0, -3)}y`)}
  if (lower.endsWith('es')) {
    add(lower.slice(0, -2))
    add(lower.slice(0, -1))
  } else if (lower.endsWith('s') && !lower.endsWith('ss')) {
    add(lower.slice(0, -1))
  }
  if (lower.endsWith('ed')) {
    const base = lower.slice(0, -2)
    add(base)
    add(`${base}e`)
    if (base.length >= 3 && base[base.length - 1] === base[base.length - 2]) {add(base.slice(0, -1))}
  } else if (lower.endsWith('ing')) {
    const base = lower.slice(0, -3)
    add(base)
    add(`${base}e`)
    if (base.length >= 3 && base[base.length - 1] === base[base.length - 2]) {add(base.slice(0, -1))}
  }
  return out
}

function variantRuleCandidates(lower: string): string[] {
  const out: string[] = []
  const add = (v: string) => {
    if (v.length >= 3 && v !== lower && !out.includes(v)) {out.push(v)}
  }
  if (lower.endsWith('our') && lower.length >= 5) {add(`${lower.slice(0, -3)}or`)}
  else if (lower.endsWith('or') && lower.length >= 6) {add(`${lower.slice(0, -2)}our`)}
  if (lower.endsWith('ise')) {add(`${lower.slice(0, -3)}ize`)}
  else if (lower.endsWith('ize')) {add(`${lower.slice(0, -3)}ise`)}
  if (lower.endsWith('isation')) {add(`${lower.slice(0, -7)}ization`)}
  else if (lower.endsWith('ization')) {add(`${lower.slice(0, -7)}isation`)}
  if (lower.endsWith('re') && lower.length >= 5) {add(`${lower.slice(0, -2)}er`)}
  if (lower.endsWith('ence') && lower.length >= 6) {add(`${lower.slice(0, -4)}ense`)}
  else if (lower.endsWith('ense') && lower.length >= 6) {add(`${lower.slice(0, -4)}ence`)}
  for (const suf of ['lled', 'lling', 'ller']) {
    if (lower.endsWith(suf)) {add(`${lower.slice(0, -suf.length)}${suf.slice(1)}`)}
  }
  for (const suf of ['led', 'ling', 'ler']) {
    if (lower.endsWith(suf) && lower.length >= 6) {add(`${lower.slice(0, -suf.length)}l${suf}`)}
  }
  return out
}

function safeDerivationCandidates(lower: string, index: VocabIndex): string[] {
  if (index.blocklist.has(lower)) {return []}
  const out: string[] = []
  const add = (v: string) => {
    if (v.length >= 5 && v !== lower && !out.includes(v)) {out.push(v)}
  }
  for (const suf of ['ically', 'ily', 'ly', 'iness', 'ness', 'ful', 'less']) {
    if (!lower.endsWith(suf)) {continue}
    let base = lower.slice(0, -suf.length)
    if (suf === 'ily' || suf === 'iness') {base += 'y'}
    if (base.length >= 4 && !index.blocklist.has(base)) {add(base)}
  }
  return out
}

function disambiguateDualRole(
  lower: string,
  index: VocabIndex,
  state: MatchState | null,
  tokens: Token[] | null = null,
  pos = -1
): { primary: string; alts: string[] } | null {
  const alts = index.dualRole[lower]
  if (!alts) {return null}
  const prev = tokens && pos > 0 ? tokens[pos - 1].lower : ''
  const prev2 = tokens && pos > 1 ? tokens[pos - 2].lower : ''
  const next = tokens && pos >= 0 && pos + 1 < tokens.length ? tokens[pos + 1].lower : ''
  const tracked = (word: string): boolean => {
    if (!state) {return false}
    const key = word.toLowerCase()
    const rec = state.srs.get(key)
    return Boolean(state.fav.has(key) || (rec && (rec.lapses > 0 || rec.due <= state.today)))
  }
  let inflection = ''
  switch (lower) {
    case 'found':
      inflection = AUX_OR_MODAL.has(prev) ? '' : 'find'
      break
    case 'saw':
      inflection = DET_OR_ADJ.has(prev) ? '' : 'see'
      break
    case 'rose':
      inflection = DET_OR_ADJ.has(prev) ? '' : 'rise'
      break
    case 'left': {
      const detLeft = ['the', 'my', 'his', 'her', 'your', 'its', 'to', 'on'].includes(prev)
      const nounFollows = LEFT_NOUN_RIGHT.has(next)
      const onToThe = (prev2 === 'on' || prev2 === 'to') && prev === 'the'
      inflection = detLeft && (onToThe || nounFollows) ? '' : 'leave'
      break
    }
    case 'felt':
      inflection =
        ['a', 'the', 'wool', 'green', 'thick'].includes(prev) && !next.endsWith('ly') ? '' : 'feel'
      break
    case 'fell':
      inflection = AUX_OR_MODAL.has(prev) ? '' : 'fall'
      break
    case 'bore':
      inflection = DET_OR_ADJ.has(prev) || AUX_OR_MODAL.has(prev) ? '' : 'bear'
      break
    case 'ground':
      inflection =
        PERFECT_OR_PASSIVE.has(prev) || ['freshly', 'finely', 'coarsely'].includes(prev)
          ? 'grind'
          : ''
      break
    case 'wound':
      inflection = next === 'up' || ['tightly', 'loosely'].includes(prev) ? 'wind' : ''
      break
    case 'lay':
      inflection = DET_OR_ADJ.has(next) || AUX_OR_MODAL.has(prev) ? '' : 'lie'
      break
    case 'better':
    case 'best':
      inflection = tracked('good') && !tracked(lower) ? 'good' : ''
      break
    case 'worse':
    case 'worst':
      inflection = tracked('bad') && !tracked(lower) ? 'bad' : ''
      break
    case 'being':
      inflection = tracked('be') && !tracked(lower) ? 'be' : ''
      break
    default:
      inflection = ''
  }
  const standalone = index.wordMap.get(lower)
  const flipped = index.wordMap.get(inflection)
  if (inflection && flipped && standalone) {
    return { primary: flipped.word, alts: [standalone.word] }
  }
  if (standalone) {
    const extra: string[] = []
    if ((lower === 'better' || lower === 'best') && index.wordMap.has('good')) {extra.push('good')}
    if ((lower === 'worse' || lower === 'worst') && index.wordMap.has('bad')) {extra.push('bad')}
    return { primary: standalone.word, alts: [...new Set([...alts, ...extra])] }
  }
  return null
}

function resolveSurface(
  index: VocabIndex,
  raw: string,
  allowRules: boolean,
  state: MatchState | null = null,
  tokens: Token[] | null = null,
  pos = -1
): Resolved | null {
  const lower = raw.toLowerCase()
  const titleCase = /^[A-Z][a-z]+$/.test(raw)
  const exact = index.wordMap.get(lower)
  if (exact) {
    if (index.dualRole[lower]) {
      const dis = disambiguateDualRole(lower, index, state, tokens, pos)
      if (dis) {
        const primaryWord = index.wordMap.get(dis.primary.toLowerCase())?.word ?? dis.primary
        return {
          lemma: primaryWord,
          matchKind: primaryWord.toLowerCase() === lower ? 'exact' : 'inflection',
          altLemmas: dis.alts.length ? dis.alts : undefined,
        }
      }
    }
    return { lemma: exact.word, matchKind: 'exact' }
  }
  if (titleCase) {allowRules = false}

  const fromVariant = (word: string): Resolved | null => {
    const hit = index.wordMap.get(word) ?? index.relationWordMap.get(word)
    return hit ? { lemma: hit.word, matchKind: 'variant' } : null
  }
  const fromInflection = (word: string): Resolved | null => {
    const hit = index.wordMap.get(word)
    if (hit) {return { lemma: hit.word, matchKind: 'inflection' }}
    if (index.variants[word] || index.derivations[word]) {return null}
    const rel = index.relationWordMap.get(word)
    return rel ? { lemma: rel.word, matchKind: 'inflection' } : null
  }
  const fromDerived = (word: string): Resolved | null => {
    const hit = index.wordMap.get(word)
    return hit ? { lemma: hit.word, matchKind: 'derived' } : null
  }
  const fromRelation = (word: string): Resolved | null => {
    const hit = index.relationWordMap.get(word)
    return hit ? { lemma: hit.word, matchKind: 'relation' } : null
  }

  const staticVariant = index.variants[lower]
  if (staticVariant) {
    const hit = fromVariant(staticVariant)
    if (hit) {return hit}
  }
  if (allowRules) {
    for (const candidate of variantRuleCandidates(lower)) {
      const hit = fromVariant(candidate)
      if (hit) {return hit}
    }
  }
  const tableLemma = index.inflections[lower]
  if (tableLemma) {
    const hit = fromInflection(tableLemma)
    if (hit) {return hit}
  }
  const relExact = fromRelation(lower)
  if (relExact) {return relExact}
  const derived = index.derivations[lower]
  if (derived) {
    const hit = fromDerived(derived)
    if (hit) {return hit}
  }
  for (const stripped of stripOneInflection(lower)) {
    const v =
      index.variants[stripped] ?? (allowRules ? variantRuleCandidates(stripped)[0] : undefined)
    if (v) {
      const hit = fromVariant(v)
      if (hit) {return hit}
    }
    const inf = index.inflections[stripped]
    if (inf) {
      const hit = fromInflection(inf)
      if (hit) {return hit}
    }
    const rel = fromRelation(stripped)
    if (rel) {return rel}
    const der = index.derivations[stripped]
    if (der) {
      const hit = fromDerived(der)
      if (hit) {return hit}
    }
    const exactStripped = index.wordMap.get(stripped)
    if (exactStripped && stripped !== lower) {
      return { lemma: exactStripped.word, matchKind: 'inflection' }
    }
  }
  if (!allowRules || /^[A-Z]{2,}$/.test(raw)) {return null}
  for (const candidate of inflectionCandidates(lower)) {
    const hit = fromInflection(candidate)
    if (hit) {return hit}
    const rel = fromRelation(candidate)
    if (rel) {return rel}
  }
  for (const candidate of safeDerivationCandidates(lower, index)) {
    const hit = fromDerived(candidate)
    if (hit) {return hit}
  }
  return null
}

function resolveLemma(
  index: VocabIndex,
  raw: string,
  state: MatchState,
  tokens: Token[],
  pos: number
): Resolved | null {
  const direct = resolveSurface(index, raw, true, state, tokens, pos)
  if (direct) {return direct}
  const possessive = POSSESSIVE.exec(raw.toLowerCase())
  if (possessive) {
    return resolveSurface(index, raw.slice(0, -2), true, state, tokens, pos)
  }
  return null
}

function tierOf(
  lemma: string,
  lemmaLower: string,
  state: MatchState
): { tier: VocabTier; rec?: StateRecord } {
  const rec = state.srs.get(lemma) ?? state.srs.get(lemmaLower)
  const fav = state.fav.has(lemma) || state.fav.has(lemmaLower)
  if (rec && rec.lapses > 0) {return { tier: 'wrong', rec }}
  if (fav) {return { tier: 'fav', rec }}
  if (rec && rec.s === 2) {return { tier: 'mastered', rec }}
  if (rec && rec.s === 1) {
    return { tier: rec.due && rec.due <= state.today ? 'due' : 'learning', rec }
  }
  return { tier: 'new', rec }
}

function allowsTier(mode: VocabFilterMode, tier: VocabTier, hasRelated: boolean): boolean {
  if (mode === 'off') {return false}
  if (mode === 'weak') {return tier === 'wrong' || tier === 'fav' || tier === 'due' || hasRelated}
  if (mode === 'all') {return true}
  return tier !== 'mastered'
}

function relatedTrackedOf(
  lemmaLower: string,
  index: VocabIndex,
  dict: DictSnapshot,
  state: MatchState
): RelatedTrackedHint[] | undefined {
  const hits: RelatedTrackedHint[] = []
  const scan = (
    gi: number | undefined,
    group: SimGroup | SynGroup | undefined,
    kind: 'sim' | 'syn'
  ) => {
    if (gi === undefined || !group) {return}
    const words = 'g' in group ? group.g : group.s
    for (const item of words) {
      const key = item.w.toLowerCase()
      if (key === lemmaLower) {continue}
      const { tier } = tierOf(item.w, key, state)
      if (tier === 'wrong' || tier === 'fav' || tier === 'due')
        {hits.push({ lemma: item.w, tier, kind })}
    }
  }
  const sim = index.simIndex.get(lemmaLower)
  scan(sim, dict.simGroups[sim ?? -1], 'sim')
  const syn = index.synIndex.get(lemmaLower)
  scan(syn, dict.synGroups[syn ?? -1], 'syn')
  return hits.length ? hits : undefined
}

function phraseHeadCandidate(
  lower: string,
  index: VocabIndex,
  mode: 'verb' | 'noun'
): string | null {
  const wordInfo = index.wordMap.get(lower)
  if (wordInfo) {return wordInfo.word.toLowerCase()}
  const inf = index.inflections[lower]
  if (inf && index.wordMap.has(inf)) {return inf}
  const variant = index.variants[lower]
  if (variant && index.wordMap.has(variant)) {return variant}
  for (const s of stripOneInflection(lower)) {
    if (index.wordMap.has(s)) {return s}
    if (mode === 'verb') {
      const d = index.derivations[s]
      if (d && index.wordMap.has(d)) {return d}
    }
  }
  return null
}

function matchPhrase(
  text: string,
  tokens: Token[],
  pos: number,
  index: VocabIndex
): { lemma: string; start: number; end: number; next: number } | null {
  const head = phraseHeadCandidate(tokens[pos].lower, index, 'verb')
  const keys = head && head !== tokens[pos].lower ? [tokens[pos].lower, head] : [tokens[pos].lower]
  const candidates = keys.flatMap((key) => index.phraseByFirst.get(key) ?? [])
  for (const phrase of candidates) {
    const words = phrase.words
    if (pos + words.length > tokens.length) {continue}
    if (
      phrase.type === 'verb_head' &&
      phraseHeadCandidate(tokens[pos].lower, index, 'verb') !== words[0]
    ) {
      continue
    }
    if (phrase.type !== 'verb_head' && tokens[pos].lower !== words[0]) {continue}
    let matched = true
    for (let j = 1; j < words.length; j += 1) {
      if (!/^\s+$/.test(text.slice(tokens[pos + j - 1].end, tokens[pos + j].start))) {
        matched = false
        break
      }
      const isLast = j === words.length - 1
      const tokenLower = tokens[pos + j].lower
      if (phrase.type === 'noun_tail' && isLast) {
        if (
          tokenLower !== words[j] &&
          phraseHeadCandidate(tokenLower, index, 'noun') !== words[j]
        ) {
          matched = false
          break
        }
      } else if (tokenLower !== words[j]) {
        matched = false
        break
      }
    }
    if (matched) {
      return {
        lemma: words.join(' '),
        start: tokens[pos].start,
        end: tokens[pos + words.length - 1].end,
        next: pos + words.length,
      }
    }
  }
  return null
}

function matchHyphenated(
  text: string,
  tokens: Token[],
  pos: number,
  index: VocabIndex,
  state: MatchState
): (Resolved & { start: number; end: number; next: number }) | null {
  const parts: Array<{ surface: string; end: number; next: number }> = [
    { surface: tokens[pos].raw, end: tokens[pos].end, next: pos + 1 },
  ]
  let last = pos
  while (last + 1 < tokens.length && parts.length < 4) {
    const gap = text.slice(tokens[last].end, tokens[last + 1].start)
    if (!/^-+$/.test(gap)) {break}
    last += 1
    parts.push({
      surface: `${parts[parts.length - 1].surface}${gap}${tokens[last].raw}`,
      end: tokens[last].end,
      next: last + 1,
    })
  }
  for (let i = parts.length - 1; i >= 1; i -= 1) {
    const part = parts[i]
    const resolved = resolveSurface(index, part.surface, true, state, tokens, pos)
    if (resolved) {
      return { ...resolved, start: tokens[pos].start, end: part.end, next: part.next }
    }
  }
  return null
}

const V1_DICT_WARNING = '当前 VC 本地仍是旧版 v1 词典快照（缺少派生词/英美变体/短语），请在 KY 点击「立即同步词库到 VC」以与 KY 保持完全一致。'

function dictDiagnostics(dict: DictSnapshot, dictVersion: string): {
  dictVersion: string
  isV2Dict: boolean
  warning?: string
} {
  const isV2Dict = Object.keys(dict.variants ?? {}).length > 0 && Object.keys(dict.derivations ?? {}).length > 0
  return { dictVersion, isV2Dict, ...(isV2Dict ? {} : { warning: V1_DICT_WARNING }) }
}

export function matchKyVocabText(
  text: string,
  dict: DictSnapshot,
  state: StateSnapshot,
  options: MatchKyVocabOptions = {}
): {
  stats: KyVocabStats
  matches: KyVocabMatchSummary[]
  dictVersion: string
  isV2Dict: boolean
  truncated: boolean
  warning?: string
} {
  const vocab = buildVocabIndex(dict)
  const result = matchWithIndex(text, vocab, dict, state, options)
  return {
    ...result,
    ...dictDiagnostics(dict, dict.dictVersion ?? 'unknown'),
  }
}

function addSpanMatch(
  text: string,
  tokens: Token[],
  pos: number,
  index: VocabIndex,
  dict: DictSnapshot,
  matchState: MatchState,
  mode: VocabFilterMode,
  includeRelations: boolean,
  stats: KyVocabStats,
  byLemma: Map<string, KyVocabMatchSummary>
): number {
  const phrase = matchPhrase(text, tokens, pos, index)
  const hyphenated = phrase ? null : matchHyphenated(text, tokens, pos, index, matchState)
  const resolved: Resolved | null = phrase
    ? null
    : ((hyphenated as Resolved | null) ??
      resolveLemma(index, tokens[pos].raw, matchState, tokens, pos))
  const start = phrase?.start ?? hyphenated?.start ?? tokens[pos].start
  const end = phrase?.end ?? hyphenated?.end ?? tokens[pos].end
  const next = phrase?.next ?? hyphenated?.next ?? pos + 1
  const lemma = phrase?.lemma ?? resolved?.lemma
  if (!lemma) {return next}
  const lower = lemma.toLowerCase()
  const { tier, rec } = tierOf(lemma, lower, matchState)
  const isExplicit = tier === 'wrong' || tier === 'fav'
  const dualRoleInflection =
    resolved?.matchKind === 'inflection' &&
    Boolean(index.dualRole[tokens[next - 1].lower]) &&
    tokens[next - 1].lower !== lower
  if (index.stopwords.has(lower) && !isExplicit && !dualRoleInflection) {return next}
  const relatedTracked = includeRelations
    ? relatedTrackedOf(lower, index, dict, matchState)
    : undefined
  if (!allowsTier(mode, tier, Boolean(relatedTracked))) {return next}
  const info =
    index.wordMap.get(lower) ?? index.relationWordMap.get(lower) ?? index.phraseMap.get(lower)
  if (!info) {return next}
  const surface = text.slice(start, end)
  const matchKind: MatchKind = phrase ? 'phrase' : (resolved?.matchKind ?? 'exact')
  const altLemmas = resolved?.altLemmas?.length
    ? resolved.altLemmas
    : index.dualRole[lower]
      ? (
          disambiguateDualRole(lower, index, matchState, tokens, next - 1)?.alts ??
          index.dualRole[lower]
        ).filter((item) => index.wordMap.has(item.toLowerCase()))
      : undefined
  const existing = byLemma.get(lower)
  if (existing) {
    existing.count += 1
    if (!existing.surfaces.includes(surface)) {existing.surfaces.push(surface)}
    if (altLemmas?.length && !existing.altLemmas?.length) {existing.altLemmas = altLemmas}
    if (relatedTracked?.length && !existing.relatedTracked?.length)
      {existing.relatedTracked = relatedTracked}
    return next
  }
  stats.total += 1
  stats[tier] += 1
  byLemma.set(lower, {
    lemma: info.word,
    surfaces: [surface],
    cn: info.cn,
    freq: info.freq,
    tier,
    matchKind,
    lapses: rec?.lapses ?? 0,
    fav: matchState.fav.has(info.word) || matchState.fav.has(lower),
    due: rec?.due ?? '',
    count: 1,
    ...(info.ipa ? { ipa: info.ipa } : {}),
    ...(info.isCore !== undefined ? { isCore: info.isCore } : {}),
    ...(info.isAcademic !== undefined ? { isAcademic: info.isAcademic } : {}),
    ...(info.cefr ? { cefr: info.cefr } : {}),
    ...(altLemmas?.length ? { altLemmas } : {}),
    ...(relatedTracked?.length ? { relatedTracked } : {}),
    ...(includeRelations ? relationFor(lower, index, dict) : {}),
  })
  return next
}

function matchWithIndex(
  text: string,
  vocab: VocabIndex,
  dict: DictSnapshot,
  state: StateSnapshot,
  options: MatchKyVocabOptions
): { stats: KyVocabStats; matches: KyVocabMatchSummary[]; truncated: boolean } {
  const mode = options.mode ?? 'smart'
  const requested = options.maxWords ?? 120
  const maxWords = requested <= 0 ? Infinity : Math.min(500, Math.round(requested))
  const includeRelations = options.includeRelations !== false
  const matchState: MatchState = {
    index: vocab,
    srs: new Map(Object.entries(state.srs).map(([key, value]) => [key.toLowerCase(), value])),
    fav: new Set(state.fav.map((word) => word.toLowerCase())),
    today: localToday(),
  }
  const stats: KyVocabStats = {
    total: 0,
    wrong: 0,
    fav: 0,
    due: 0,
    learning: 0,
    new: 0,
    mastered: 0,
    article: 0,
  }
  const byLemma = new Map<string, KyVocabMatchSummary>()
  if (mode !== 'off' && text) {
    const tokens = tokenize(text)
    for (let i = 0; i < tokens.length; ) {
      i = addSpanMatch(
        text,
        tokens,
        i,
        vocab,
        dict,
        matchState,
        mode,
        includeRelations,
        stats,
        byLemma
      )
    }
  }
  const matches = [...byLemma.values()].sort(
    (a, b) =>
      TIER_ORDER[a.tier] - TIER_ORDER[b.tier] ||
      Number(Boolean(b.relatedTracked?.length)) - Number(Boolean(a.relatedTracked?.length)) ||
      Number(b.freq === 0) - Number(a.freq === 0) ||
      (a.tier === 'new' ? a.freq - b.freq : b.freq - a.freq) ||
      a.lemma.localeCompare(b.lemma)
  )
  return {
    stats,
    matches: maxWords === Infinity ? matches : matches.slice(0, maxWords),
    truncated: maxWords !== Infinity && matches.length > maxWords,
  }
}

function relationFor(
  lemmaLower: string,
  vocab: VocabIndex,
  dict: DictSnapshot
): Pick<KyVocabMatchSummary, 'sim' | 'syn'> {
  const result: Pick<KyVocabMatchSummary, 'sim' | 'syn'> = {}
  const simIndex = vocab.simIndex.get(lemmaLower)
  if (simIndex !== undefined) {
    const group = dict.simGroups[simIndex]
    if (group) {result.sim = { words: group.g, tip: group.tip }}
  }
  const synIndex = vocab.synIndex.get(lemmaLower)
  if (synIndex !== undefined) {
    const group = dict.synGroups[synIndex]
    if (group) {
      result.syn = { words: group.s, diff: group.diff, ...(group.ex ? { ex: group.ex } : {}) }
    }
  }
  return result
}

function localToday(): string {
  const now = new Date()
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

export async function matchKyVocabInWorkspace(
  text: string,
  options: MatchKyVocabOptions = {}
): Promise<KyVocabMatchResult> {
  const snapshot = await loadSnapshot()
  if (!snapshot) {
    return { available: false, reason: KY_VOCAB_NOT_SYNCED_REASON }
  }
  const { stats, matches, truncated } = matchWithIndex(
    text,
    snapshot.index,
    snapshot.dict,
    snapshot.state,
    options
  )
  return {
    available: true,
    stats,
    matches,
    dictSyncedAt: snapshot.state.syncedAt || snapshot.meta.stateSyncedAt || '',
    ...dictDiagnostics(snapshot.dict, snapshot.meta.dictVersion),
    truncated,
  }
}
