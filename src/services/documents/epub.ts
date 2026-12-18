import JSZip from 'jszip'
import type { DocumentGenerationInput } from './types.js'

const stripInvalidXmlChars = (value: string) => {
  let output = ''
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0
    if (code >= 0x20 || code === 0x09 || code === 0x0a || code === 0x0d) {
      output += char
    }
  }
  return output
}

const escapeXml = (value: string) =>
  stripInvalidXmlChars(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

const textToHtml = (content: string) => {
  const output: string[] = []
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed) {
      continue
    }
    const heading = /^(#{1,3})\s+(.+)$/.exec(trimmed)
    if (heading) {
      const level = heading[1].length
      output.push(`<h${level}>${escapeXml(heading[2])}</h${level}>`)
    } else if (/^[-*]\s+/.test(trimmed)) {
      output.push(`<p>• ${escapeXml(trimmed.replace(/^[-*]\s+/, ''))}</p>`)
    } else {
      output.push(`<p>${escapeXml(trimmed)}</p>`)
    }
  }
  return output.join('\n')
}

const splitEpubChapters = (input: DocumentGenerationInput) => {
  const content = input.content ?? ''
  const matches = [...content.matchAll(/^#\s+(.+)$/gm)]
  if (matches.length === 0) {
    return [{ title: input.title, content: textToHtml(content) }]
  }
  return matches.slice(0, 200).map((match, index) => {
    const start = (match.index ?? 0) + match[0].length
    const end =
      index + 1 < matches.length ? (matches[index + 1].index ?? content.length) : content.length
    return {
      title: match[1].trim(),
      content: textToHtml(content.slice(start, end).trim()),
    }
  })
}

const bookId = () => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `urn:uuid:${crypto.randomUUID()}`
  }
  return `urn:vc-assistant:${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
}

const chapterXhtml = (title: string, content: string) =>
  `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="zh-CN" lang="zh-CN">
<head><meta charset="utf-8"/><title>${escapeXml(title)}</title></head>
<body>
<h1>${escapeXml(title)}</h1>
${content}
</body>
</html>`

const navXhtml = (chapters: Array<{ title: string }>) =>
  `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="zh-CN" lang="zh-CN">
<head><meta charset="utf-8"/><title>目录</title></head>
<body>
<nav epub:type="toc" id="toc"><h1>目录</h1><ol>
${chapters.map((chapter, index) => `<li><a href="chapter-${index + 1}.xhtml">${escapeXml(chapter.title)}</a></li>`).join('\n')}
</ol></nav>
</body>
</html>`

const tocNcx = (id: string, title: string, chapters: Array<{ title: string }>) =>
  `<?xml version="1.0" encoding="utf-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
<head><meta name="dtb:uid" content="${escapeXml(id)}"/><meta name="dtb:depth" content="1"/><meta name="dtb:totalPageCount" content="0"/><meta name="dtb:maxPageNumber" content="0"/></head>
<docTitle><text>${escapeXml(title)}</text></docTitle>
<navMap>
${chapters.map((chapter, index) => `<navPoint id="navPoint-${index + 1}" playOrder="${index + 1}"><navLabel><text>${escapeXml(chapter.title)}</text></navLabel><content src="chapter-${index + 1}.xhtml"/></navPoint>`).join('\n')}
</navMap>
</ncx>`

const contentOpf = (
  input: DocumentGenerationInput,
  id: string,
  chapters: Array<{ title: string }>
) => {
  const author = input.author || 'VC-assistant'
  const description = input.content?.slice(0, 500).trim()
  const modified = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')
  return `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="zh-CN">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="bookid">${escapeXml(id)}</dc:identifier>
<dc:title>${escapeXml(input.title)}</dc:title>
<dc:language>zh-CN</dc:language>
<dc:creator>${escapeXml(author)}</dc:creator>
<dc:publisher>VC-assistant</dc:publisher>
${description ? `<dc:description>${escapeXml(description)}</dc:description>` : ''}
<meta property="dcterms:modified">${modified}</meta>
</metadata>
<manifest>
<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
${chapters.map((_, index) => `<item id="chapter-${index + 1}" href="chapter-${index + 1}.xhtml" media-type="application/xhtml+xml"/>`).join('\n')}
</manifest>
<spine toc="ncx">
${chapters.map((_, index) => `<itemref idref="chapter-${index + 1}"/>`).join('\n')}
</spine>
</package>`
}

export const buildEpub = async (input: DocumentGenerationInput) => {
  const chapters = splitEpubChapters(input)
  if (chapters.length === 0 || chapters.every((chapter) => !chapter.content.trim())) {
    throw new Error('EPUB 内容不能为空')
  }
  const id = bookId()
  const zip = new JSZip()
  const add = (path: string, content: string, compression: 'STORE' | 'DEFLATE' = 'DEFLATE') =>
    zip.file(path, content, { compression, createFolders: false })
  add('mimetype', 'application/epub+zip', 'STORE')
  add(
    'META-INF/container.xml',
    `<?xml version="1.0" encoding="utf-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>`
  )
  add('OEBPS/content.opf', contentOpf(input, id, chapters))
  add('OEBPS/nav.xhtml', navXhtml(chapters))
  add('OEBPS/toc.ncx', tocNcx(id, input.title, chapters))
  chapters.forEach((chapter, index) => {
    add(`OEBPS/chapter-${index + 1}.xhtml`, chapterXhtml(chapter.title, chapter.content))
  })
  const bytes = await zip.generateAsync({
    type: 'uint8array',
    mimeType: 'application/epub+zip',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  })
  return { bytes, chapters: chapters.length }
}
