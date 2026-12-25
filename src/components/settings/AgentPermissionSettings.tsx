import {
  setCapabilityProfile,
  setToolPolicyOverrides,
  useSettings,
  type CapabilityProfile,
  type ToolPolicy,
  type ToolPolicyOverrides,
} from '../../services/settings.js'
import { Button } from '../base/Button.js'
import shared from './SettingsShared.module.css'
import styles from './AgentPermissionSettings.module.css'

const PROFILES: Array<{ value: CapabilityProfile; label: string; description: string }> = [
  {
    value: 'readonly',
    label: '只读学习',
    description:
      '可搜索、读网页、读工作区/挂载文件、检索记忆与笔记、同步 KY 资料/闪卡；禁止其他写入、删除、浏览器操控与设备操作。',
  },
  {
    value: 'workspace',
    label: '工作区创作（默认）',
    description:
      '在只读基础上开放应用内工作区读写、文档生成、侧边栏浏览器与本地预览；写入/删除仍可逐次确认。',
  },
  {
    value: 'full',
    label: '完整权限',
    description:
      '在以上基础上开放手机文件、设备信息、Shizuku 白名单命令与无障碍自动化；仍受原生安全红线约束。',
  },
]

const POLICY_TOOLS: Array<{ name: string; label: string; hint: string }> = [
  { name: 'write_file', label: '写入工作区文件', hint: '创建或覆盖工作区文件' },
  { name: 'delete_file', label: '删除工作区文件', hint: '删除工作区文件或目录' },
  { name: 'generate_pdf', label: '生成 PDF', hint: '在工作区生成 PDF' },
  { name: 'generate_document', label: '生成文档', hint: 'DOCX / XLSX / PPTX / EPUB 等' },
  { name: 'import_ky_bundle', label: '导入 KY 数据', hint: '写入学习笔记与闪卡（只读档位允许）' },
  { name: 'save_reading', label: '保存稍后读', hint: '写入 reading/ 并投递到 KY' },
  { name: 'send_file_to_ky', label: '投递文件到 KY', hint: '发送工作区 JSON/文档到 KY 并实时导入' },
  { name: 'publish_ky_reader', label: '构建 KY 精读', hint: '校验双语精读并落盘投递到 KY' },
  { name: 'publish_ky_json', label: '构建 KY JSON', hint: '校验结构化 JSON 并投递到指定模块' },
  { name: 'add_mcp_server', label: '添加 MCP 服务器', hint: '保存并连接远程 MCP 服务' },
  { name: 'create_scheduled_task', label: '创建定时任务', hint: '创建提醒或定时 Agent 任务' },
  { name: 'forget_memory', label: '删除长期记忆', hint: '永久删除一条长期记忆' },
  { name: 'phone_import_file', label: '导入手机文件', hint: '复制手机文件到工作区' },
  { name: 'phone_write_file', label: '写入手机文件', hint: '修改共享存储中的文件' },
  { name: 'phone_delete_path', label: '删除手机文件', hint: '移入应用回收站' },
  { name: 'run_shell_command', label: '系统命令（Shizuku）', hint: '始终受原生命令白名单约束' },
  { name: 'tap_ui_node', label: '无障碍点击', hint: '点击界面元素或文字' },
  { name: 'tap_screen', label: '坐标点击屏幕', hint: '按截图坐标点击界面' },
  { name: 'input_ui_text', label: '无障碍输入', hint: '向输入框输入文字' },
  { name: 'type_text', label: '键盘输入', hint: '向当前焦点输入文字' },
]

export const AgentPermissionSettings = () => {
  const profile = useSettings((state) => state.capabilityProfile)
  const overrides = useSettings((state) => state.toolPolicyOverrides)

  const updateOverride = (toolName: string, value: ToolPolicy | '') => {
    const next = Object.fromEntries(
      Object.entries(overrides).filter(([name]) => name !== toolName)
    ) as ToolPolicyOverrides
    if (value) {
      next[toolName] = value
    }
    setToolPolicyOverrides(next)
  }

  return (
    <section className={shared.card} aria-labelledby="agent-permissions-title">
      <header className={shared.header}>
        <div>
          <h2 id="agent-permissions-title">能力模式与工具策略</h2>
          <p>
            能力模式是硬上限；单工具策略只调整确认方式。原生白名单、敏感界面拦截与审计日志始终不可绕过。
          </p>
        </div>
      </header>

      <div className={styles.profileList} role="radiogroup" aria-label="AI 能力模式">
        {PROFILES.map((option) => (
          <label
            key={option.value}
            className={styles.profileOption}
            data-active={profile === option.value}
          >
            <input
              type="radio"
              name="capability-profile"
              value={option.value}
              checked={profile === option.value}
              onChange={() => setCapabilityProfile(option.value)}
            />
            <span className={styles.profileText}>
              <strong>{option.label}</strong>
              <span>{option.description}</span>
            </span>
          </label>
        ))}
      </div>

      <div className={shared.block}>
        <div className={shared.blockHeading}>
          <div>
            <h3>单工具例外策略</h3>
            <p>未配置时沿用原有确认行为；能力档位不允许的工具即使设为“自动放行”也不会执行。</p>
          </div>
          {Object.keys(overrides).length > 0 ? (
            <Button variant="outlined" size="s" onClick={() => setToolPolicyOverrides({})}>
              清除全部例外
            </Button>
          ) : null}
        </div>
        <div className={styles.policyList}>
          {POLICY_TOOLS.map((tool) => (
            <label key={tool.name} className={styles.policyRow}>
              <span className={styles.policyText}>
                <strong>{tool.label}</strong>
                <span>{tool.hint}</span>
              </span>
              <select
                value={overrides[tool.name] ?? ''}
                aria-label={`${tool.label}策略`}
                onChange={(event) =>
                  updateOverride(tool.name, event.target.value as ToolPolicy | '')
                }
              >
                <option value="">跟随原有确认</option>
                <option value="auto">自动放行</option>
                <option value="ask">每次确认</option>
                <option value="deny">禁止</option>
              </select>
            </label>
          ))}
        </div>
      </div>
    </section>
  )
}
