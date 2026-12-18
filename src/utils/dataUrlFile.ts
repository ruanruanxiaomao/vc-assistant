/** 把原生返回的 base64 Data URL 还原成 File，复用现有草稿附件校验与上传通道。 */
export const dataUrlToFile = (dataUrl: string, name: string): File => {
  const comma = dataUrl.indexOf(',')
  const meta = comma > 0 ? dataUrl.slice(0, comma) : ''
  if (comma < 0 || !meta.includes(';base64')) {
    throw new Error('Invalid data URL')
  }
  const mimeType = /^data:([^;,]+)/.exec(meta)?.[1] ?? 'application/octet-stream'
  const binary = atob(dataUrl.slice(comma + 1))
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }
  return new File([bytes], name, { type: mimeType })
}
