import { Capacitor } from '@capacitor/core'
import { normalizeWorkspacePath } from '../../workspacePath.js'
import {
  collectFlashcards,
  collectStudyNotes,
  connectorSummary,
  parseKyImport,
} from '../../connectors/kyNext.js'
import {
  deliverWorkspaceFileToKy,
  KY_DELIVERABLE_EXT_RE,
  sendJsonToKyInbox,
  sendToKyInbox,
} from '../../bridge/localAiServer.js'
import {
  detectKyJsonModule,
  kyExportSlug,
  normalizeKyReaderPayload,
  type KyTargetModule,
} from '../../bridge/kyDeliveryProtocol.js'
import { getFlashcardsSnapshot, saveFlashcards } from '../../flashcards/store.js'
import { useKyDeliveryStore } from '../../bridge/kyDeliveryStore.js'
import { AgentTools } from '../agentToolsPlugin.js'
import { readUrl } from '../pageReader.js'
import { matchKyVocabInWorkspace } from '../../connectors/kyVocabMatcher.js'
import type { ToolExecution } from '../toolRuntime.js'
import {
  requireAgentTools,
  canReadWorkspacePath,
  rejectMountPath,
  recordCreatedFile,
  writeWorkspaceFileWithChange,
} from '../toolRuntime.js'

