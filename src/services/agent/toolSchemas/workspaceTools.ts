import { defineTool, type AgentToolDefinition } from '../toolDefinitions.js'

export const workspaceTools: AgentToolDefinition[] = [
  defineTool(
    'list_files',
    "List files and directories inside the app-private agent workspace, plus read-only phone folders mounted by the current session's project at phone-folders/<id>. Use an empty path for the workspace root. The private system-files/ and phone-files/ directories are never returned.",
    {
      path: {
        type: 'string',
        description: 'Relative directory path, or empty for root',
      },
    },
    []
  ),
  defineTool(
    'update_todo',
    'Create or update the task todo list for multi-step work. Call it once at the start with the full plan, then after each completed step. Always pass the complete list, not a diff. Keep 3-8 concise items. Mark items done instead of deleting them.',
    {
      todos: {
        type: 'array',
        description: 'Full ordered todo list',
        items: {
          type: 'object',
          properties: {
            text: { type: 'string', description: 'One concrete step' },
            done: { type: 'boolean', description: 'Whether this step is complete' },
          },
          required: ['text', 'done'],
        },
      },
    },
    ['todos']
  ),
  defineTool(
    'read_file',
    "Read a UTF-8/GB18030/UTF-16 text file from the agent workspace or a read-only phone folder mounted by the current session's project (path phone-folders/<id>/...). Each call returns at most 20,000 bytes. If hasMore is true, call again with offset=nextOffset to continue. The private system-files/ and phone-files/ directories are permanently blocked; use their dedicated authorized tools instead.",
    {
      path: {
        type: 'string',
        description: 'Relative file path inside the agent workspace or a bound phone folder',
      },
      offset: {
        type: 'integer',
        description: 'Byte offset for the next chunk; use nextOffset from the previous result',
        minimum: 0,
      },
    },
    ['path']
  ),
  defineTool(
    'write_file',
    'Create or overwrite a UTF-8 text file inside the agent workspace. Parent directories are created automatically. The private system-files/ and phone-files/ directories and read-only phone-folders/ mounts cannot be written.',
    {
      path: { type: 'string', description: 'Relative file path inside the agent workspace' },
      content: { type: 'string', description: 'Full text content to write' },
    },
    ['path', 'content']
  ),
  defineTool(
    'delete_file',
    'Delete one file or directory inside the agent workspace only when the user explicitly asks. The workspace root and private system-files/ and phone-files/ directories cannot be deleted.',
    {
      path: { type: 'string', description: 'Workspace-relative path to delete' },
    },
    ['path']
  ),
  defineTool(
    'stat_file',
    'Check whether a file or directory exists in the agent workspace and return its type, size and modification time. Use this before reading a large file or when list_files output is too long.',
    {
      path: { type: 'string', description: 'Workspace-relative path, empty string for root' },
    },
    ['path']
  ),
  defineTool(
    'append_to_file',
    'Append UTF-8 text to an existing workspace file (or create it if missing). Use this instead of rewriting a whole file when adding a section. The content limit is 1 MB per call. Private system-files/ and phone-files/ directories are blocked.',
    {
      path: { type: 'string', description: 'Workspace-relative file path' },
      content: { type: 'string', description: 'Text to append' },
    },
    ['path', 'content']
  ),
  defineTool(
    'copy_file',
    'Copy a file inside the agent workspace to a new path. Binary-safe. Never overwrites an existing file. Private system-files/ and phone-files/ directories are blocked.',
    {
      from: { type: 'string', description: 'Existing workspace-relative file path' },
      to: { type: 'string', description: 'New workspace-relative path' },
    },
    ['from', 'to']
  ),
  defineTool(
    'generate_pdf',
    'Generate a real PDF inside the app-private workspace when the user explicitly asks for a PDF. Supports Chinese, automatic line wrapping and pagination. Never overwrites an existing file. Maximum content 1 MB and 100 pages.',
    {
      path: {
        type: 'string',
        description: 'New workspace-relative .pdf path, for example reports/trip.pdf',
      },
      title: { type: 'string', description: 'Document title, at most 200 characters' },
      content: { type: 'string', description: 'Plain text body; newlines create paragraphs' },
    },
    ['path', 'title', 'content']
  ),
  defineTool(
    'generate_document',
    'Generate a real office, ebook or LaTeX file inside the app-private workspace when the user asks for a document file. Supports DOCX, XLSX, PPTX, EPUB, PDF, CSV, TXT, Markdown, HTML, JSON and TEX. Chinese text is supported. Never overwrites an existing file. Use slides for presentations and sheets for spreadsheets when structure is known. For papers, set style="academic" for DOCX (A4, 1.5 line spacing, SimHei headings, SimSun body, three-line tables) or use format="tex" for a clean LaTeX article template. Workspace documents can then be delivered to KY (send_file_to_ky).',
    {
      format: {
        type: 'string',
        enum: ['docx', 'xlsx', 'pptx', 'epub', 'pdf', 'csv', 'txt', 'md', 'html', 'json', 'tex'],
        description: 'Output file format',
      },
      path: {
        type: 'string',
        description: 'New workspace-relative path with the matching extension',
      },
      title: { type: 'string', description: 'Document title, at most 200 characters' },
      content: {
        type: 'string',
        description:
          'Body as Markdown/plain text. For XLSX, a Markdown table becomes a worksheet. For PPTX, use --- or # headings to split slides.',
      },
      author: { type: 'string', description: 'Optional author for DOCX/PPTX/EPUB metadata' },
      style: {
        type: 'string',
        enum: ['default', 'academic'],
        description:
          'Optional layout for DOCX: academic = A4, 1.5 line spacing, SimHei headings, SimSun body and three-line tables. TEX always uses the academic LaTeX template.',
      },
      slides: {
        type: 'array',
        description: 'Optional structured presentation slides',
        items: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            bullets: { type: 'array', items: { type: 'string' } },
          },
          required: ['title', 'bullets'],
        },
      },
      sheets: {
        type: 'array',
        description: 'Optional structured spreadsheet worksheets',
        items: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            rows: {
              type: 'array',
              items: { type: 'array', items: { type: 'string' } },
            },
          },
          required: ['name', 'rows'],
        },
      },
    },
    ['format', 'path', 'title']
  ),
]
