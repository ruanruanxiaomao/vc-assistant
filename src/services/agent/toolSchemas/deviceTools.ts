import { defineTool, type AgentToolDefinition } from '../toolDefinitions.js'

export const deviceTools: AgentToolDefinition[] = [
  defineTool(
    'get_device_status',
    'Read a privacy-safe Android device status summary: model, OS, memory, storage, battery, network and current local time. Only available after the user enables device access.',
    {}
  ),
  defineTool(
    'get_current_time',
    'Get the device current local date/time, weekday and time zone. Call this whenever you need the current time or must resolve relative dates (today, tomorrow, this evening); never guess the current date from training data. Current time is deliberately not injected into every prompt.',
    {}
  ),
  defineTool(
    'run_js',
    'Run JavaScript in an isolated QuickJS sandbox (WebAssembly) and get the value back plus console logs. The sandbox has no DOM, no network, no files and no app storage access; it is safe for AI-written code. Limits: 3s execution, 32MB memory, 12000-char result, about 10000 chars of console logs. Use it to verify logic, compute numbers, transform data or test a snippet before writing it into a page. Return the last expression value (like eval), so end with the value you want, e.g. `const xs=[1,2,3]; xs.reduce((a,b)=>a+b)` — for multiple statements, keep the final expression on its own line.',
    {
      code: {
        type: 'string',
        description:
          'JavaScript to execute; the completion value of the last statement is returned',
      },
    },
    ['code']
  ),
  defineTool(
    'search_mcp_servers',
    'Search the public MCP registry (registry.modelcontextprotocol.io) for remote MCP servers that can run on this Android device. Only returns servers exposing a reachable Streamable HTTP endpoint (https, or loopback http); stdio/npm-package servers are filtered out because they cannot run here. Each result has name, description, url, and requiresAuth (true means the user must supply a token). Use this when the user asks you to find and set up an MCP server; then call add_mcp_server with the chosen candidate. Never invent an MCP endpoint URL.',
    {
      query: {
        type: 'string',
        description:
          'What capability the user wants, in keywords, e.g. "weather", "github", "news"',
      },
    },
    ['query']
  ),
  defineTool(
    'add_mcp_server',
    'Add and enable an MCP server in the app settings, after the user confirms. Requires the MCP master switch to be on. The server is saved, then connection-tested immediately; its tools become available starting from the next message (the current turn keeps its tool list). Refuse to add unknown or invented URLs: only use URLs returned by search_mcp_servers or explicitly provided by the user.',
    {
      name: {
        type: 'string',
        description: 'Short display name for the server (2-24 chars, e.g. "github", "weather")',
      },
      url: {
        type: 'string',
        description:
          'Streamable HTTP endpoint URL (https, or http://127.0.0.1 for local servers)',
      },
      token: {
        type: 'string',
        description:
          'Optional Bearer token when the server requires authorization (do not invent it)',
      },
    },
    ['name', 'url']
  ),
  defineTool(
    'list_installed_apps',
    'Search the installed applications visible to the app. Returns package name, label, version and system/launchable flags. Only available after explicit user authorization.',
    {
      query: { type: 'string', description: 'Optional app name or package keyword' },
      limit: {
        type: 'integer',
        description: 'Maximum results, 1-50',
        minimum: 1,
        maximum: 50,
      },
    },
    []
  ),
  defineTool(
    'list_authorized_files',
    'List text files, PDFs, DOCX, XLSX/XLS, PPTX and EPUB documents the user explicitly imported for AI access. Returns metadata only; file contents require read_authorized_file. Documents are parsed locally on the device.',
    {}
  ),
  defineTool(
    'read_authorized_file',
    'Read the locally extracted text of one user-authorized text, PDF, DOCX, XLSX/XLS, PPTX or EPUB document by its id from list_authorized_files. No other device files are accessible.',
    {
      id: { type: 'string', description: 'Authorized file id' },
      maxChars: {
        type: 'integer',
        description: 'Maximum characters to return, 1000-20000',
        minimum: 1000,
        maximum: 20000,
      },
      offset: {
        type: 'integer',
        description:
          'Character offset for the next chunk; use nextOffset from the previous result',
        minimum: 0,
      },
    },
    ['id']
  ),
]
