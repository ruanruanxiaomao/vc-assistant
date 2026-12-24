export type KyWrongbookSubject = 'math' | 'en'

export type KyWrongbookDraftInput = {
  stem: string
  sub: KyWrongbookSubject
  answer?: string
  cause?: string
  sourceTitle?: string
}

/** 组装 KY `ky-next/import/v1` 错题包（对应 KY wrongbook.normalizeItem 字段约定）。 */
export const buildKyWrongbookImport = (input: KyWrongbookDraftInput, now = new Date()) => {
  const stem = input.stem.trim()
  if (!stem) {
    throw new Error('题干不能为空')
  }
  const answer = input.answer?.trim() ?? ''
  const cause = input.cause?.trim() ?? ''
  const sourceTitle = input.sourceTitle?.trim() || 'VC 拍题'
  return {
    spec: 'ky-next/import/v1' as const,
    module: 'wrongbook' as const,
    generatedAt: now.toISOString(),
    items: [
      {
        sub: input.sub === 'en' ? ('en' as const) : ('math' as const),
        stem,
        ...(answer ? { answer } : {}),
        ...(cause ? { causes: [cause] } : {}),
        src: { title: sourceTitle, from: 'vc-ocr' },
      },
    ],
  }
}
