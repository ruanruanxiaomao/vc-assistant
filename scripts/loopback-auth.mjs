/**
 * 本机回环桥接网关共享的 HTTP 边界校验（B-10）：
 * 防 DNS 重绑定的回环 Host 白名单、严格回环 Origin 回显（绝不用 *）、Bearer Token 常量时间比较。
 */
import { timingSafeEqual } from 'node:crypto'

export const isLoopbackHostHeader = (host) => {
  if (typeof host !== 'string' || !host.trim()) return false
  const value = host.trim().toLowerCase()
  if (value.startsWith('[')) {
    const end = value.indexOf(']')
    if (end < 0 || (end + 1 < value.length && value[end + 1] !== ':')) return false
    const port = value.slice(end + 1)
    if (port && !/^:\d{1,5}$/.test(port)) return false
    return value.slice(0, end + 1) === '[::1]'
  }
  const colon = value.lastIndexOf(':')
  if (colon >= 0) {
    if (value.indexOf(':') !== colon) return false
    if (!/^\d{1,5}$/.test(value.slice(colon + 1))) return false
  }
  const name = colon >= 0 ? value.slice(0, colon) : value
  return name === 'localhost' || name === '127.0.0.1'
}

export const isLoopbackOrigin = (origin) => {
  if (origin === undefined || origin === null || origin === '') return true
  if (typeof origin !== 'string') return false
  try {
    const u = new URL(origin)
    return (
      (u.protocol === 'http:' || u.protocol === 'https:') &&
      (u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '[::1]') &&
      u.username === '' &&
      u.password === '' &&
      (u.pathname === '' || u.pathname === '/') &&
      u.search === '' &&
      u.hash === ''
    )
  } catch {
    return false
  }
}

export const corsHeadersForOrigin = (origin, allowHeaders) => {
  const headers = {
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': allowHeaders,
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  }
  if (origin && isLoopbackOrigin(origin)) {
    headers['Access-Control-Allow-Origin'] = origin
  }
  return headers
}

export const isBearerTokenValid = (authorization, expectedToken) => {
  if (typeof authorization !== 'string' || !expectedToken) return false
  if (!authorization.startsWith('Bearer ')) return false
  const presented = Buffer.from(authorization.slice(7).trim(), 'utf8')
  const expected = Buffer.from(expectedToken, 'utf8')
  return (
    presented.length > 0 &&
    presented.length === expected.length &&
    timingSafeEqual(presented, expected)
  )
}

/** 纯判定函数：统一校验 Host / Origin / 预检 / Bearer Token，返回是否放行与应带的 CORS 头。 */
export const evaluateHttpAccess = (
  { method, headers = {} },
  { token, allowHeaders, authRequired }
) => {
  const host = headers.host ?? headers.Host
  const origin = headers.origin ?? headers.Origin
  const cors = corsHeadersForOrigin(origin, allowHeaders)

  if (!isLoopbackHostHeader(host)) {
    return { ok: false, status: 403, error: '仅允许回环地址 Host 访问', cors }
  }
  if (!isLoopbackOrigin(origin)) {
    return { ok: false, status: 403, error: '来源 Origin 不在本机回环白名单内', cors }
  }
  if (method === 'OPTIONS') {
    return { ok: true, preflight: true, cors }
  }
  if (authRequired && !isBearerTokenValid(headers.authorization ?? headers.Authorization, token)) {
    return {
      ok: false,
      status: 401,
      error: '缺少或无效的 Bearer Token，请填入脚本启动日志输出的接口令牌',
      cors,
    }
  }
  return { ok: true, preflight: false, cors }
}
