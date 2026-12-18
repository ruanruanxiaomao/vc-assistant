import { defineTool, type AgentToolDefinition } from '../toolDefinitions.js'

export const browserTools: AgentToolDefinition[] = [
  defineTool(
    'browser_open',
    'Open a page in the in-app browser shown in the right pane, where the user can watch. Use when the page needs JavaScript interaction, clicking or forms. After opening, call browser_snapshot before acting. Login cookies live in the pane itself and are never shown to the model; when login is required use browser_login.',
    {
      url: { type: 'string', description: 'Full http:// or https:// URL to open' },
    },
    ['url']
  ),
  defineTool(
    'browser_login',
    'Open the target site in the in-app browser pane and pause until the user logs in inside the page themselves. A banner lets the user choose whether to remember the login (cookies kept in the pane) or clear it right after. Use whenever a page shows a login wall or the task needs the user account. Never ask for or type passwords or verification codes.',
    {
      url: {
        type: 'string',
        description: 'Site URL to open for login; omit to use the page already open in the pane',
      },
      reason: {
        type: 'string',
        description: 'Short reason login is needed, shown to the user',
      },
    },
    []
  ),
  defineTool(
    'browser_navigate',
    'Load another URL in the already-open in-app browser pane without resetting its login-session mode.',
    {
      url: { type: 'string', description: 'Full http:// or https:// URL' },
    },
    ['url']
  ),
  defineTool(
    'browser_snapshot',
    'Read the open in-app browser page as a structured snapshot: interactive elements with @eN refs, headings and (in text/full mode) page text. Always snapshot before browser_act, and snapshot again after each action to verify.',
    {
      mode: {
        type: 'string',
        enum: ['interactive', 'text', 'full'],
        description: 'interactive = refs only (default); text/full also returns page text',
      },
      maxChars: {
        type: 'integer',
        description: 'Max page-text characters in text/full mode, 1000-20000',
        minimum: 1000,
        maximum: 20000,
      },
    },
    []
  ),
  defineTool(
    'browser_act',
    'Act on the in-app browser page using a @eN ref from the latest browser_snapshot: click, fill (replace value), type (append), select (dropdown), press (Enter/Escape/arrows… on the focused element), scroll, back, forward or reload. Never fill passwords, verification codes or payment details.',
    {
      action: {
        type: 'string',
        enum: ['click', 'fill', 'type', 'select', 'press', 'scroll', 'back', 'forward', 'reload'],
        description: 'Action to perform',
      },
      ref: {
        type: 'string',
        description:
          '@eN ref from the latest snapshot (not needed for press/scroll/back/forward/reload)',
      },
      text: {
        type: 'string',
        description: 'Text for fill/type, or option value/text for select',
      },
      key: {
        type: 'string',
        description: 'Key name for press, e.g. Enter, Escape, ArrowDown, Tab',
      },
      amount: {
        type: 'integer',
        description: 'Scroll pixels for scroll (default 600, negative scrolls up)',
      },
    },
    ['action']
  ),
  defineTool(
    'browser_close',
    'Close the in-app browser pane and unload the page (cookies are written back first). The user can also collapse the pane to a rail without unloading; only use this when the browsing task is finished.',
    {}
  ),
  defineTool(
    'preview_workspace_html',
    'Open a workspace HTML file in the in-app browser through the local preview URL so you can verify what it renders. This is the way to check AI-generated pages, charts, canvas and three.js scenes: open the file, then read console errors and look at a screenshot. Only .html/.htm files under the agent workspace are served.',
    {
      path: {
        type: 'string',
        description: 'Workspace-relative .html/.htm path, e.g. reports/demo.html',
      },
    },
    ['path']
  ),
  defineTool(
    'browser_console',
    'Read the in-app browser console output (levels, messages, source, line). Use it after loading a generated page to catch script errors, failed imports, WebGL warnings or blank-canvas causes. The buffer resets on every navigation.',
    {}
  ),
  defineTool(
    'browser_screenshot',
    'Capture the in-app browser viewport and let the vision model describe it. Use it to check rendering results (blank canvas, wrong colors/layout, scene not visible) that console logs cannot reveal. Requires vision recognition to be enabled; if vision is unavailable the screenshot file path is returned instead.',
    {}
  ),
  defineTool(
    'browser_eval',
    'Run a short JavaScript snippet in the in-app browser page and get the result back (serialized as text). Use it to inspect runtime state that is not in the DOM: canvas dimensions, WebGL context presence, renderer.info, THREE scene children count, whether requestAnimationFrame is ticking. Do not use it to bypass login walls or scrape credentials.',
    {
      script: {
        type: 'string',
        description:
          'JavaScript expression or statements, up to 20000 chars, e.g. document.querySelector("canvas").width',
      },
    },
    ['script']
  ),
]
