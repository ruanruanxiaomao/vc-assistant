import { useSettings } from '../../settings.js'
import { normalizeWorkspacePath } from '../../workspacePath.js'
import {
  copyPhonePath,
  deletePhonePath,
  importPhonePath,
  listPhonePath,
  mkdirPhonePath,
  movePhonePath,
  readPhoneText,
  inspectPhonePath,
  listPhoneArchive,
  searchPhonePath,
  unzipPhonePath,
  writePhoneText,
  zipPhonePath,
} from '../../systemAccess/phoneFiles.js'
import { recordPhoneOp, undoLastPhoneOp } from '../../systemAccess/phoneOpLog.js'
import { documentFormatFromName, parseDocumentBytes } from '../../documents/index.js'
import { AgentTools } from '../agentToolsPlugin.js'
import type { ToolExecution } from '../toolRuntime.js'
import { passwordErrorToJson, requirePhoneFilesAccess, stringListArg } from '../toolRuntime.js'

export const runPhoneTools = async (
  execution: ToolExecution
): Promise<string | undefined> => {
  const { name, args, rawArgs, approvePhoneChange } = execution
  switch (name) {
    case 'read_phone_document': {
      const settings = useSettings.getState()
      if (!settings.systemAccessEnabled || !settings.systemPhoneFilesEnabled) {
        throw new Error('用户尚未授权读取手机导入的文档')
      }
      const path = normalizeWorkspacePath(args.path)
      if (!path.startsWith('phone-files/')) {
        throw new Error('只能读取用户从已选择手机文件夹导入的文档')
      }
      const format = documentFormatFromName(path)
      if (!format) {
        throw new Error('该文件类型暂不支持本地文字提取')
      }
      const requestedLimit = args.maxChars.trim() === '' ? Number.NaN : Number(args.maxChars)
      const maxChars = Number.isFinite(requestedLimit)
        ? Math.min(20_000, Math.max(1000, Math.round(requestedLimit)))
        : 12_000
      const requestedOffset = args.offset.trim() === '' ? 0 : Number(args.offset)
      const offset = Number.isFinite(requestedOffset) ? Math.max(0, Math.round(requestedOffset)) : 0
      let content: string
      let pages: number | undefined
      let slides: number | undefined
      let sheets: number | undefined
      let chapters: number | undefined
      if (format === 'pdf') {
        const extracted = await AgentTools.extractPdfText({ path })
        const text = await AgentTools.readFile({ path: extracted.textPath })
        content = text.content
        pages = extracted.pages
      } else {
        const binary = await AgentTools.readFileBase64({
          path,
          maxBytes: 25 * 1024 * 1024,
        })
        const bytes = Uint8Array.from(atob(binary.base64), (character) => character.charCodeAt(0))
        const parsed = await parseDocumentBytes(bytes, format)
        content = parsed.text
        pages = parsed.pages
        slides = parsed.slides
        sheets = parsed.sheets
        chapters = parsed.chapters
      }
      const chunk = content.slice(offset, offset + maxChars)
      const nextOffset = offset + chunk.length
      return JSON.stringify({
        path,
        format,
        pages,
        slides,
        sheets,
        chapters,
        offset,
        content: chunk,
        nextOffset,
        hasMore: nextOffset < content.length,
        truncated: nextOffset < content.length,
      })
    }
    case 'phone_list_dir': {
      requirePhoneFilesAccess()
      return JSON.stringify(await listPhonePath(args.path.trim()))
    }
    case 'phone_read_file': {
      requirePhoneFilesAccess()
      const requestedOffset = args.offset.trim() === '' ? 0 : Number(args.offset)
      const offset = Number.isFinite(requestedOffset) ? Math.max(0, Math.round(requestedOffset)) : 0
      return JSON.stringify(await readPhoneText(args.path.trim(), offset))
    }
    case 'phone_search': {
      requirePhoneFilesAccess()
      return JSON.stringify(
        await searchPhonePath(args.path.trim(), args.query.trim(), args.content === 'true')
      )
    }
    case 'phone_import_file': {
      requirePhoneFilesAccess()
      const path = args.path.trim()
      await approvePhoneChange(
        path,
        'create',
        `将把手机文件复制到工作区以便读取：${path}`,
        '用户拒绝导入手机文件，文件未复制'
      )
      return JSON.stringify(await importPhonePath(path))
    }
    case 'phone_write_file': {
      requirePhoneFilesAccess()
      const path = args.path.trim()
      await approvePhoneChange(
        path,
        'update',
        `将写入手机文件 ${path}（${args.content.length} 字符）\n${args.content.slice(0, 2000)}`,
        '用户拒绝写入手机文件，文件未修改'
      )
      const result = await writePhoneText(path, args.content, args.overwrite === 'true')
      recordPhoneOp({
        op: result.backedUp ? 'overwrite' : 'write',
        path,
        backupPath: result.backupPath,
      })
      return JSON.stringify(result)
    }
    case 'phone_move_path': {
      requirePhoneFilesAccess()
      const from = args.from.trim()
      const to = args.to.trim()
      await approvePhoneChange(
        from,
        'update',
        `将移动手机文件：${from} → ${to}`,
        '用户拒绝移动手机文件，文件未修改'
      )
      const result = await movePhonePath(from, to)
      recordPhoneOp({ op: 'move', path: to, from, to })
      return JSON.stringify(result)
    }
    case 'phone_copy_path': {
      requirePhoneFilesAccess()
      const from = args.from.trim()
      const to = args.to.trim()
      await approvePhoneChange(
        from,
        'create',
        `将复制手机文件：${from} → ${to}`,
        '用户拒绝复制手机文件，文件未修改'
      )
      const result = await copyPhonePath(from, to)
      recordPhoneOp({ op: 'copy', path: to, from, to })
      return JSON.stringify(result)
    }
    case 'phone_zip_path': {
      requirePhoneFilesAccess()
      const sources = stringListArg(rawArgs.sources)
      const from = args.from.trim()
      if (sources.length === 0 && from) {
        sources.push(from)
      }
      const to = args.to.trim()
      if (sources.length === 0) {
        throw new Error('请提供 from 或 sources 打包源')
      }
      await approvePhoneChange(
        sources[0],
        'create',
        `将打包手机文件（${sources.length} 项：${sources.join('、')}）→ ${to}`,
        '用户拒绝打包手机文件，压缩包未创建'
      )
      const level = args.level.trim() ? Number(args.level) : undefined
      const result = await zipPhonePath(from, to, {
        sources: sources.length > 1 || rawArgs.sources !== undefined ? sources : undefined,
        password: args.password || undefined,
        level,
      })
      recordPhoneOp({ op: 'zip', path: to, from: sources.join(','), to })
      return JSON.stringify(result)
    }
    case 'phone_unzip_path': {
      requirePhoneFilesAccess()
      const from = args.from.trim()
      const to = args.to.trim()
      await approvePhoneChange(
        from,
        'create',
        `将解压手机文件：${from} → ${to}`,
        '用户拒绝解压手机文件，文件未解压'
      )
      const smartFolder =
        args.smartFolder === '' ? undefined : args.smartFolder === 'true'
      try {
        const result = await unzipPhonePath(from, to, {
          password: args.password || undefined,
          charset: args.charset || undefined,
          entries: stringListArg(rawArgs.entries),
          smartFolder,
        })
        recordPhoneOp({ op: 'unzip', path: to, from, to })
        return JSON.stringify(result)
      } catch (error) {
        const mapped = passwordErrorToJson(error)
        if (mapped) {
          return mapped
        }
        throw error
      }
    }
    case 'phone_list_archive': {
      requirePhoneFilesAccess()
      const path = args.path.trim()
      const maxEntries = args.maxEntries.trim() ? Number(args.maxEntries) : undefined
      try {
        return JSON.stringify(
          await listPhoneArchive(path, {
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

    case 'phone_delete_path': {
      requirePhoneFilesAccess()
      const path = args.path.trim()
      let inspectNote = '\n删除后会移入回收站，可用 phone_undo_last 恢复。'
      try {
        const info = await inspectPhonePath(path)
        if (info.sensitiveCount > 0) {
          inspectNote = `\n注意：其中包含 ${info.sensitiveCount} 个敏感文件（${info.sensitiveFiles.join('、')}），删除后会移入回收站，可用 phone_undo_last 恢复，请确认是否确实要删。`
        } else if (info.isDirectory) {
          inspectNote = `\n其中有 ${info.fileCount} 个文件（约 ${info.totalBytes} 字节），删除后会移入回收站，可用 phone_undo_last 恢复。`
        }
      } catch {
        // 巡检失败不阻断删除，确认弹窗仍会展示
      }
      await approvePhoneChange(
        path,
        'delete',
        `将删除手机文件或目录：${path}${inspectNote}`,
        '用户拒绝删除手机文件，文件未修改'
      )
      const result = await deletePhonePath(path)
      recordPhoneOp({ op: 'delete', path, trashPath: result.trashPath })
      return JSON.stringify(result)
    }
    case 'phone_mkdir': {
      requirePhoneFilesAccess()
      const path = args.path.trim()
      await approvePhoneChange(
        path,
        'create',
        `将创建手机目录：${path}`,
        '用户拒绝创建手机目录，目录未创建'
      )
      const result = await mkdirPhonePath(path)
      recordPhoneOp({ op: 'mkdir', path })
      return JSON.stringify(result)
    }
    case 'phone_undo_last': {
      requirePhoneFilesAccess()
      const op = await undoLastPhoneOp()
      return JSON.stringify({ undone: op })
    }
    default:
      return undefined
  }
}
