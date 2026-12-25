import { defineTool, type AgentToolDefinition } from '../toolDefinitions.js'

export const phoneTools: AgentToolDefinition[] = [
  defineTool(
    'read_phone_document',
    'Read the locally extracted text of a document the user explicitly imported from their selected phone folder, using a path returned by phone_import_file. Supports HTML/HTM (tags stripped, readable text only), TXT, Markdown, CSV/TSV, JSON, XML, PDF, DOCX, XLSX/XLS, PPTX and EPUB. Use offset with nextOffset to read long HTML or documents in chunks. Never reads arbitrary phone paths.',
    {
      path: {
        type: 'string',
        description: 'Workspace path under phone-files/ returned by phone_import_file',
      },
      maxChars: {
        type: 'integer',
        description: 'Maximum extracted characters to return, 1000-20000',
        minimum: 1000,
        maximum: 20000,
      },
      offset: {
        type: 'integer',
        description: 'Character offset for the next chunk; use nextOffset from the previous result',
        minimum: 0,
      },
    },
    ['path']
  ),
  defineTool(
    'phone_list_dir',
    'List one directory directly inside shared storage (only works after the user granted all-files access). Path may be absolute (/storage/emulated/0/Download) or relative to the storage root (Download). Returns metadata only, never file contents.',
    {
      path: {
        type: 'string',
        description: 'Directory path; empty means the storage root',
      },
    },
    []
  ),
  defineTool(
    'phone_read_file',
    'Read a text file directly from shared storage in chunks (UTF-8/GB18030/UTF-16 auto-detected, reported as encoding; requires all-files access). Use offset with nextOffset for long files. Binary files are rejected; use phone_import_file + read_phone_document for phone documents.',
    {
      path: {
        type: 'string',
        description: 'File path, absolute or relative to the storage root',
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
    'phone_search',
    'Search inside shared storage by filename (case-insensitive substring) and optionally by text content (content=true, files up to 512KB). Read-only; use this to locate files instead of listing directories level by level.',
    {
      path: {
        type: 'string',
        description: 'Directory to search from; omit for the storage root',
      },
      query: {
        type: 'string',
        description: 'Filename or content text to search for',
      },
      content: {
        type: 'boolean',
        description: 'Also search inside text file contents (default false)',
      },
    },
    ['query']
  ),
  defineTool(
    'phone_import_file',
    'Copy a file from shared storage (PDF, Word, Excel, PowerPoint, EPUB, or text) into the workspace so read_phone_document can extract its text. Use when the user asks to read a document you found with phone_list_dir or phone_search. The user confirms before the copy.',
    {
      path: {
        type: 'string',
        description: 'File path, absolute or relative to the storage root',
      },
    },
    ['path']
  ),
  defineTool(
    'phone_write_file',
    'Write a UTF-8 text file directly into shared storage (requires all-files access). The user confirms before any write. Set overwrite=true only when the user explicitly wants to replace an existing file.',
    {
      path: {
        type: 'string',
        description: 'Target file path, absolute or relative to the storage root',
      },
      content: {
        type: 'string',
        description: 'Complete file content to write',
      },
      overwrite: {
        type: 'boolean',
        description: 'Allow replacing an existing file (default false)',
      },
    },
    ['path', 'content']
  ),
  defineTool(
    'phone_move_path',
    'Move or rename a file or directory inside shared storage (requires all-files access). The user confirms before execution; the target must not already exist.',
    {
      from: {
        type: 'string',
        description: 'Existing source path',
      },
      to: {
        type: 'string',
        description: 'New target path',
      },
    },
    ['from', 'to']
  ),
  defineTool(
    'phone_copy_path',
    'Copy a file or directory inside shared storage (requires all-files access). The user confirms before execution; the target must not already exist, and a directory cannot be copied into itself. The source is left unchanged.',
    {
      from: {
        type: 'string',
        description: 'Existing source path',
      },
      to: {
        type: 'string',
        description: 'New target path',
      },
    },
    ['from', 'to']
  ),
  defineTool(
    'phone_zip_path',
    'Zip one or more files/directories (from or sources[]) into a new ZIP archive inside shared storage (requires all-files access). Supports optional AES-256 password and UTF-8 names. The user confirms before execution; the archive must not already exist.',
    {
      from: {
        type: 'string',
        description: 'Existing source file or directory to compress (alternative to sources)',
      },
      sources: {
        type: 'array',
        items: { type: 'string' },
        description: 'Multiple source files/directories to pack together (alternative to from)',
      },
      to: {
        type: 'string',
        description: 'New archive path (usually ending in .zip)',
      },
      password: {
        type: 'string',
        description: 'Optional password to encrypt all entries with AES-256',
      },
      level: {
        type: 'integer',
        minimum: 0,
        maximum: 9,
        description: 'Compression level 0 to 9 (default 6)',
      },
    },
    ['to']
  ),
  defineTool(
    'phone_unzip_path',
    'Extract a ZIP archive (including AES-256 or ZipCrypto password-protected archives) into a new directory inside shared storage (requires all-files access). Supports selective entries and charset override. Entries escaping the target directory are rejected. The user confirms before execution.',
    {
      from: {
        type: 'string',
        description: 'Existing zip archive path',
      },
      to: {
        type: 'string',
        description: 'New directory to extract into',
      },
      password: {
        type: 'string',
        description: 'Password for encrypted ZIP archives',
      },
      charset: {
        type: 'string',
        enum: ['auto', 'utf-8', 'gb18030'],
        description: 'Entry filename charset override (default auto)',
      },
      entries: {
        type: 'array',
        items: { type: 'string' },
        description: 'Optional exact entry names to extract selectively',
      },
      smartFolder: {
        type: 'boolean',
        description:
          'Unwrap single top-level folder or wrap loose files (default false for explicit target dir)',
      },
    },
    ['from', 'to']
  ),
  defineTool(
    'phone_list_archive',
    'Preview entries of a ZIP, 7z, TAR, TAR.GZ, TAR.XZ or GZ archive in shared storage before extracting (requires all-files access). Read-only: returns entry paths, sizes, directory and encryption flags without extracting.',
    {
      path: {
        type: 'string',
        description: 'Existing archive path (.zip/.7z/.tar.gz/.tgz/.tar.xz/.tar/.gz)',
      },
      password: {
        type: 'string',
        description: 'Optional password if encrypted headers need a password to list',
      },
      charset: {
        type: 'string',
        enum: ['auto', 'utf-8', 'gb18030'],
        description: 'Entry filename charset override (default auto)',
      },
      maxEntries: {
        type: 'integer',
        minimum: 1,
        maximum: 20000,
        description: 'Maximum entries to return (default 2000)',
      },
    },
    ['path']
  ),
  defineTool(
    'run_shell_command',
    'Run one allowlisted system command on the device through Shizuku (requires the user to have enabled system commands and granted Shizuku). Simple space-separated command only: no quotes, pipes, redirects, wildcards or chaining. The user confirms every command before it runs, and every execution is written to a local audit log. Allowed binaries: am (start only), pm (safe query subcommands only; no install/grant/revoke/uninstall/clear), dumpsys, appops (get/query-op only), settings (get/list always; put/delete only harmless system display keys such as screen_brightness), getprop, ps, input (text/tap/swipe/keyevent/scroll), screencap, uiautomator (dump only), logcat (read only, no -c). Multiplexer commands cmd/service/wm are not allowed. sh/su/rm/cp/mv/dd and anything else is rejected — use the phone file tools for file operations.',
    {
      command: {
        type: 'string',
        description:
          'Single simple command, space-separated, e.g. pm list packages -3 or dumpsys battery. Commands must be a bare binary or an absolute path under /system/bin/.',
      },
      timeoutMs: {
        type: 'integer',
        description: 'Timeout in milliseconds (default 15000, max 60000)',
        minimum: 1000,
      },
    },
    ['command']
  ),
  defineTool(
    'get_screen_snapshot',
    'Read the current screen through the accessibility service: foreground package plus a flat list of visible nodes (index, text/description, class, bounds, clickable/editable/scrollable flags). Read-only. If sensitiveScreen is true the screen involves money or credentials: do not continue with automatic taps or input, tell the user and hand the operation over to them, then re-snapshot after they finish.',
    {},
    []
  ),
  defineTool(
    'tap_ui_node',
    'Tap a UI node by the index from get_screen_snapshot. Runs under the automation opt-in: no per-tap chat confirmation; the floating overlay shows the step and offers a stop button. The tap is refused if the node no longer matches the expected label. Taps are blocked only when the target itself is a payment action or the foreground app is a bank/payment app; then hand over to the user instead of retrying.',
    {
      index: {
        type: 'integer',
        description: 'Node index from the latest snapshot',
        minimum: 0,
      },
      label: {
        type: 'string',
        description:
          'Expected visible label of that node (shown in the confirmation and used to verify the node has not changed)',
      },
    },
    ['index']
  ),
  defineTool(
    'tap_ui_text',
    'Tap the first visible element whose text or description contains the given text. Runs under the automation opt-in with a floating stop button. Blocked only for payment-action targets or inside bank/payment apps: hand over to the user instead of retrying.',
    {
      text: {
        type: 'string',
        description: 'Visible text to find and tap, e.g. 设置 or 下一步',
      },
    },
    ['text']
  ),
  defineTool(
    'input_ui_text',
    'Set text on an editable node by snapshot index. The node is focused first (tap the input box once so the keyboard opens; after the keyboard opens indices shift, and this tool re-finds the focused editable node automatically). Runs under the automation opt-in with a floating stop button. Never use this for passwords, payment PINs, verification codes or card numbers: those screens are blocked and must be handled by the user personally.',
    {
      index: {
        type: 'integer',
        description: 'Editable node index from the latest snapshot',
        minimum: 0,
      },
      text: {
        type: 'string',
        description: 'Text to set into the field',
      },
      label: {
        type: 'string',
        description:
          'Expected label of the node (shown in the confirmation and used to verify it has not changed)',
      },
    },
    ['index', 'text']
  ),
  defineTool(
    'scroll_ui_node',
    'Scroll a scrollable node forward or backward by snapshot index. Scrolling away from a screen is always allowed.',
    {
      index: {
        type: 'integer',
        description: 'Scrollable node index from the latest snapshot',
        minimum: 0,
      },
      forward: {
        type: 'boolean',
        description: 'true to scroll forward (down), false to scroll back',
      },
      label: {
        type: 'string',
        description: 'Expected label of the node, used to verify it has not changed',
      },
    },
    ['index']
  ),
  defineTool(
    'tap_screen',
    'Tap at normalized screen coordinates (x, y each 0..1000) read from the labeled grid on the latest see_screen screenshot. This is the fallback channel for screens with few or no accessibility nodes (e.g. WeChat, which exposes an empty node tree); prefer node taps (tap_ui_node/tap_ui_text) whenever nodes exist. Coordinates go stale immediately: re-screenshot before every coordinate tap, never reuse coordinates from an older screenshot, and verify the result with a fresh snapshot or screenshot. Runs under the automation opt-in with a floating stop button. Stricter gates than node taps: blocked inside bank/payment apps and whenever the current screen shows money/credential signals; never use coordinate taps for payment actions, passwords or verification codes: hand those screens to the user personally.',
    {
      x: {
        type: 'integer',
        description:
          'Horizontal normalized coordinate 0..1000 from the screenshot grid labels (0=left edge)',
        minimum: 0,
        maximum: 1000,
      },
      y: {
        type: 'integer',
        description:
          'Vertical normalized coordinate 0..1000 from the screenshot grid labels (0=top edge)',
        minimum: 0,
        maximum: 1000,
      },
      label: {
        type: 'string',
        description:
          'What element at those coordinates you intend to tap, for the overlay and audit log',
      },
    },
    ['x', 'y']
  ),
  defineTool(
    'swipe_screen',
    'Swipe from (x1, y1) to (x2, y2) in normalized 0..1000 coordinates read from the latest see_screen grid screenshot. Fallback scrolling for screens without usable nodes. Prefer scroll_ui_node when nodes exist. Runs under the automation opt-in with a floating stop button.',
    {
      x1: {
        type: 'integer',
        description: 'Start horizontal coordinate 0..1000',
        minimum: 0,
        maximum: 1000,
      },
      y1: {
        type: 'integer',
        description: 'Start vertical coordinate 0..1000',
        minimum: 0,
        maximum: 1000,
      },
      x2: {
        type: 'integer',
        description: 'End horizontal coordinate 0..1000',
        minimum: 0,
        maximum: 1000,
      },
      y2: {
        type: 'integer',
        description: 'End vertical coordinate 0..1000',
        minimum: 0,
        maximum: 1000,
      },
    },
    ['x1', 'y1', 'x2', 'y2']
  ),
  defineTool(
    'type_text',
    "Type text into the currently focused input box (tap the input box first so it gains focus and the keyboard opens; node-less screens: tap it via tap_screen). Sets text on the focused editable node; when no node is reachable (e.g. WeChat's empty accessibility tree) it falls back to putting the text on the clipboard and pressing the paste key (KEYCODE_PASTE via Shizuku), then to Shizuku input text for ASCII. Runs under the automation opt-in with a floating stop button. Never use this for passwords, payment PINs, verification codes or card numbers: those screens are blocked and must be handled by the user personally. Typing never presses send: stop after typing and let the user or a later explicit instruction send. After typing, verify with see_screen/get_screen_snapshot before claiming success.",
    {
      text: {
        type: 'string',
        description: 'Text to type into the focused input box',
      },
    },
    ['text']
  ),
  defineTool(
    'press_key',
    'Press a system key: back, home, recents or notifications. Leaving a screen with back/home is always allowed, even on sensitive screens.',
    {
      key: {
        type: 'string',
        description: 'One of: back, home, recents, notifications',
      },
    },
    ['key']
  ),
  defineTool(
    'launch_app',
    'Open an app by package name. Opening a bank/payment app is allowed to bring the user to the screen, but the result then carries a sensitiveTarget warning: stop there, tell the user to operate personally, and never tap or type on their behalf.',
    {
      packageName: {
        type: 'string',
        description: 'Android package name, e.g. com.android.settings',
      },
    },
    ['packageName']
  ),
  defineTool(
    'see_screen',
    'Look at the current screen: captures a screenshot (with a labeled 0..1000 coordinate grid drawn on it) and returns it as an image (when the main model can see images) together with metadata; otherwise sends it to the configured vision model and returns a text description including normalized center coordinates of key tappable elements. Read-only. Use this whenever the node tree is sparse or empty (image-heavy pages, WebViews, apps like WeChat that expose no accessibility nodes), then act via tap_screen/swipe_screen coordinates or type_text. If the result has visionUnavailable=true, stop and tell the user to enable vision recognition and pick a vision-capable model profile in Settings; never guess coordinates without a screenshot and never fall back to local OCR. If sensitiveScreen is true, the screen involves money or credentials: do not tap or type, tell the user and hand over to them.',
    {},
    []
  ),
  defineTool(
    'phone_delete_path',
    'Delete a file or directory inside shared storage (requires all-files access). Destructive and irreversible: the user confirms first, and only do this when the user explicitly asked for deletion.',
    {
      path: {
        type: 'string',
        description: 'Path to delete',
      },
    },
    ['path']
  ),
  defineTool(
    'phone_mkdir',
    'Create a directory inside shared storage, including parents (requires all-files access). The user confirms before execution.',
    {
      path: {
        type: 'string',
        description: 'Directory path to create',
      },
    },
    ['path']
  ),
  defineTool(
    'phone_undo_last',
    'Undo the most recent phone file operation recorded by this app: restore a deleted file from trash, restore the pre-overwrite backup, move a moved path back, remove a copied path or zip archive, remove an extracted folder, or remove a created empty directory.',
    {},
    []
  ),
]
