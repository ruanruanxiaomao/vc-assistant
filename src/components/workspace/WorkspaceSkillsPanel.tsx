import type { Dispatch, RefObject, SetStateAction } from 'react'
import { Button } from '../base/Button.js'
import type { SkillEntry } from '../../services/skills/types.js'
import { WorkspaceIcon } from './WorkspaceIcons.js'
import {
  skillSourceLabels,
  workspacePanelStyle,
  type SkillAction,
} from './workspaceDialogUtils.js'
import styles from './WorkspaceDialog.module.css'

type WorkspaceSkillsPanelProps = {
  skillsBusy: boolean
  refreshSkillsWithToast: () => void
  loadingSkills: boolean
  skillsEnabled: boolean
  toggleSkillsEnabled: () => void
  githubInput: string
  setGithubInput: Dispatch<SetStateAction<string>>
  importGithub: () => Promise<void>
  skillAction: SkillAction | ''
  zipInputRef: RefObject<HTMLInputElement>
  importZip: (file: File) => Promise<void>
  workspaceSkillPath: string
  setWorkspaceSkillPath: Dispatch<SetStateAction<string>>
  importWorkspace: () => Promise<void>
  manualSkillFormOpen: boolean
  setManualSkillFormOpen: Dispatch<SetStateAction<boolean>>
  manualSkill: { name: string; description: string; instructions: string }
  setManualSkill: Dispatch<
    SetStateAction<{ name: string; description: string; instructions: string }>
  >
  createManualSkill: () => Promise<void>
  skills: SkillEntry[]
  skillsError: string
  skillActionName: string
  toggleSkill: (skill: SkillEntry) => Promise<void>
  viewSkill: (skill: SkillEntry) => Promise<void>
  setSkillDeletionTarget: Dispatch<SetStateAction<SkillEntry | null>>
}

