import { Capacitor, CapacitorHttp, registerPlugin } from '@capacitor/core'
import { Readability } from '@mozilla/readability'
import TurndownService from 'turndown'
import { gfm } from 'turndown-plugin-gfm'

const OPENVERSE_URL = 'https://api.openverse.org/v1/images/'
const DOWNLOAD_ROOT = 'downloads'

type WorkspacePlugin = {
  downloadFile(options: {
    url: string
    path: string
    maxBytes?: number
  }): Promise<{ path: string; size: number; mimeType: string; sourceUrl: string; sha256?: string }>
  readFile(options: { path: string; maxBytes?: number }): Promise<{
    path: string
    content: string
    size: number
    truncated: boolean
  }>
  writeFile(options: { path: string; content: string }): Promise<unknown>
  deleteFile(options: { path: string }): Promise<unknown>
  saveExportFile(options: {
    filename: string
    base64: string
    mimeType?: string
  }): Promise<{ path: string; size: number; uri?: string }>
}

const Workspace = registerPlugin<WorkspacePlugin>('AgentTools')
const requirePlugin = () => {
  if (!Capacitor.isPluginAvailable('AgentTools')) {
    throw new Error('联网下载仅在 Android App 中可用')
  }
}

/**
 * 安卓 WebView 里 blob+a.click() 的下载没有任何接收者（点了没反应），
 * 导出类文件在原生侧存到系统 Download 目录；网页端调用方应保留浏览器下载分支。
 */
export const saveBlobToDownloads = async (filename: string, blob: Blob) => {
  requirePlugin()
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ''
  const CHUNK = 0x8000
  for (let offset = 0; offset < bytes.length; offset += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + CHUNK))
  }
  return Workspace.saveExportFile({
    filename,
    base64: btoa(binary),
    mimeType: blob.type || 'application/octet-stream',
  })
}

export type WebImage = {
  id: string
  title: string
  url: string
  thumbnail: string | null
  creator: string
  license: string
  sourceUrl: string | null
  width: number | null
  height: number | null
}

export type DownloadResult = {
  path: string
  size: number
  mimeType: string
  sourceUrl: string
  sha256?: string
  metadataPath?: string
}

const safeFilename = (name: string, fallback: string) => {
  const cleaned = name
    .trim()
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/^\.+/, '')
    .slice(0, 120)
  return cleaned || fallback
}

const requestJson = async (url: string) => {
  if (Capacitor.isNativePlatform()) {
    const response = await CapacitorHttp.request({
      url,
      method: 'GET',
      responseType: 'json',
      headers: { 'User-Agent': 'VC-assistant/1.0 (com.vcassistant)' },
      connectTimeout: 10_000,
      readTimeout: 20_000,
    })
    return typeof response.data === 'string'
      ? (JSON.parse(response.data) as unknown)
      : response.data
  }
  const response = await fetch(url, {
    headers: { 'User-Agent': 'VC-assistant/1.0 (com.vcassistant)' },
  })
  return response.json() as Promise<unknown>
}

const stripHtml = (value: string) => {
  const document = new DOMParser().parseFromString(value, 'text/html')
  return (document.body?.textContent ?? '').trim()
}

const extensionForMime = (mimeType: string) => {
  if (mimeType.includes('html')) {
    return '.html'
  }
  if (mimeType.includes('plain')) {
    return '.txt'
  }
  return ''
}

