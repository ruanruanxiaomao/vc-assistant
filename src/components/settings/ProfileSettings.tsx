import { useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import {
  answerStyleLabel,
  clearUserProfile,
  updateUserProfile,
  useSettings,
  userRoleLabel,
  type AnswerStyle,
  type UserRole,
} from '../../services/settings.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { Select } from '../base/Select.js'
import { showToast } from '../base/toastState.js'
import styles from './ProfileSettings.module.css'

const roles: Exclude<UserRole, ''>[] = [
  'student',
  'developer',
  'researcher',
  'designer',
  'product',
  'creator',
  'business',
  'other',
]

const answerStyles: AnswerStyle[] = ['concise', 'balanced', 'detailed']

export const ProfileSettings = () => {
  const t = useTranslate()
  const locale = useSettings((state) => state.locale)
  const profile = useSettings((state) => state.userProfile)
  const [confirmClear, setConfirmClear] = useState(false)

  return (
    <>
      <section className={styles.card} aria-labelledby="profile-settings-title">
        <div className={styles.heading}>
          <div>
            <h3 id="profile-settings-title">{t('profileTitle')}</h3>
            <p>{t('profileDescription')}</p>
          </div>
          <label className={styles.enable}>
            <input
              type="checkbox"
              checked={profile.enabled}
              onChange={(event) => updateUserProfile({ enabled: event.target.checked })}
            />
            {t('profileEnabled')}
          </label>
        </div>

        <div className={styles.grid}>
          <label className={styles.field}>
            <span>{t('profileDisplayName')}</span>
            <input
              value={profile.displayName}
              maxLength={40}
              disabled={!profile.enabled}
              onChange={(event) => updateUserProfile({ displayName: event.target.value })}
              placeholder={locale === 'zh-CN' ? '例如：小欧阳' : 'e.g. Alex'}
            />
          </label>

          <label className={styles.field}>
            <span>{t('profileRole')}</span>
            <Select
              ariaLabel={t('profileRole')}
              value={profile.role}
              disabled={!profile.enabled}
              placeholder={userRoleLabel('', locale)}
              options={roles.map((role) => ({ value: role, label: userRoleLabel(role, locale) }))}
              onChange={(value) => updateUserProfile({ role: value as UserRole })}
            />
          </label>

          <label className={styles.field}>
            <span>{t('profileRoleDetail')}</span>
            <input
              value={profile.roleDetail}
              maxLength={80}
              disabled={!profile.enabled}
              onChange={(event) => updateUserProfile({ roleDetail: event.target.value })}
              placeholder={
                locale === 'zh-CN' ? '例如：供应链专业，做算法竞赛' : 'e.g. Supply chain student'
              }
            />
          </label>

          <label className={styles.field}>
            <span>{t('profileInterests')}</span>
            <input
              value={profile.interests}
              maxLength={200}
              disabled={!profile.enabled}
              onChange={(event) => updateUserProfile({ interests: event.target.value })}
              placeholder={
                locale === 'zh-CN'
                  ? '例如：人工智能、物流优化、写作'
                  : 'e.g. AI, logistics, writing'
              }
            />
          </label>
        </div>

        <label className={styles.field}>
          <span>{t('profileGoals')}</span>
          <textarea
            value={profile.goals}
            maxLength={500}
            rows={3}
            disabled={!profile.enabled}
            onChange={(event) => updateUserProfile({ goals: event.target.value })}
            placeholder={
              locale === 'zh-CN'
                ? '例如：准备比赛，希望得到清晰的步骤和练习题。'
                : 'What are you working toward?'
            }
          />
        </label>

        <label className={styles.field}>
          <span>{t('profileAnswerStyle')}</span>
          <Select
            ariaLabel={t('profileAnswerStyle')}
            value={profile.answerStyle}
            disabled={!profile.enabled}
            options={answerStyles.map((style) => ({
              value: style,
              label: answerStyleLabel(style, locale),
            }))}
            onChange={(value) => updateUserProfile({ answerStyle: value as AnswerStyle })}
          />
        </label>

        <label className={styles.field}>
          <span>{t('profileNotes')}</span>
          <textarea
            value={profile.notes}
            maxLength={500}
            rows={3}
            disabled={!profile.enabled}
            onChange={(event) => updateUserProfile({ notes: event.target.value })}
            placeholder={
              locale === 'zh-CN'
                ? '例如：优先用中文，少用术语，重要内容给出例子。'
                : 'e.g. Use Chinese, explain jargon, include examples'
            }
          />
        </label>

        <p className={styles.privacy}>{t('profilePrivacy')}</p>
        <Button
          type="button"
          variant="dangerOutlined"
          size="s"
          disabled={!profile.enabled && !profile.displayName && !profile.goals && !profile.notes}
          onClick={() => setConfirmClear(true)}
        >
          {t('profileClear')}
        </Button>
      </section>

      {confirmClear ? (
        <Modal
          title={t('profileClearConfirmTitle')}
          onClose={() => setConfirmClear(false)}
          footer={
            <>
              <Button variant="outlined" onClick={() => setConfirmClear(false)}>
                {t('cancel')}
              </Button>
              <Button
                variant="danger"
                onClick={() => {
                  clearUserProfile()
                  setConfirmClear(false)
                  showToast(t('profileCleared'))
                }}
              >
                {t('profileClear')}
              </Button>
            </>
          }
        >
          {t('profileClearConfirmDescription')}
        </Modal>
      ) : null}
    </>
  )
}