export const WorkspaceSkillsPanel = ({
  skillsBusy,
  refreshSkillsWithToast,
  loadingSkills,
  skillsEnabled,
  toggleSkillsEnabled,
  githubInput,
  setGithubInput,
  importGithub,
  skillAction,
  zipInputRef,
  importZip,
  workspaceSkillPath,
  setWorkspaceSkillPath,
  importWorkspace,
  manualSkillFormOpen,
  setManualSkillFormOpen,
  manualSkill,
  setManualSkill,
  createManualSkill,
  skills,
  skillsError,
  skillActionName,
  toggleSkill,
  viewSkill,
  setSkillDeletionTarget,
}: WorkspaceSkillsPanelProps) => (
            <div
              id="workspace-skills-panel"
              className={styles.panel}
              style={workspacePanelStyle}
              role="tabpanel"
              aria-labelledby="workspace-skills-tab"
            >
              <header className={styles.sectionHeader}>
                <div className={styles.sectionHeading}>
                  <h2>技能库</h2>
                  <p>导入可信指令，按需提供给 Agent</p>
                </div>
                <button
                  type="button"
                  className={styles.secondaryButton}
                  disabled={skillsBusy}
                  onClick={refreshSkillsWithToast}
                >
                  <WorkspaceIcon
                    name="refresh"
                    size={16}
                    className={loadingSkills ? styles.spinner : undefined}
                  />
                  {loadingSkills ? '刷新中…' : '刷新'}
                </button>
              </header>

              <section className={styles.skillsControlCard} aria-labelledby="skills-enabled-title">
                <div className={styles.skillControlCopy}>
                  <span className={styles.skillControlIcon}>
                    <WorkspaceIcon name="shield" size={18} />
                  </span>
                  <div>
                    <h3 id="skills-enabled-title">技能总开关</h3>
                    <p>
                      {skillsEnabled
                        ? '已开启：Agent 可按需读取已启用技能。'
                        : '已关闭：保留已安装技能，但不会提供给 Agent。'}
                    </p>
                  </div>
                </div>
                <div className={styles.skillSwitchControl}>
                  <span id="skills-enabled-state">{skillsEnabled ? '已开启' : '已关闭'}</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={skillsEnabled}
                    aria-labelledby="skills-enabled-title skills-enabled-state"
                    className={`${styles.skillSwitch}${
                      skillsEnabled ? ` ${styles.switchEnabled}` : ''
                    }`}
                    onClick={toggleSkillsEnabled}
                  >
                    <span />
                  </button>
                </div>
              </section>

              <div className={`${styles.infoCard} ${styles.safetyCard}`} role="note">
                <WorkspaceIcon name="warning" size={18} />
                <p>
                  <strong>技能可能包含提示词注入，脚本不会自动执行。</strong>
                  请仅导入可信来源，并在启用前查看 SKILL.md。
                </p>
              </div>

              <div className={styles.skillImportGrid}>
                <section className={styles.skillImportCard} aria-labelledby="github-import-title">
                  <div className={styles.skillImportHeading}>
                    <span className={styles.skillImportIcon}>
                      <WorkspaceIcon name="external" size={17} />
                    </span>
                    <div>
                      <h3 id="github-import-title">从 GitHub 导入</h3>
                      <p>支持 owner/repo 或完整仓库链接。</p>
                    </div>
                  </div>
                  <form
                    className={styles.skillInlineForm}
                    onSubmit={(event) => {
                      event.preventDefault()
                      void importGithub()
                    }}
                  >
                    <label className={styles.field}>
                      <span>GitHub 仓库链接</span>
                      <input
                        value={githubInput}
                        disabled={skillsBusy}
                        required
                        onChange={(event) => setGithubInput(event.target.value)}
                        placeholder="owner/repo 或 https://github.com/owner/repo"
                      />
                    </label>
                    <Button type="submit" className={styles.primaryButton} disabled={skillsBusy}>
                      <WorkspaceIcon
                        name={skillAction === 'github' ? 'loader' : 'external'}
                        size={16}
                        className={skillAction === 'github' ? styles.spinner : undefined}
                      />
                      {skillAction === 'github' ? '导入中…' : '导入'}
                    </Button>
                  </form>
                </section>

                <div className={styles.skillImportStack}>
                  <section className={styles.skillImportCard} aria-labelledby="zip-import-title">
                    <div className={styles.skillImportHeading}>
                      <span className={styles.skillImportIcon}>
                        <WorkspaceIcon name="upload" size={17} />
                      </span>
                      <div>
                        <h3 id="zip-import-title">本地 ZIP</h3>
                        <p>选择包含 SKILL.md 的压缩包，最大 25MB。</p>
                      </div>
                    </div>
                    <div className={styles.skillImportAction}>
                      <Button
                        variant="outlined"
                        disabled={skillsBusy}
                        onClick={() => zipInputRef.current?.click()}
                      >
                        <WorkspaceIcon
                          name={skillAction === 'zip' ? 'loader' : 'upload'}
                          size={16}
                          className={skillAction === 'zip' ? styles.spinner : undefined}
                        />
                        {skillAction === 'zip' ? '导入中…' : '选择 ZIP 文件'}
                      </Button>
                      <input
                        ref={zipInputRef}
                        className={styles.hiddenFileInput}
                        type="file"
                        accept=".zip,application/zip"
                        aria-label="选择本地技能 ZIP 文件"
                        onChange={(event) => {
                          const file = event.currentTarget.files?.[0]
                          event.currentTarget.value = ''
                          if (file) {
                            void importZip(file)
                          }
                        }}
                      />
                    </div>
                  </section>

                  <section
                    className={styles.skillImportCard}
                    aria-labelledby="workspace-import-title"
                  >
                    <div className={styles.skillImportHeading}>
                      <span className={styles.skillImportIcon}>
                        <WorkspaceIcon name="folder" size={17} />
                      </span>
                      <div>
                        <h3 id="workspace-import-title">从工作区导入</h3>
                        <p>复制文件夹中的技能及其资源文件。</p>
                      </div>
                    </div>
                    <form
                      className={styles.skillInlineForm}
                      onSubmit={(event) => {
                        event.preventDefault()
                        void importWorkspace()
                      }}
                    >
                      <label className={styles.field}>
                        <span>技能文件夹相对路径</span>
                        <input
                          value={workspaceSkillPath}
                          disabled={skillsBusy}
                          required
                          onChange={(event) => setWorkspaceSkillPath(event.target.value)}
                          placeholder="例如：工作/我的技能"
                        />
                        <small>文件夹内需包含 SKILL.md，也支持直接填写该文件路径。</small>
                      </label>
                      <Button type="submit" className={styles.primaryButton} disabled={skillsBusy}>
                        <WorkspaceIcon
                          name={skillAction === 'workspace' ? 'loader' : 'folder'}
                          size={16}
                          className={skillAction === 'workspace' ? styles.spinner : undefined}
                        />
                        {skillAction === 'workspace' ? '导入中…' : '导入'}
                      </Button>
                    </form>
                  </section>
                </div>
              </div>

              <section className={styles.skillImportCard} aria-labelledby="manual-skill-title">
                <header className={styles.skillManualHeader}>
                  <div className={styles.skillImportHeading}>
                    <span className={styles.skillImportIcon}>
                      <WorkspaceIcon name="file-plus" size={17} />
                    </span>
                    <div>
                      <h3 id="manual-skill-title">手动创建技能</h3>
                      <p>为可复用流程编写自己的 SKILL.md。</p>
                    </div>
                  </div>
                  <Button
                    variant="outlined"
                    aria-expanded={manualSkillFormOpen}
                    aria-controls="new-manual-skill-form"
                    onClick={() => setManualSkillFormOpen((visible) => !visible)}
                  >
                    <WorkspaceIcon name={manualSkillFormOpen ? 'chevron-up' : 'plus'} size={16} />
                    {manualSkillFormOpen ? '收起' : '创建技能'}
                  </Button>
                </header>
                {manualSkillFormOpen ? (
                  <form
                    id="new-manual-skill-form"
                    className={styles.skillManualForm}
                    onSubmit={(event) => {
                      event.preventDefault()
                      void createManualSkill()
                    }}
                  >
                    <div className={styles.skillFormGrid}>
                      <label className={styles.field}>
                        <span>技能名称</span>
                        <input
                          autoFocus
                          value={manualSkill.name}
                          disabled={skillsBusy}
                          required
                          maxLength={64}
                          pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
                          title="使用小写字母、数字和连字符"
                          onChange={(event) =>
                            setManualSkill((form) => ({ ...form, name: event.target.value }))
                          }
                          placeholder="例如：weekly-report"
                        />
                      </label>
                      <label className={styles.field}>
                        <span>技能描述</span>
                        <input
                          value={manualSkill.description}
                          disabled={skillsBusy}
                          required
                          maxLength={1024}
                          onChange={(event) =>
                            setManualSkill((form) => ({
                              ...form,
                              description: event.target.value,
                            }))
                          }
                          placeholder="说明何时使用这个技能"
                        />
                      </label>
                    </div>
                    <label className={styles.field}>
                      <span>技能指令</span>
                      <textarea
                        value={manualSkill.instructions}
                        disabled={skillsBusy}
                        required
                        rows={5}
                        onChange={(event) =>
                          setManualSkill((form) => ({ ...form, instructions: event.target.value }))
                        }
                        placeholder="描述 Agent 应遵循的步骤、输出格式和注意事项…"
                      />
                    </label>
                    <div className={styles.formFooter}>
                      <p>
                        <WorkspaceIcon name="info" size={15} />
                        名称使用小写字母、数字和连字符
                      </p>
                      <div>
                        <Button
                          variant="outlined"
                          disabled={skillsBusy}
                          onClick={() => setManualSkillFormOpen(false)}
                        >
                          取消
                        </Button>
                        <Button
                          type="submit"
                          className={styles.primaryButton}
                          disabled={skillsBusy}
                        >
                          <WorkspaceIcon
                            name={skillAction === 'manual' ? 'loader' : 'file-plus'}
                            size={16}
                            className={skillAction === 'manual' ? styles.spinner : undefined}
                          />
                          {skillAction === 'manual' ? '创建中…' : '创建技能'}
                        </Button>
                      </div>
                    </div>
                  </form>
                ) : null}
              </section>

              <section className={styles.skillLibrary} aria-labelledby="installed-skills-title">
                <header className={styles.groupHeader}>
                  <div className={styles.groupName}>
                    <WorkspaceIcon name="book-open" size={17} />
                    <h3 id="installed-skills-title">已安装技能</h3>
                  </div>
                  <span className={styles.countBadge}>{skills.length} 个技能</span>
                </header>
                {loadingSkills ? (
                  <div className={styles.loadingCard} role="status">
                    <WorkspaceIcon name="loader" size={22} className={styles.spinner} />
                    正在读取技能库…
                  </div>
                ) : skillsError ? (
                  <div className={styles.errorCard} role="alert">
                    <span className={styles.stateIcon}>
                      <WorkspaceIcon name="warning" size={22} />
                    </span>
                    <div>
                      <strong>无法读取技能库</strong>
                      <p>{skillsError}</p>
                    </div>
                    <button
                      type="button"
                      className={styles.secondaryButton}
                      onClick={refreshSkillsWithToast}
                    >
                      <WorkspaceIcon name="refresh" size={16} />
                      重试
                    </button>
                  </div>
                ) : skills.length === 0 ? (
                  <div className={styles.emptyCard}>
                    <span className={styles.emptyIcon}>
                      <WorkspaceIcon name="book-open" size={25} />
                    </span>
                    <h3>还没有安装技能</h3>
                    <p>从 GitHub、本地 ZIP 或工作区导入，也可以手动创建第一个技能。</p>
                  </div>
                ) : (
                  <div className={styles.skillList}>
                    {skills.map((skill) => {
                      const pending = skillActionName === skill.name
                      return (
                        <article key={skill.name} className={styles.skillCard}>
                          <header className={styles.skillCardHeader}>
                            <div className={styles.skillIdentity}>
                              <span className={styles.skillCardIcon}>
                                <WorkspaceIcon name="file" size={18} />
                              </span>
                              <div className={styles.skillHeading}>
                                <div className={styles.skillTitleRow}>
                                  <h4>{skill.name}</h4>
                                  <span className={styles.sourceBadge} title={skill.sourceUrl}>
                                    {skillSourceLabels[skill.source]}
                                  </span>
                                </div>
                                <p title={skill.description}>{skill.description}</p>
                              </div>
                            </div>
                            <div className={styles.skillActions}>
                              <div className={styles.skillToggleControl}>
                                <span className={styles.skillState}>
                                  {pending && skillAction !== 'view'
                                    ? '处理中…'
                                    : skill.enabled
                                      ? '已启用'
                                      : '已停用'}
                                </span>
                                <button
                                  type="button"
                                  role="switch"
                                  aria-checked={skill.enabled}
                                  aria-label={`${skill.enabled ? '停用' : '启用'}技能 ${skill.name}`}
                                  title={skill.enabled ? '点击停用技能' : '点击启用技能'}
                                  className={`${styles.skillSwitch}${
                                    skill.enabled ? ` ${styles.switchEnabled}` : ''
                                  }`}
                                  disabled={skillsBusy}
                                  onClick={() => void toggleSkill(skill)}
                                >
                                  <span />
                                </button>
                              </div>
                              <button
                                type="button"
                                className={styles.secondaryButton}
                                disabled={skillsBusy}
                                onClick={() => void viewSkill(skill)}
                              >
                                <WorkspaceIcon
                                  name={pending && skillAction === 'view' ? 'loader' : 'eye'}
                                  size={15}
                                  className={
                                    pending && skillAction === 'view' ? styles.spinner : undefined
                                  }
                                />
                                查看 SKILL.md
                              </button>
                              <button
                                type="button"
                                className={`${styles.iconButton} ${styles.dangerIcon}`}
                                aria-label={`删除技能 ${skill.name}`}
                                title={`删除技能 ${skill.name}`}
                                disabled={skillsBusy}
                                onClick={() => setSkillDeletionTarget(skill)}
                              >
                                <WorkspaceIcon
                                  name={pending && skillAction === 'delete' ? 'loader' : 'trash'}
                                  size={16}
                                  className={
                                    pending && skillAction === 'delete' ? styles.spinner : undefined
                                  }
                                />
                              </button>
                            </div>
                          </header>
                        </article>
                      )
                    })}
                  </div>
                )}
              </section>
            </div>
)