export const searchOpenverseImages = async (query: string, limit = 5): Promise<WebImage[]> => {
  const cleanQuery = query.trim()
  if (!cleanQuery) {
    throw new Error('图片搜索关键词不能为空')
  }
  const pageSize = Math.min(10, Math.max(1, Math.round(limit)))
  const url = `${OPENVERSE_URL}?q=${encodeURIComponent(cleanQuery)}&page_size=${pageSize}`
  const parsed = await requestJson(url)
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    !('results' in parsed) ||
    !Array.isArray(parsed.results)
  ) {
    throw new Error('图片搜索返回格式无效')
  }
  return parsed.results
    .flatMap((item: unknown): WebImage[] => {
      if (!item || typeof item !== 'object') {
        return []
      }
      const value = item as Record<string, unknown>
      if (typeof value.url !== 'string' || typeof value.id !== 'string') {
        return []
      }
      return [
        {
          id: value.id,
          title: typeof value.title === 'string' ? value.title : '',
          url: value.url,
          thumbnail: typeof value.thumbnail === 'string' ? value.thumbnail : null,
          creator: typeof value.creator === 'string' ? value.creator : '',
          license: typeof value.license === 'string' ? value.license : '',
          sourceUrl:
            typeof value.foreign_landing_url === 'string' ? value.foreign_landing_url : null,
          width: typeof value.width === 'number' ? value.width : null,
          height: typeof value.height === 'number' ? value.height : null,
        },
      ]
    })
    .slice(0, pageSize)
}

const searchCommonsImages = async (query: string, limit: number): Promise<WebImage[]> => {
  const pageSize = Math.min(10, Math.max(1, Math.round(limit)))
  const params = new URLSearchParams({
    action: 'query',
    format: 'json',
    formatversion: '2',
    generator: 'search',
    gsrnamespace: '6',
    gsrlimit: String(pageSize),
    gsrsearch: `${query} filetype:bitmap`,
    prop: 'imageinfo',
    iiprop: 'url|size|mime|sha1|extmetadata',
    iiurlwidth: '960',
    iiextmetadatafilter:
      'Artist|Credit|LicenseShortName|LicenseUrl|UsageTerms|AttributionRequired|Copyrighted|ImageDescription',
  })
  const payload = await requestJson(`https://commons.wikimedia.org/w/api.php?${params.toString()}`)
  if (!payload || typeof payload !== 'object' || !('query' in payload)) {
    throw new Error('Wikimedia Commons 搜索返回格式无效')
  }
  const queryResult = (payload as { query?: { pages?: unknown } }).query
  if (!Array.isArray(queryResult?.pages)) {
    return []
  }
  return queryResult.pages.flatMap((item: unknown): WebImage[] => {
    if (!item || typeof item !== 'object') {
      return []
    }
    const page = item as Record<string, unknown>
    const info =
      Array.isArray(page.imageinfo) && page.imageinfo[0] && typeof page.imageinfo[0] === 'object'
        ? (page.imageinfo[0] as Record<string, unknown>)
        : null
    if (!info || typeof info.url !== 'string') {
      return []
    }
    const metadata =
      info.extmetadata && typeof info.extmetadata === 'object'
        ? (info.extmetadata as Record<string, unknown>)
        : {}
    const text = (key: string) => {
      const value = metadata[key]
      return value &&
        typeof value === 'object' &&
        'value' in value &&
        typeof value.value === 'string'
        ? stripHtml(value.value)
        : ''
    }
    return [
      {
        id: String(page.pageid ?? info.sha1 ?? info.url),
        title: typeof page.title === 'string' ? page.title.replace(/^File:/, '') : '',
        url: info.url,
        thumbnail: typeof info.thumburl === 'string' ? info.thumburl : null,
        creator: text('Artist'),
        license: text('LicenseShortName') || text('UsageTerms'),
        sourceUrl: typeof info.descriptionurl === 'string' ? info.descriptionurl : null,
        width: typeof info.width === 'number' ? info.width : null,
        height: typeof info.height === 'number' ? info.height : null,
      },
    ]
  })
}

/** Openverse 优先，连接失败时回退到 Wikimedia Commons。 */
export const searchWebImages = async (query: string, limit = 5): Promise<WebImage[]> => {
  try {
    return await searchOpenverseImages(query, limit)
  } catch {
    try {
      return await searchCommonsImages(query, limit)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      throw new Error(`图片搜索失败：${message}。若来源需要科学上网，请检查网络或 VPN 后重试。`)
    }
  }
}

