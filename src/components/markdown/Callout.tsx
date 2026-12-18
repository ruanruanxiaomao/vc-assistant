import type { ReactNode } from 'react'
import { useTranslate, type TranslationKey } from '../../i18n/index.js'
import type { CalloutKind } from '../../services/markdown/parse.js'
import {
  IconBrowseOutline16,
  IconCheckOutline16,
  IconDataOutline16,
  IconLightOutline16,
  IconLinkOutline16,
  IconSearchOutline16,
  IconSparkles16,
  IconWarningOutline16,
} from '../base/icons.js'

const LABEL_KEYS: Record<CalloutKind, TranslationKey> = {
  note: 'calloutNote',
  conclusion: 'calloutConclusion',
  verified: 'calloutVerified',
  evidence: 'calloutEvidence',
  preliminary: 'calloutPreliminary',
  source: 'calloutSource',
  warning: 'calloutWarning',
  limitation: 'calloutLimitation',
}

const iconOf = (kind: CalloutKind) => {
  switch (kind) {
    case 'conclusion':
      return <IconSparkles16 />
    case 'verified':
      return <IconCheckOutline16 />
    case 'evidence':
      return <IconDataOutline16 />
    case 'preliminary':
      return <IconSearchOutline16 />
    case 'source':
      return <IconLinkOutline16 />
    case 'warning':
      return <IconWarningOutline16 />
    case 'limitation':
      return <IconBrowseOutline16 />
    default:
      return <IconLightOutline16 />
  }
}

/** GFM 风格的语义提示卡：用于区分已证实结论、证据、初步证据、来源、注意与局限。 */
export const Callout = ({ kind, children }: { kind: CalloutKind; children?: ReactNode }) => {
  const t = useTranslate()
  const label = t(LABEL_KEYS[kind])
  return (
    <aside className="ds-callout" data-kind={kind} aria-label={label}>
      <div className="ds-callout-header">
        <span className="ds-callout-icon" aria-hidden="true">
          {iconOf(kind)}
        </span>
        <span className="ds-callout-label">{label}</span>
      </div>
      {children ? <div className="ds-callout-body">{children}</div> : null}
    </aside>
  )
}
