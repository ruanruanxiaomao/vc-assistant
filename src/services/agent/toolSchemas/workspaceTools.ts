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
      path: {
        type: 'string',
        description: 'Optional workspace-relative path; omit or empty string for root',
      },
    },
    []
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
    'move_file',
    'Move or rename a file or directory inside the agent workspace. Never overwrites an existing target. Private system-files/, phone-files/ and read-only phone-folders/ are blocked.',
    {
      from: { type: 'string', description: 'Existing workspace-relative file or directory path' },
      to: { type: 'string', description: 'New workspace-relative path (rename or move into another folder)' },
    },
    ['from', 'to']
  ),
  defineTool(
    'mkdir',
    'Create a directory (including parent directories) inside the agent workspace. Private system-files/, phone-files/ and read-only phone-folders/ are blocked.',
    {
      path: { type: 'string', description: 'Workspace-relative directory path to create' },
    },
    ['path']
  ),
  defineTool(
    'list_archive',
    'Preview the contents of a ZIP, 7z, TAR, TAR.GZ/TGZ, TAR.XZ or GZ archive in the agent workspace before extracting it. Returns each entry path, uncompressed/compressed size, directory flag and encryption flag without writing any files. Supports auto/UTF-8/GB18030 filename decoding (ZIP) and password metadata.',
    {
      path: { type: 'string', description: 'Workspace-relative archive path (.zip, .7z, .tar, .tar.gz, .tgz, .tar.xz, .gz)' },
      password: { type: 'string', description: 'Optional password if needed to read protected headers' },
      charset: {
        type: 'string',
        enum: ['auto', 'utf-8', 'gb18030'],
        description: 'Filename charset: auto detects UTF-8 flag then strict UTF-8 then GB18030',
      },
      maxEntries: {
        type: 'integer',
        minimum: 1,
        maximum: 20000,
        description: 'Maximum entries to return (default 2000); truncated is true if more exist',
      },
    },
    ['path']
  ),
  defineTool(
    'zip_files',
    'Pack multiple files and/or directories inside the agent workspace into a new ZIP archive, optionally protected with AES-256. Never overwrites an existing file.',
    {
      sources: {
        type: 'array',
        items: { type: 'string' },
        description: 'Workspace-relative file or directory paths to include',
      },
      destZip: {
        type: 'string',
        description: 'New workspace-relative .zip path to create',
      },
      password: {
        type: 'string',
        description: 'Optional password to encrypt all files with AES-256',
      },
      level: {
        type: 'integer',
        minimum: 0,
        maximum: 9,
        description: 'Compression level 0 (store) to 9 (maximum), default 6',
      },
    },
    ['sources', 'destZip']
  ),
  defineTool(
    'unzip_file',
    'Extract a ZIP, 7z, TAR, TAR.GZ/TGZ, TAR.XZ or GZ archive in the agent workspace, either whole archive or only specified entries (atomic staging prevents partial output on failure). smartFolder (default true) avoids double-nested folders for full extraction. Returns structured NEED_PASSWORD or WRONG_PASSWORD JSON when a password is needed or wrong. Private system-files/, phone-files/ and read-only phone-folders/ are blocked.',
    {
      srcArchive: { type: 'string', description: 'Workspace-relative path of the source archive (.zip/.7z/.tar.gz/.tgz/.tar.xz/.tar/.gz)' },
      destDir: {
        type: 'string',
        description:
          'Workspace-relative target directory. Defaults to a sibling folder named after the archive; must be empty or not exist',
      },
      entries: {
        type: 'array',
        items: { type: 'string' },
        description: 'Optional exact entry paths (from list_archive) to extract selectively',
      },
      password: { type: 'string', description: 'Password for AES-256 or ZipCrypto archives' },
      charset: {
        type: 'string',
        enum: ['auto', 'utf-8', 'gb18030'],
        description: 'Entry filename charset override; default auto',
      },
      smartFolder: {
        type: 'boolean',
        description:
          'For full extraction: unwrap single top-level folder or wrap loose top-level files into one folder (default true)',
      },
    },
    ['srcArchive']
  ),
  defineTool(
    'transfer_file',
    'Copy or move a file/directory between the agent workspace (workspace) and shared phone storage (phone, requires all-files access). Streams natively without base64 limits and never overwrites an existing target. Useful to import a downloaded archive from Download into the workspace or export a built ZIP back to Download.',
    {
      fromScope: { type: 'string', enum: ['workspace', 'phone'], description: 'Source scope' },
      fromPath: { type: 'string', description: 'Workspace-relative path or phone storage path (relative to storage root or /storage/emulated/0/...)' },
      toScope: { type: 'string', enum: ['workspace', 'phone'], description: 'Destination scope' },
      toPath: { type: 'string', description: 'New destination path; must not already exist' },
      mode: { type: 'string', enum: ['copy', 'move'], description: 'copy keeps the source, move deletes the source after successful transfer' },
    },
    ['fromScope', 'fromPath', 'toScope', 'toPath', 'mode']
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
