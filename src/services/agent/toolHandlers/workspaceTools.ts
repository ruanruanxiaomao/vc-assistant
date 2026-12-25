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
  stringListArg,
  passwordErrorToJson,
  requireBoundMount,
  parseDocumentSlides,
  parseDocumentSheets,
  readWorkspaceSnapshot,
  recordCreatedFile,
  writeWorkspaceFileWithChange,
} from '../toolRuntime.js'

const isWritableWorkspacePath = async (path: string) =>
  Boolean(path) &&
  !isSystemFilesPath(path) &&
  !isPhoneFilesPath(path) &&
  parseMountPath(path) === null &&
  (await isSkillWorkspacePathAllowed(path, useSettings.getState().skillsEnabled))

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
    case 'move_file': {
      requireAgentTools()
      const from = normalizeWorkspacePath(args.from)
      const to = normalizeWorkspacePath(args.to)
      rejectMountPath(from, '移动文件')
      rejectMountPath(to, '移动文件')
      if (!from || !(await canReadWorkspacePath(from)) || !(await isWritableWorkspacePath(to))) {
        throw new Error('无法移动：路径为空、属于私有授权/导入目录、只读挂载目录或已停用技能目录')
      }
      await approveWorkspaceChange(
        from,
        'update',
        `将移动/重命名工作区文件：${from} → ${to}`,
        '用户拒绝移动文件，工作区未修改'
      )
      return JSON.stringify(await AgentTools.moveFile({ from, to }))
    }
    case 'mkdir': {
      requireAgentTools()
      const path = normalizeWorkspacePath(args.path)
      rejectMountPath(path, '新建目录')
      if (!(await isWritableWorkspacePath(path))) {
        throw new Error('无法新建目录：路径为空、属于私有授权/导入目录、只读挂载目录或已停用技能目录')
      }
      await approveWorkspaceChange(
        path,
        'create',
        `将新建工作区目录：${path}`,
        '用户拒绝新建目录，工作区未修改'
      )
      return JSON.stringify(await AgentTools.mkdir({ path }))
    }
    case 'list_archive': {
      requireAgentTools()
      const path = normalizeWorkspacePath(args.path)
      rejectMountPath(path, '查看压缩包')
      if (!path || !(await canReadWorkspacePath(path))) {
        throw new Error('无法查看压缩包：路径为空、属于私有目录或所属技能已停用')
      }
      const maxEntries = args.maxEntries.trim() ? Number(args.maxEntries) : undefined
      try {
        return JSON.stringify(
          await AgentTools.listArchive({
            path,
            password: args.password || undefined,
            charset: args.charset || undefined,
            maxEntries,
          })
        )
      } catch (error) {
        const mapped = passwordErrorToJson(error)
        if (mapped) {
          return mapped
        }
        throw error
      }
    }
    case 'zip_files': {
      requireAgentTools()
      const rawSources = stringListArg(rawArgs.sources ?? args.sources)
      const sources = rawSources.map((source) => normalizeWorkspacePath(source))
      const destZip = normalizeWorkspacePath(args.destZip)
      rejectMountPath(destZip, '打包压缩包')
      if (!sources.length || sources.some((source) => !source)) {
        throw new Error('sources 必须是非空的工作区相对路径列表')
      }
      if (sources.some((source) => isSystemFilesPath(source) || isPhoneFilesPath(source))) {
        throw new Error('不能打包 system-files/ 或 phone-files/ 私有目录中的内容')
      }
      for (const source of sources) {
        if (!(await canReadWorkspacePath(source))) {
          throw new Error(`打包源不存在或当前不可读取：${source}`)
        }
      }
      if (!destZip.toLowerCase().endsWith('.zip') || !(await isWritableWorkspacePath(destZip))) {
        throw new Error('destZip 必须是可写位置下以 .zip 结尾的新路径')
      }
      const level = args.level.trim() ? Number(args.level) : undefined
      const diff = `将打包 ${sources.length} 个源为 ZIP：${sources.join('、')} → ${destZip}${args.password ? '（AES-256 加密）' : ''}`
      await approveWorkspaceChange(destZip, 'create', diff, '用户拒绝打包文件，未创建压缩包')
      const result = await AgentTools.zipFiles({
        sources,
        destZip,
        password: args.password || undefined,
        level,
      })
      recordCreatedFile(context, destZip, diff)
      return JSON.stringify(result)
    }
    case 'unzip_file': {
      requireAgentTools()
      const srcArchive = normalizeWorkspacePath(args.srcArchive)
      rejectMountPath(srcArchive, '解压压缩包')
      if (!srcArchive || !(await canReadWorkspacePath(srcArchive))) {
        throw new Error('无法解压：压缩包不存在、属于私有目录或所属技能已停用')
      }
      const destDir = args.destDir.trim() ? normalizeWorkspacePath(args.destDir) : ''
      if (destDir) {
        rejectMountPath(destDir, '解压到目标目录')
      }
      if (destDir && !(await isWritableWorkspacePath(destDir))) {
        throw new Error('destDir 不能指向私有目录、只读挂载目录或已停用技能目录')
      }
      const defaultTarget = srcArchive.replace(/\.(tar\.gz|tgz|tar\.xz|7z|tar|gz|zip)$/i, '')
      const approvePath = destDir || defaultTarget
      await approveWorkspaceChange(
        approvePath,
        'create',
        `将解压压缩包 ${srcArchive} 到 ${approvePath}`,
        '用户拒绝解压压缩包，未修改工作区'
      )
      const rawEntries = stringListArg(rawArgs.entries ?? args.entries)
      const smartFolder = args.smartFolder === '' ? true : args.smartFolder === 'true'
      try {
        return JSON.stringify(
          await AgentTools.unzipFile({
            srcArchive,
            destDir: destDir || undefined,
            entries: rawEntries.length ? rawEntries : undefined,
            password: args.password || undefined,
            charset: args.charset || undefined,
            smartFolder,
          })
        )
      } catch (error) {
        const mapped = passwordErrorToJson(error)
        if (mapped) {
          return mapped
        }
        throw error
      }
    }
    case 'transfer_file': {
      requireAgentTools()
      const fromScope = args.fromScope === 'phone' ? 'phone' : 'workspace'
      const toScope = args.toScope === 'phone' ? 'phone' : 'workspace'
      const fromPath = args.fromPath.trim()
      const toPath = args.toPath.trim()
      const mode = args.mode === 'move' ? 'move' : 'copy'
      if (!fromPath || !toPath) {
        throw new Error('fromPath 和 toPath 不能为空')
      }
      if (fromScope === 'phone' || toScope === 'phone') {
        const settings = useSettings.getState()
        if (!settings.systemAccessEnabled || !settings.systemPhoneFilesEnabled) {
          throw new Error('跨区传输需要先在设置中开启设备访问和手机文件夹权限')
        }
      }
      if (fromScope === 'workspace') {
        const from = normalizeWorkspacePath(fromPath)
        rejectMountPath(from, '跨区读取')
        if (!from || isSystemFilesPath(from) || isPhoneFilesPath(from) || !(await canReadWorkspacePath(from))) {
          throw new Error(`无法读取工作区源路径：${fromPath}`)
        }
        if (mode === 'move' && !(await isWritableWorkspacePath(from))) {
          throw new Error('移动模式下源目录不可写：' + fromPath)
        }
      }
      if (toScope === 'workspace') {
        const to = normalizeWorkspacePath(toPath)
        rejectMountPath(to, '跨区写入')
        if (!(await isWritableWorkspacePath(to))) {
          throw new Error('目标路径不可写（不能是私有目录、只读挂载或已停用技能目录）：' + toPath)
        }
      }
      const diff = `将${mode === 'move' ? '移动' : '复制'}文件/目录：${fromScope}:${fromPath} → ${toScope}:${toPath}`
      await approveWorkspaceChange(
        toScope === 'workspace' ? normalizeWorkspacePath(toPath) : fromPath,
        'create',
        diff,
        '用户拒绝跨区传输，文件未变更'
      )
      try {
        const result = await AgentTools.transferFile({
          fromScope,
          fromPath: fromScope === 'workspace' ? normalizeWorkspacePath(fromPath) : fromPath,
          toScope,
          toPath: toScope === 'workspace' ? normalizeWorkspacePath(toPath) : toPath,
          mode,
        })
        if (toScope === 'workspace' && result.moved) {
          recordCreatedFile(context, result.to, diff)
        }
        return JSON.stringify(result)
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        if (message.includes('ALL_FILES_ACCESS_NOT_GRANTED')) {
          throw new Error('尚未授予所有文件访问权限，请在系统设置中允许后重试')
        }
        throw error
      }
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
