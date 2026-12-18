/** 严格 UTF-8 解码：非法字节序列返回 null，不做有损替换（系统文件与技能包导入共用）。 */
export const decodeUtf8Strict = (bytes: Uint8Array): string | null => {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return null
  }
}
