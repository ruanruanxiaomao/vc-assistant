import assert from 'node:assert/strict'
import { test } from 'node:test'
import JSZip from 'jszip'
import { buildEpub } from '../src/services/documents/epub.js'

const readZipFile = async (zip: JSZip, path: string) => {
  const file = zip.file(path)
  if (!file) {
    throw new Error(`missing ${path}`)
  }
  return file.async('string')
}

test('builds a valid EPUB 3 container with stored mimetype and escaped chapters', async () => {
  const { bytes, chapters } = await buildEpub({
    format: 'epub',
    path: 'book.epub',
    title: 'A & B <C>',
    author: 'Tester',
    content: '# 第一章\n- 项 & <x>\n# 第二章\nBody',
  })
  assert.equal(chapters, 2)
  assert.equal(Buffer.from(bytes.subarray(0, 2)).toString('ascii'), 'PK')
  // 第一个本地文件头的压缩方式必须是 0（mimetype 不压缩）。
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  assert.equal(view.getUint16(8, true), 0)

  const zip = await JSZip.loadAsync(bytes)
  assert.equal(Object.keys(zip.files)[0], 'mimetype')
  assert.equal(await readZipFile(zip, 'mimetype'), 'application/epub+zip')
  const opf = await readZipFile(zip, 'OEBPS/content.opf')
  assert.match(opf, /<dc:title>A &amp; B &lt;C&gt;<\/dc:title>/)
  assert.match(opf, /<dc:creator>Tester<\/dc:creator>/)
  assert.match(opf, /<itemref idref="chapter-1"\/>/)
  assert.match(opf, /<itemref idref="chapter-2"\/>/)
  const chapterOne = await readZipFile(zip, 'OEBPS/chapter-1.xhtml')
  assert.match(chapterOne, /<h1>第一章<\/h1>/)
  assert.match(chapterOne, /<p>• 项 &amp; &lt;x&gt;<\/p>/)
  const nav = await readZipFile(zip, 'OEBPS/nav.xhtml')
  assert.match(nav, /href="chapter-2\.xhtml">第二章<\/a>/)
  const ncx = await readZipFile(zip, 'OEBPS/toc.ncx')
  assert.match(ncx, /<content src="chapter-2\.xhtml"\/>/)
  assert.match(await readZipFile(zip, 'META-INF/container.xml'), /OEBPS\/content\.opf/)
})

test('uses the document title for a single chapter without headings', async () => {
  const { bytes, chapters } = await buildEpub({
    format: 'epub',
    path: 'book.epub',
    title: 'Plain Book',
    content: 'hello world',
  })
  assert.equal(chapters, 1)
  const zip = await JSZip.loadAsync(bytes)
  const chapter = await readZipFile(zip, 'OEBPS/chapter-1.xhtml')
  assert.match(chapter, /<h1>Plain Book<\/h1>/)
  assert.match(chapter, /<p>hello world<\/p>/)
})

test('rejects empty EPUB content', async () => {
  await assert.rejects(
    () => buildEpub({ format: 'epub', path: 'book.epub', title: 'Empty', content: '   ' }),
    /EPUB 内容不能为空/
  )
})
