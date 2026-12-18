/** 来自服务端或归档的链接会渲染成 href 或交给 window.open，只接受 HTTP / HTTPS。 */
export const isWebUrl = (value: string) => {
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol)
  } catch {
    return false
  }
}

const isPrivateHost = (hostname: string) => {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local')
  ) {
    return true
  }
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) {
    const [a, b] = host.split('.').map(Number)
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168)
    )
  }
  if (host.includes(':')) {
    return (
      host === '::' ||
      host === '::1' ||
      host.includes('::ffff:') ||
      /^f[cd][0-9a-f]{0,2}:/i.test(host) ||
      /^fe[89ab][0-9a-f]?:/i.test(host)
    )
  }
  return false
}

/** 校验面向公网读取的 HTTP(S) URL；DNS 解析与连接期校验在原生侧继续做。 */
export const validatePublicHttpUrl = (value: string): URL => {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new Error('URL 无效')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('只支持 http:// 或 https:// 地址')
  }
  if (url.username || url.password) {
    throw new Error('URL 不能包含凭据')
  }
  if (isPrivateHost(url.hostname)) {
    throw new Error('不允许访问本机或私有网络地址')
  }
  return url
}
