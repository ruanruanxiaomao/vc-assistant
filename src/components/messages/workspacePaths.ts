const DOMAIN_LIKE_PREFIX =
  /^(?:[a-z0-9-]+\.)+(?:com|org|net|edu|gov|io|ai|cn|co|uk|de|jp|fr|ru|dev|app|info|me)\//i

/** 从回复正文中提取提到的本地工作区文件路径，忽略外部链接的显示文本和裸 URL。 */
export const extractWorkspacePaths = (text: string): string[] => {
  const withoutExternalLinks = text
    .replace(/\[[^\]\n]*\]\(\s*(?:https?:\/\/|mailto:)[^)\n]*\)/gi, ' ')
    .replace(/^\s*\[[^\]\n]+\]:\s*(?:https?:\/\/|mailto:)\S+.*$/gm, ' ')
    .replace(/[a-z][a-z0-9+.-]*:\/\/[^\s)\]}>'"`]+/gi, ' ')
    .replace(/\bwww\.[^\s)\]}>'"`]+/gi, ' ')
  const matches =
    withoutExternalLinks.match(
      /[\p{L}\p{N}_./-]+\.(?:jpe?g|png|gif|webp|md|markdown|txt|json|csv|log|ya?ml|xml|html|css|js|tsx?|py|java|kt|pdf|docx?|xlsx?|pptx?|epub|odt|ods|odp|zip)/giu
    ) ?? []
  return [
    ...new Set(
      matches
        .map((path) => path.replace(/^[`'"([{]+/, '').replace(/[`'"\])},，。；：！？、]+$/, ''))
        .filter(
          (path) =>
            !path.includes('://') &&
            path.includes('/') &&
            !path.startsWith('/') &&
            !DOMAIN_LIKE_PREFIX.test(path)
        )
    ),
  ].slice(0, 6)
}