export const downloadWebResource = async ({
  url,
  filename,
  maxBytes,
  attribution,
  sourcePage,
  approveWrite,
}: {
  url: string
  filename: string
  maxBytes?: number
  attribution?: string
  sourcePage?: string
  approveWrite?: (path: string, description: string) => Promise<boolean>
}): Promise<DownloadResult> => {
  requirePlugin()
  const path = `${DOWNLOAD_ROOT}/${safeFilename(filename, 'download.bin')}`
  if (approveWrite && !(await approveWrite(path, `下载 ${url} 到工作区 ${path}`))) {
    throw new Error('用户拒绝写入，文件未下载')
  }
  const result = await Workspace.downloadFile({ url, path, maxBytes })
  const metadataPath = `${result.path}.source.json`
  const metadata = {
    requestUrl: url,
    finalUrl: result.sourceUrl,
    retrievedAt: new Date().toISOString(),
    bytes: result.size,
    mimeType: result.mimeType,
    sha256: result.sha256,
    attribution: attribution?.trim() || '',
    sourcePage: sourcePage?.trim() || '',
  }
  try {
    await Workspace.writeFile({ path: metadataPath, content: JSON.stringify(metadata, null, 2) })
  } catch (error) {
    await Workspace.deleteFile({ path: result.path }).catch(() => {})
    throw error
  }
  return { ...result, metadataPath }
}

const htmlToText = (html: string) => {
  const document = new DOMParser().parseFromString(html, 'text/html')
  const title = document.title.trim()
  document
    .querySelectorAll('script,style,noscript,iframe,svg,nav,footer,header')
    .forEach((node) => node.remove())
  const body = (document.body?.innerText ?? document.body?.textContent ?? '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return { title, body }
}

export const saveWebArticle = async ({
  url,
  filename,
  approveWrite,
}: {
  url: string
  filename: string
  approveWrite?: (path: string, description: string) => Promise<boolean>
}): Promise<DownloadResult & { title: string; characters: number }> => {
  requirePlugin()
  const base = safeFilename(filename, 'article.md').replace(/\.(?:html?|txt)$/i, '')
  const temporaryName = `${base || 'article'}-${Date.now()}${extensionForMime('html')}`
  const downloaded = await downloadWebResource({
    url,
    filename: temporaryName,
    maxBytes: 5 * 1024 * 1024,
  })
  try {
    const file = await Workspace.readFile({ path: downloaded.path, maxBytes: 6 * 1024 * 1024 })
    if (file.truncated) {
      throw new Error('文章超过读取上限')
    }
    const isHtml = downloaded.mimeType.includes('html')
    const isText = downloaded.mimeType.includes('text') || downloaded.mimeType.includes('json')
    if (!isHtml && !isText) {
      throw new Error('该链接不是可保存的 HTML 或文本文章')
    }
    let extracted = { title: base, body: file.content }
    if (isHtml) {
      const document = new DOMParser().parseFromString(file.content, 'text/html')
      const baseElement = document.createElement('base')
      baseElement.href = url
      document.head.prepend(baseElement)
      const article = new Readability(document).parse()
      if (article?.content) {
        const turndown = new TurndownService({
          headingStyle: 'atx',
          codeBlockStyle: 'fenced',
          emDelimiter: '_',
        })
        turndown.use(gfm)
        extracted = {
          title: article.title || document.title || base,
          body: turndown.turndown(article.content),
        }
      } else {
        extracted = htmlToText(file.content)
      }
    }
    const markdown = `# ${extracted.title || base}\n\n来源：${url}\n保存时间：${new Date().toLocaleString('zh-CN')}\n\n---\n\n${extracted.body.slice(0, 100_000)}\n`
    const path = `${DOWNLOAD_ROOT}/${safeFilename(`${base}.md`, 'article.md')}`
    if (approveWrite && !(await approveWrite(path, `保存文章到工作区 ${path}`))) {
      throw new Error('用户拒绝写入，文章未保存')
    }
    await Workspace.writeFile({ path, content: markdown })
    return {
      path,
      size: new Blob([markdown]).size,
      mimeType: 'text/markdown',
      sourceUrl: url,
      title: extracted.title || base,
      characters: markdown.length,
    }
  } finally {
    await Workspace.deleteFile({ path: downloaded.path }).catch(() => {})
    if (downloaded.metadataPath) {
      await Workspace.deleteFile({ path: downloaded.metadataPath }).catch(() => {})
    }
  }
}