export const runKyTools = async (execution: ToolExecution): Promise<string | undefined> => {
  const { name, args, rawArgs, context, signal } = execution
  switch (name) {
    case 'import_ky_bundle': {
      requireAgentTools()
      const providedPath = args.path.trim() ? normalizeWorkspacePath(args.path) : ''
      if (providedPath) {
        rejectMountPath(providedPath, '导入 KY 数据')
        if (!(await canReadWorkspacePath(providedPath))) {
          throw new Error('无法导入：授权文件、手机导入文件或已停用技能不能作为数据来源')
        }
      }
      let raw = args.json.trim()
      if (!raw && providedPath) {
        const file = await AgentTools.readFile({ path: providedPath, maxBytes: 10 * 1024 * 1024 })
        if (file.truncated) {
          throw new Error('KY 导出文件超过 10MB 读取上限，未导入')
        }
        raw = file.content
      }
      if (!raw.trim()) {
        throw new Error('请提供 path（工作区 JSON 文件）或 json（直接粘贴的 JSON）')
      }
      const parsedBundle = parseKyImport(raw)
      if (!parsedBundle.bundle) {
        throw new Error(parsedBundle.error)
      }
      const bundle = parsedBundle.bundle
      const summary = connectorSummary(bundle)
      const dryRun = args.dryRun === 'true'
      const targets = (args.targets.trim() || 'flashcards,notes')
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean)
      const imported = { notes: 0, notesSkipped: 0, flashcards: 0, skipped: 0 }
      const notes = targets.includes('notes') ? collectStudyNotes(bundle) : []
      const existingFronts = new Set(getFlashcardsSnapshot().cards.map((card) => card.front.trim()))
      const cards = targets.includes('flashcards')
        ? collectFlashcards(bundle).filter((card) => {
            const front = card.front.trim()
            if (!front || existingFronts.has(front)) {
              imported.skipped += 1
              return false
            }
            existingFronts.add(front)
            return true
          })
        : []

      if (!dryRun) {
        if (notes.length > 0) {
          // 固定镜像目录：同一篇 KY 资料重复导入时原地更新，不再按时间戳生成重复副本。
          const base = 'imports/ky-next'
          const changed: Array<{ path: string; content: string; existed: boolean }> = []
          for (const note of notes) {
            const path = normalizeWorkspacePath(`${base}/${note.path}`)
            let existing: string | null = null
            try {
              existing = (await AgentTools.readFile({ path, maxBytes: 10 * 1024 * 1024 })).content
            } catch {
              existing = null
            }
            if (
              existing === note.content ||
              (existing !== null && existing.trim() === note.content.trim())
            ) {
              imported.notesSkipped += 1
              continue
            }
            changed.push({ path, content: note.content, existed: existing !== null })
          }
          if (changed.length > 0) {
            const diff = changed
              .map(
                (note) => `${note.existed ? '~' : '+'} ${note.path} (${note.content.length} 字符)`
              )
              .join('\n')
            if (context.approveChange) {
              const kind = changed.every((note) => note.existed) ? 'update' : 'create'
              const approved = await context.approveChange({
                path: base,
                kind,
                diff: `从 KY 连接器同步 ${changed.length} 份学习资料：\n${diff}`,
              })
              if (!approved) {
                throw new Error('用户拒绝导入，未写入任何文件')
              }
            }
            for (const note of changed) {
              await AgentTools.writeFile({ path: note.path, content: note.content })
              recordCreatedFile(context, note.path, `KY 连接器同步：${note.path}`)
              imported.notes += 1
            }
          }
        }
        if (cards.length > 0) {
          if (context.approveChange) {
            const preview = cards
              .slice(0, 8)
              .map((card) => `- ${card.front.slice(0, 80)}`)
              .join('\n')
            const approved = await context.approveChange({
              path: '闪卡库',
              kind: 'create',
              diff: `从 KY 连接器新增 ${cards.length} 张闪卡：\n${preview}${cards.length > 8 ? '\n…' : ''}`,
            })
            if (!approved) {
              throw new Error('用户拒绝导入闪卡，未写入任何数据')
            }
          }
          await saveFlashcards(cards)
          imported.flashcards = cards.length
        }
      }
      return JSON.stringify({ ...summary, dryRun, imported })
    }
    case 'send_file_to_ky': {
      if (!Capacitor.isNativePlatform()) {
        throw new Error('投递到 KY 收件箱仅在 Android App 中可用')
      }
      const path = normalizeWorkspacePath(args.path)
      rejectMountPath(path, '发送到 KY')
      if (!(await canReadWorkspacePath(path))) {
        throw new Error('无法发送：授权文件、手机导入文件或已停用技能不能通过通用工具投递')
      }
      if (!path || !KY_DELIVERABLE_EXT_RE.test(path)) {
        throw new Error(
          '请提供工作区内 .json / .md / .markdown / .txt / .pdf / .epub / .html / .htm 文件的相对路径'
        )
      }
      const info = await AgentTools.stat({ path })
      if (info.type !== 'file') {
        throw new Error('目标不是文件')
      }
      const result = await deliverWorkspaceFileToKy(path, {
        openImmediately: true,
        ...(context.sessionId ? { conversationId: context.sessionId } : {}),
      })
      return JSON.stringify({
        sent: true,
        via: result.via,
        name: result.name,
        inboxCount: result.count,
        ...(result.targetModule ? { targetModule: result.targetModule } : {}),
      })
    }
    case 'publish_ky_reader': {
      requireAgentTools()
      let rawParagraphs: unknown = rawArgs.paragraphs
      if (rawParagraphs === undefined && args.paragraphs.trim()) {
        try {
          rawParagraphs = JSON.parse(args.paragraphs) as unknown
        } catch {
          throw new Error('paragraphs 不是合法 JSON 数组')
        }
      }
      const article = normalizeKyReaderPayload({
        headline: args.headline || rawArgs.headline,
        ...(args.deck ? { deck: args.deck } : {}),
        ...(args.category ? { category: args.category } : {}),
        ...(args.source ? { source: args.source } : {}),
        paragraphs: rawParagraphs,
      })
      const path = normalizeWorkspacePath(
        `ky-exports/reader/${kyExportSlug(String(article.headline))}.json`
      )
      const jsonText = JSON.stringify(article, null, 2)
      await writeWorkspaceFileWithChange(path, jsonText, context)
      const autoPush = args.autoPush === '' || args.autoPush !== 'false'
      let pushedToKy = false
      let inboxCount = 0
      const pushTitle = `${String(article.headline)}.json`
      if (autoPush) {
        inboxCount = await sendJsonToKyInbox(
          pushTitle,
          { articles: [article] },
          {
            targetModule: 'reader',
            openImmediately: true,
            ...(context.sessionId ? { conversationId: context.sessionId } : {}),
          }
        )
        useKyDeliveryStore.getState().recordDelivery(path, {
          title: pushTitle,
          targetModule: 'reader',
          sentAt: Date.now(),
        })
        pushedToKy = true
      }
      const paragraphCount = (article.paragraphs as unknown[][]).length
      const sentenceCount = (article.paragraphs as unknown[][][]).reduce(
        (sum, group) => sum + group.length,
        0
      )
      return JSON.stringify({
        saved: path,
        pushedToKy,
        inboxCount,
        module: 'reader',
        paragraphCount,
        sentenceCount,
        note: pushedToKy
          ? '已落盘留档并通过 MCP 实时投递 KY；KY 在线时会立即拉取、入库并自动打开这篇精读。'
          : '已落盘留档（autoPush=false 未投递），可用 send_file_to_ky 按 path 重发。',
      })
    }
    case 'publish_ky_json': {
      requireAgentTools()
      let payload: unknown = rawArgs.json
      if (payload === undefined && args.json.trim()) {
        try {
          payload = JSON.parse(args.json) as unknown
        } catch {
          throw new Error('json 参数不是合法 JSON')
        }
      }
      const serialized = JSON.stringify(payload)
      if (!serialized) {
        throw new Error('json 内容为空')
      }
      const title = args.title.trim().replace(/\.json$/i, '') || 'ky-export'
      const hint = args.targetModule || 'auto'
      const detected = detectKyJsonModule(payload)
      const targetModule: KyTargetModule =
        hint !== 'auto'
          ? (hint as KyTargetModule)
          : detected === 'bundle' || detected === 'generic-json'
            ? 'auto'
            : detected
      const path = normalizeWorkspacePath(`ky-exports/${kyExportSlug(title)}.json`)
      await writeWorkspaceFileWithChange(path, JSON.stringify(payload, null, 2), context)
      const autoPush = args.autoPush === '' || args.autoPush !== 'false'
      let inboxCount = 0
      if (autoPush) {
        const pushTitle = `${title}.json`
        inboxCount = await sendJsonToKyInbox(pushTitle, payload, {
          targetModule,
          openImmediately: true,
          ...(context.sessionId ? { conversationId: context.sessionId } : {}),
        })
        useKyDeliveryStore.getState().recordDelivery(path, {
          title: pushTitle,
          targetModule,
          sentAt: Date.now(),
        })
      }
      return JSON.stringify({
        saved: path,
        pushedToKy: autoPush,
        inboxCount,
        detectedModule: detected,
        targetModule,
      })
    }
    case 'save_reading': {
      requireAgentTools()
      const title = args.title.trim().replace(/\s+/g, ' ').slice(0, 120) || '未命名文章'
      const body = args.content.trim()
      if (!body) {
        throw new Error('缺少文章正文 content')
      }
      const sourceUrl = args.sourceUrl?.trim() ?? ''
      const summary = args.summary?.trim().replace(/\s+/g, ' ') ?? ''
      const now = new Date()
      const pad = (value: number) => String(value).padStart(2, '0')
      const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`
      const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
      const slug =
        title
          .replace(/[\\/:*?"<>|\n\r]/g, ' ')
          .trim()
          .replace(/\s+/g, '-')
          .slice(0, 40) || 'article'
      const path = normalizeWorkspacePath(`reading/${stamp}-${slug}.md`)
      if (!path) {
        throw new Error('无法生成保存路径')
      }
      const markdown = [
        `# ${title}`,
        '',
        `> 来源：${sourceUrl || '未注明'}`,
        `> 保存时间：${date}`,
        ...(summary ? [`> 摘要：${summary}`] : []),
        '',
        '---',
        '',
        body,
        '',
      ].join('\n')
      await writeWorkspaceFileWithChange(path, markdown, context)
      let sentToKy = false
      let kyError = ''
      try {
        await sendToKyInbox(title, markdown, {
          ...(context.sessionId ? { conversationId: context.sessionId } : {}),
        })
        sentToKy = true
      } catch (error) {
        kyError = error instanceof Error ? error.message : String(error)
      }
      return JSON.stringify({
        saved: path,
        sentToKy,
        ...(kyError ? { kyError } : {}),
        note: sentToKy
          ? '已保存到工作区 reading/ 并投递到 KY 收件箱；KY 打开或切回前台时会拉取到「AI 导入」里供阅读。'
          : '已保存到工作区，但投递 KY 收件箱失败：如实告诉用户失败原因，可稍后用 send_file_to_ky 重发。',
      })
    }
    case 'match_ky_vocab': {
      requireAgentTools()
      const requestedMax = Number(args.maxWords ?? '120')
      const mode = (args.mode || 'smart') as 'smart' | 'weak' | 'unmastered' | 'all'
      const result = await matchKyVocabInWorkspace(args.text, {
        mode,
        maxWords: Number.isFinite(requestedMax) ? requestedMax : 120,
        includeRelations: args.includeRelations !== 'false',
      })
      return JSON.stringify(result)
    }
    case 'read_url':
      return readUrl(args.url, signal)
    default:
      return undefined
  }
}
