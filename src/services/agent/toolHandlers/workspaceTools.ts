import { isSkillWorkspacePathAllowed } from '../../skills/skills.js'
import { useSettings } from '../../settings.js'
import { normalizeWorkspacePath } from '../../workspacePath.js'
import {
  listBoundMountEntries,
  listWorkspaceMountFiles,
  parseMountPath,
  readWorkspaceMountText,
} from '../../workspaceMounts.js'
import { buildTextDiff, hashText, MAX_SNAPSHOT_CHARS } from '../changes.js'
import { generateDocument, type DocumentFormat } from '../../documents/index.js'
import { AgentTools } from '../agentToolsPlugin.js'
import type { ToolExecution } from '../toolRuntime.js'
import {
  requireAgentTools,
  isSystemFilesPath,
  isPhoneFilesPath,
  canReadWorkspacePath,
  rejectMountPath,
  requireBoundMount,
  parseDocumentSlides,
  parseDocumentSheets,
  readWorkspaceSnapshot,
  recordCreatedFile,
  writeWorkspaceFileWithChange,
} from '../toolRuntime.js'

export const runWorkspaceTools = async (
  execution: ToolExecution
): Promise<string | undefined> => {
  const { name, args, rawArgs, context, approveWorkspaceChange } = execution
  switch (name) {
    case 'list_files': {
      requireAgentTools()
      const mountTarget = parseMountPath(args.path ?? '')
      if (mountTarget) {
        if (!mountTarget.mountId) {
          throw new Error('请指定具体的手机文件夹路径（phone-folders/<id>），可先列出根目录查看')
        }
        requireBoundMount(context, mountTarget.mountId)
        const result = await listWorkspaceMountFiles(mountTarget.mountId, mountTarget.path)
        return JSON.stringify(result.entries)
      }
      const result = await AgentTools.listFiles({ path: args.path ?? '' })
      const allowed = await Promise.all(
        result.entries.map(async (entry) => ({
          entry,
          allowed: await canReadWorkspacePath(entry.path),
        }))
      )
      const entries = allowed.filter((item) => item.allowed).map((item) => item.entry)
      const atRoot = !args.path.trim() || normalizeWorkspacePath(args.path) === ''
      const mountEntries = atRoot ? await listBoundMountEntries(context.workspaceMountIds) : []
      return JSON.stringify([...entries, ...mountEntries])
    }
    case 'read_file': {
      requireAgentTools()
      const requestedOffset = args.offset.trim() === '' ? 0 : Number(args.offset)
      const offset = Number.isFinite(requestedOffset) ? Math.max(0, Math.round(requestedOffset)) : 0
      const mountTarget = parseMountPath(args.path)
      if (mountTarget) {
        if (!mountTarget.mountId) {
          throw new Error('请指定手机文件夹内的文件路径（phone-folders/<id>/文件名）')
        }
        if (!mountTarget.path) {
          throw new Error('请提供手机文件夹内的文件路径，而不是文件夹本身')
        }
        requireBoundMount(context, mountTarget.mountId)
        const result = await readWorkspaceMountText(
          mountTarget.mountId,
          mountTarget.path,
          offset,
          20_000
        )
        return JSON.stringify(result)
      }
      if (isPhoneFilesPath(args.path)) {
        throw new Error(
          '手机文件夹导入的文件请用 read_phone_document 读取（支持 HTML、PDF、Word 等，路径来自 phone_import_file）'
        )
      }
      if (isSystemFilesPath(args.path)) {
        throw new Error('用户单独授权的文件请用 read_authorized_file 读取')
      }
      if (!(await canReadWorkspacePath(args.path))) {
        throw new Error('文件不存在，或所属技能已停用')
      }
      const result = await AgentTools.readFile({
        path: args.path,
        offset,
        maxBytes: 20_000,
      })
      return JSON.stringify(result)
    }
    case 'write_file': {
      requireAgentTools()
      return JSON.stringify(await writeWorkspaceFileWithChange(args.path, args.content, context))
    }
    case 'stat_file': {
      requireAgentTools()
      if (parseMountPath(args.path) !== null) {
        throw new Error('项目挂载的手机文件夹是只读的，暂不支持 stat_file；请直接使用 list_files / read_file')
      }
      if (isSystemFilesPath(args.path) || isPhoneFilesPath(args.path)) {
        throw new Error('无法查看：授权文件/手机导入文件由用户管理')
      }
      if (!(await canReadWorkspacePath(args.path))) {
        throw new Error('无法查看：路径为空、属于私有授权目录或所属技能已停用')
      }
      return JSON.stringify(await AgentTools.stat({ path: args.path }))
    }
    case 'append_to_file': {
      requireAgentTools()
      const snapshot = await readWorkspaceSnapshot(args.path)
      const before = snapshot?.content ?? ''
      const content = before + args.content
      return JSON.stringify(await writeWorkspaceFileWithChange(args.path, content, context))
    }
    case 'copy_file': {
      requireAgentTools()
      const from = normalizeWorkspacePath(args.from)
      const to = normalizeWorkspacePath(args.to)
      rejectMountPath(from, '复制文件')
      rejectMountPath(to, '复制文件')
      if (
        !from ||
        !to ||
        isSystemFilesPath(from) ||
        isPhoneFilesPath(from) ||
        isSystemFilesPath(to) ||
        isPhoneFilesPath(to) ||
        !(await canReadWorkspacePath(from)) ||
        !(await isSkillWorkspacePathAllowed(to, useSettings.getState().skillsEnabled))
      ) {
        throw new Error('无法复制：路径为空、属于私有授权目录或所属技能已停用')
      }
      const existing = await readWorkspaceSnapshot(to)
      if (existing) {
        throw new Error('目标文件已存在，copy_file 不会覆盖文件')
      }
      await approveWorkspaceChange(
        to,
        'create',
        `从 ${from} 复制文件到 ${to}`,
        '用户拒绝复制，目标文件未创建'
      )
      const binary = await AgentTools.readFileBase64({ path: from, maxBytes: 10 * 1024 * 1024 })
      await AgentTools.writeFileBase64({ path: to, base64: binary.base64 })
      recordCreatedFile(context, to, `从 ${from} 复制文件`)
      return JSON.stringify({ from, to, size: binary.size })
    }
    case 'delete_file': {
      requireAgentTools()
      const path = normalizeWorkspacePath(args.path)
      rejectMountPath(path, '删除文件')
      if (!path || !(await canReadWorkspacePath(path))) {
        throw new Error('无法删除：路径为空、属于私有授权目录或所属技能已停用')
      }
      const snapshot = await readWorkspaceSnapshot(path)
      const before = snapshot?.content ?? null
      const diff =
        before === null ? `将删除目录及其全部内容：${path}` : buildTextDiff(before, '', path)
      if (context.approveChange) {
        const approved = await context.approveChange({ path, kind: 'delete', diff })
        if (!approved) {
          throw new Error('用户拒绝删除，工作区未修改')
        }
      }
      const result = await AgentTools.deleteFile({ path })
      context.onFileChange?.({
        id: crypto.randomUUID(),
        path,
        kind: 'delete',
        before:
          before !== null && !snapshot?.truncated ? before.slice(0, MAX_SNAPSHOT_CHARS) : null,
        beforeHash: before !== null ? hashText(before) : null,
        afterHash: null,
        diff,
        undoable: before !== null && !snapshot?.truncated,
      })
      return JSON.stringify(result)
    }
    case 'generate_pdf': {
      requireAgentTools()
      const path = normalizeWorkspacePath(args.path)
      rejectMountPath(path, '生成 PDF')
      if (!path || !path.toLowerCase().endsWith('.pdf')) {
        throw new Error('PDF 路径必须是非空的工作区相对 .pdf 路径')
      }
      if (
        isSystemFilesPath(path) ||
        isPhoneFilesPath(path) ||
        !(await isSkillWorkspacePathAllowed(path, useSettings.getState().skillsEnabled))
      ) {
        throw new Error('无法在授权文件、手机导入目录或已停用技能中生成 PDF')
      }
      const title = args.title.trim()
      const content = args.content
      if (!title || title.length > 200) {
        throw new Error('PDF 标题不能为空且不能超过 200 字')
      }
      if (!content || new TextEncoder().encode(content).byteLength > 1024 * 1024) {
        throw new Error('PDF 内容不能为空且不能超过 1MB')
      }
      const diff = `将生成 PDF：${path}\n标题：${title}\n内容约 ${content.length} 字`
      if (context.approveCreate && !(await context.approveCreate({ path, diff }))) {
        throw new Error('用户取消生成 PDF')
      }
      const result = await AgentTools.generatePdf({ path, title, content })
      recordCreatedFile(context, path, diff)
      return JSON.stringify(result)
    }
    case 'generate_document': {
      requireAgentTools()
      const format = args.format as DocumentFormat
      const supported = new Set<DocumentFormat>([
        'docx',
        'xlsx',
        'pptx',
        'epub',
        'pdf',
        'csv',
        'txt',
        'md',
        'html',
        'json',
        'tex',
      ])
      if (!supported.has(format)) {
        throw new Error('不支持的文档格式')
      }
      const path = normalizeWorkspacePath(args.path)
      rejectMountPath(path, '生成文档')
      if (
        !path ||
        isSystemFilesPath(path) ||
        isPhoneFilesPath(path) ||
        !(await isSkillWorkspacePathAllowed(path, useSettings.getState().skillsEnabled))
      ) {
        throw new Error('无法在私有授权目录、手机导入目录或已停用技能中生成文档')
      }
      const title = args.title.trim()
      if (!title || title.length > 200) {
        throw new Error('文档标题不能为空且不能超过 200 字')
      }
      const content = typeof rawArgs.content === 'string' ? rawArgs.content : ''
      const slides = parseDocumentSlides(rawArgs.slides)
      const sheets = parseDocumentSheets(rawArgs.sheets)
      if (new TextEncoder().encode(content).byteLength > 1024 * 1024) {
        throw new Error('文档内容不能超过 1MB')
      }
      if (['docx', 'epub', 'pdf', 'tex'].includes(format) && !content.trim()) {
        throw new Error(`${format.toUpperCase()} 需要正文内容`)
      }
      if (format === 'xlsx' && !content.trim() && (!sheets || sheets.length === 0)) {
        throw new Error('XLSX 需要 Markdown 表格或 sheets 数据')
      }
      const diff = `将生成 ${format.toUpperCase()}：${path}\n标题：${title}`
      if (context.approveCreate && !(await context.approveCreate({ path, diff }))) {
        throw new Error('用户取消生成文档')
      }
      const result = await generateDocument({
        format,
        path,
        title,
        content,
        author: args.author?.trim() || undefined,
        style: rawArgs.style === 'academic' ? 'academic' : undefined,
        slides,
        sheets,
      })
      recordCreatedFile(context, path, diff)
      return JSON.stringify(result)
    }
    default:
      return undefined
  }
}
