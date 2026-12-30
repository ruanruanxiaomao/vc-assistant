import { defineTool, type AgentToolDefinition } from '../toolDefinitions.js'

export const knowledgeTools: AgentToolDefinition[] = [
  defineTool(
    'import_ky_bundle',
    'Import study notes exported by the KY learning app. Accepts either the full bundle from "导出给 VC" (all 6 specs + data) or a single module JSON exported by reader/wrongbook/math/essay/schedule/vocab. Provide a workspace path or raw JSON. With dryRun=true it only reports counts. Writes Markdown notes into workspace/imports/ky-next/ for search_study_notes; duplicates are skipped in place. SRS review stays in KY.',
    {
      path: { type: 'string', description: 'Workspace path of the exported KY connector JSON' },
      json: { type: 'string', description: 'Raw JSON text, alternative to path' },
      dryRun: {
        type: 'boolean',
        description: 'Only report counts and targets without writing anything',
      },
      targets: {
        type: 'string',
        description: 'Optional legacy parameter; only notes are imported (default: notes).',
      },
    }
  ),
  defineTool(
    'send_file_to_ky',
    'Deliver a workspace file to the KY learning app over MCP with real-time push and import receipts. .json files are pre-checked and routed to the matching KY module (reader/math/wrongbook/essay/vocab/schedule, or the Markdown viewer for generic JSON); Markdown/text go to the KY viewer; PDF/EPUB/HTML go as a download link. Use when the user wants an AI-generated file opened in KY. Provide the workspace-relative path.',
    {
      path: {
        type: 'string',
        description: 'Workspace-relative .json/.md/.markdown/.txt/.pdf/.epub/.html/.htm path',
      },
    },
    ['path']
  ),
  defineTool(
    'publish_ky_reader',
    'Build a validated bilingual intensive-reading article for KY reader, archive it as JSON under ky-exports/reader/, and push it directly into KY via MCP (KY opens the new article immediately). Each paragraph is an array of sentences with non-empty en and optional cn/vocab/syntax.',
    {
      headline: { type: 'string', description: 'Article headline / title' },
      deck: { type: 'string', description: 'Optional subtitle or abstract' },
      category: { type: 'string', description: 'exam | intensive | extensive (default intensive)' },
      source: { type: 'string', description: 'Optional source credit, e.g. The Economist' },
      paragraphs: {
        type: 'array',
        description: 'Paragraphs; each paragraph is a non-empty array of sentences',
        items: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              en: { type: 'string', description: 'English sentence (required, non-empty)' },
              cn: { type: 'string', description: 'Chinese translation' },
              vocab: { type: 'array', items: { type: 'object' }, description: 'Optional vocab items {w, cn, pos, ipa, gk}' },
              syntax: { type: 'array', items: { type: 'string' }, description: 'Optional syntax notes' },
            },
            required: ['en'],
          },
        },
      },
      vocabMode: {
        type: 'string',
        description:
          'Optional default vocabulary highlight mode when KY opens this article: "article" (show ONLY VC-annotated difficult/key words in sent.vocab and hide KY builtin dict) | "smart" (unmastered builtin + article) | "weak" (wrong/fav/due only) | "all" | "off". Set to "article" when the user asks to only annotate/show difficult or key words.',
      },
      autoPush: { type: 'boolean', description: 'Push to KY immediately after saving (default true)' },
    },
    ['headline', 'paragraphs']
  ),
  defineTool(
    'match_ky_vocab',
    'Deterministically match a pasted English article against the KY vocabulary snapshot synced by the KY learning app. Returns only the matched KY words/phrases with SRS tiers (wrong/fav/due/learning/new/mastered), Chinese meanings, exam frequency, and optional similar-word/ synonym relations. Use before generating an annotated intensive-reading HTML or vocabulary report; never guess KY matches by yourself. If no snapshot is available the result explains how to sync from KY.',
    {
      text: { type: 'string', description: 'Raw English article text to scan' },
      mode: {
        type: 'string',
        description: 'smart | weak | unmastered | all (default smart)',
      },
      maxWords: {
        type: 'number',
        description: 'Max matched vocabulary lemmas to return, 0-500 (0 means unlimited), default 120',
      },
      includeRelations: {
        type: 'boolean',
        description: 'Attach KY similar-word and synonym relation groups (default true)',
      },
    },
    ['text']
  ),
  defineTool(
    'publish_ky_json',
    'Validate a structured JSON payload for KY (or generic JSON for the KY Markdown viewer), archive it under ky-exports/, and push it to KY via MCP with targetModule routing. Use targetModule=auto to auto-detect from JSON shape.',
    {
      title: { type: 'string', description: 'Display title or file name (without path)' },
      json: { type: 'object', description: 'JSON object payload to publish (arrays are also accepted)' },
      targetModule: {
        type: 'string',
        description: 'auto | reader | math | wrongbook | essay | vocab | schedule | md',
      },
      autoPush: { type: 'boolean', description: 'Push to KY immediately after saving (default true)' },
    },
    ['title', 'json']
  ),
  defineTool(
    'save_reading',
    'Save an article or document the user wants to read later as a Markdown note in the workspace (reading/ folder) and deliver it to the KY app inbox so the user can read it there. Use after read_url or a search/reading MCP tool returns an article, when the user says "存下来/稍后读/收藏/发到 KY 看". Provide a clean Markdown body (not raw HTML), a title, optional sourceUrl and a one-or-two sentence summary. Reading it again later: list_files("reading") + read_file, or resend with send_file_to_ky.',
    {
      title: { type: 'string', description: 'Article title' },
      content: {
        type: 'string',
        description: 'Cleaned article body in Markdown (plain text, no HTML tags)',
      },
      sourceUrl: { type: 'string', description: 'Original article URL, if known' },
      summary: {
        type: 'string',
        description: 'Optional 1-2 sentence summary shown at the top of the note',
      },
    },
    ['title', 'content']
  ),
  defineTool(
    'read_url',
    'Fetch a public HTTP or HTTPS page and return its readable text content.',
    {
      url: { type: 'string', description: 'Full http:// or https:// URL' },
    },
    ['url']
  ),
  defineTool(
    'academic_search',
    'Search academic papers across OpenAlex, Crossref, arXiv and Semantic Scholar (no API key required), deduplicated by DOI / arXiv ID / title. Returns real titles, authors, year, venue, DOI, abstract, open-access PDF link and citation count. Use for literature review, citations, references and paper verification; never invent references that are not in the results.',
    {
      query: { type: 'string', description: 'Paper topic or keywords (English or Chinese)' },
      limit: { type: 'number', description: 'Max papers to return, 1-20, default 10' },
      year: { type: 'string', description: 'Optional year or range such as "2024" or "2022-2026"' },
      openAccessOnly: {
        type: 'boolean',
        description: 'Only return papers with open-access full text',
      },
    },
    ['query']
  ),
]
