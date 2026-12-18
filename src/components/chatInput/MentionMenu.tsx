import clsx from 'clsx'
import styles from './PromptLibrary.module.css'

export type MentionOption = {
  id: string
  name: string
  color?: string
  detail: string
  /** 全体成员：不插入 @，保持群聊默认的轮流发言。 */
  all?: boolean
}

/** 群聊 @ 选择框：复用斜杠提示词的菜单样式，默认选中全体成员。 */
export const MentionMenu = ({
  options,
  activeIndex,
  onApply,
}: {
  options: MentionOption[]
  activeIndex: number
  onApply: (option: MentionOption) => void
}) => (
  <div className={styles.menu} role="listbox" aria-label="选择群聊成员">
    <div className={styles.menuHeader}>发送给</div>
    {options.map((option, index) => (
      <button
        key={option.id}
        type="button"
        role="option"
        aria-selected={index === activeIndex}
        className={clsx(styles.option, index === activeIndex && styles.optionActive)}
        onPointerDown={(event) => event.preventDefault()}
        onClick={() => onApply(option)}
      >
        <span
          className={styles.optionTitle}
          style={{ display: 'flex', alignItems: 'center', gap: 6 }}
        >
          {option.all ? null : (
            <span
              style={{
                width: 8,
                height: 8,
                flexShrink: 0,
                borderRadius: '50%',
                backgroundColor: option.color || 'var(--text-muted)',
              }}
            />
          )}
          @{option.name}
          {option.all ? (
            <span style={{ color: 'var(--text-muted)', fontSize: 10.5, fontWeight: 500 }}>
              默认
            </span>
          ) : null}
        </span>
        <span className={styles.optionText}>{option.detail}</span>
      </button>
    ))}
  </div>
)
