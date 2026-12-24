import { useSettings } from '../../settings.js'
import { searchAcademicPapers } from '../../academic/index.js'
import { spotlightUntrustedJson } from '../../security/untrusted.js'
import { searchConversationHistory } from '../../chat/conversationHistory.js'
import { downloadWebResource, saveWebArticle, searchWebImages } from '../../web/downloads.js'
import { ensureStudyNotesIndex, searchStudyNotes } from '../../studyNotes/index.js'
import type { ToolExecution } from '../toolRuntime.js'
import { recordCreatedFile } from '../toolRuntime.js'

export const runStudyWebTools = async (
  execution: ToolExecution
): Promise<string | undefined> => {
  const { name, args, rawArgs, context, signal } = execution
  switch (name) {
    case 'academic_search': {
      const result = await searchAcademicPapers({
        query: args.query,
        limit: Number(args.limit),
        year: args.year || undefined,
        openAccessOnly: rawArgs.openAccessOnly === true || args.openAccessOnly === 'true',
        signal,
      })
      return spotlightUntrustedJson(result, 'academic_search', 24_000)
    }
    case 'search_study_notes': {
      await ensureStudyNotesIndex()
      const results = searchStudyNotes(args.query, { limit: 3 })
      context.onKnowledgeCitations?.(
        results.map((result) => ({
          path: result.path,
          title: result.title,
          snippet: result.snippet,
          score: result.score,
        }))
      )
      return JSON.stringify(results)
    }
    case 'search_chat_history': {
      if (context.historySearchEnabled === false) {
        throw new Error('临时对话不读取本地历史会话')
      }
      const query = args.query.trim()
      const scope = args.scope.trim() === 'current' ? 'current' : 'all'
      const rawLimit = Number(args.limit)
      const limit = Number.isFinite(rawLimit) ? Math.min(10, Math.max(1, Math.round(rawLimit))) : 5
      const results = await searchConversationHistory({
        query,
        scope,
        limit,
        currentSessionId: context.sessionId,
        sessionCache: context.getSessionCache?.(),
      })
      return JSON.stringify({ query, scope, results })
    }
    case 'search_web_images': {
      if (!useSettings.getState().webDownloadsEnabled) {
        throw new Error('联网资源下载功能已关闭')
      }
      const limit = Number(args.limit)
      return JSON.stringify(await searchWebImages(args.query, Number.isFinite(limit) ? limit : 5))
    }
    case 'download_web_resource': {
      if (!useSettings.getState().webDownloadsEnabled) {
        throw new Error('联网资源下载功能已关闭')
      }
      const maxBytes = Number(args.maxBytes)
      const approveWrite = context.approveChange
      const result = await downloadWebResource({
        url: args.url,
        filename: args.filename,
        maxBytes: Number.isFinite(maxBytes) ? maxBytes : undefined,
        attribution: args.attribution,
        sourcePage: args.sourcePage,
        approveWrite: approveWrite
          ? (path, description) => approveWrite({ path, kind: 'create', diff: description })
          : undefined,
      })
      recordCreatedFile(context, result.path, `下载到工作区：${result.path}`)
      return JSON.stringify(result)
    }
    case 'save_web_article': {
      if (!useSettings.getState().webDownloadsEnabled) {
        throw new Error('联网资源下载功能已关闭')
      }
      const approveWrite = context.approveChange
      const result = await saveWebArticle({
        url: args.url,
        filename: args.filename,
        approveWrite: approveWrite
          ? (path, description) => approveWrite({ path, kind: 'create', diff: description })
          : undefined,
      })
      recordCreatedFile(context, result.path, `保存文章到工作区：${result.path}`)
      return JSON.stringify(result)
    }
    default:
      return undefined
  }
}
