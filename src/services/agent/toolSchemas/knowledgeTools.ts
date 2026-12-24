import { defineTool, type AgentToolDefinition } from '../toolDefinitions.js'

export const knowledgeTools: AgentToolDefinition[] = [
  defineTool(
    'import_ky_bundle',
    'Import data exported by the KY learning app. Accepts either the full bundle from "导出给 VC" (all 6 specs + data) or a single module JSON exported by reader/wrongbook/math/essay/schedule/vocab. Provide a workspace path or raw JSON. With dryRun=true it only reports counts. Writes study notes into the workspace and flashcards into the local deck; duplicate fronts are skipped.',
    {
      path: { type: 'string', description: 'Workspace path of the exported KY connector JSON' },
      json: { type: 'string', description: 'Raw JSON text, alternative to path' },
      dryRun: {
        type: 'boolean',
        description: 'Only report counts and targets without writing anything',
      },
      targets: {
        type: 'string',
        description: 'Comma-separated: flashcards,notes. Default is both.',
      },
    }
  ),
  defineTool(
    'send_file_to_ky',
    'Deliver a workspace document to the KY learning app inbox. Markdown/text files are pushed as text (KY imports them as study notes); PDF/EPUB/HTML files are pushed as a download link item (KY pulls the file via the loopback link and opens it in its reader). Use when the user wants an AI-generated document in KY. Provide the workspace-relative path created by generate_document, generate_pdf or write_file.',
    {
      path: {
        type: 'string',
        description: 'Workspace-relative .md/.markdown/.txt/.pdf/.epub/.html/.htm path',
      },
    },
    ['path']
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
