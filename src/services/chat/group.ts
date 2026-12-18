import { createId } from '../../utils/id.js'

export type GroupParticipant = {
  id: string
  name: string
  /** 角色设定，作为该成员的系统提示词补充。 */
  role: string
  color: string
  /** 模型预设 id；留空表示跟随全局模型。 */
  modelId?: string
  /** 该成员使用的音色；留空表示跟随全局 TTS 音色。 */
  ttsVoice?: string
}

export type GroupConfig = {
  participants: GroupParticipant[]
  /** 每个用户问题最多发言多少位成员；不超过成员数，防止成本失控。 */
  maxTurns?: number
}

export const GROUP_PRESETS: GroupParticipant[] = [
  {
    id: 'planner',
    name: '规划者',
    role: '你负责拆解任务、明确步骤、约束和验收标准，先给出清晰的执行计划。',
    color: '#d97706',
  },
  {
    id: 'analyst',
    name: '分析者',
    role: '你负责核查事实、数据与风险，指出前一位发言可能遗漏或错误的地方。',
    color: '#2563eb',
  },
  {
    id: 'reviewer',
    name: '审核者',
    role: '你负责挑错和压力测试：找漏洞、反面例子和边界情况，并给出修正建议。',
    color: '#dc2626',
  },
  {
    id: 'writer',
    name: '执行者',
    role: '你负责综合前面所有人的意见，给出可直接执行的最终结论或成品。',
    color: '#059669',
  },
]

export const ALL_MEMBERS_NAME = '全体成员'

/** 从用户消息里找出被 @ 的成员；名字可含空格/标点，按长度倒序避免短名误匹配。 */
export const mentionedParticipant = (text: string, participants: GroupParticipant[]) => {
  const lower = text.toLocaleLowerCase()
  // @全体成员 表示广播，不能被同名角色当成单独指定。
  const sorted = [...participants]
    .filter((person) => person.name !== ALL_MEMBERS_NAME)
    .sort((a, b) => b.name.length - a.name.length)
  return sorted.find(
    (person) =>
      lower.includes(`@${person.name.toLocaleLowerCase()}`) ||
      lower.includes(`@${person.id.toLocaleLowerCase()}`)
  )
}

const ROLES_KEY = 'vc-assistant:group-roles'

/** 用户自定义角色列表；未配置时返回内置预设。 */
export const loadGroupRoles = (): GroupParticipant[] => {
  try {
    const parsed = JSON.parse(localStorage.getItem(ROLES_KEY) ?? 'null') as unknown
    if (!Array.isArray(parsed)) {
      return GROUP_PRESETS
    }
    const roles = parsed.flatMap((item): GroupParticipant[] => {
      if (!item || typeof item !== 'object') {
        return []
      }
      const record = item as Record<string, unknown>
      const name = String(record.name ?? '')
        .trim()
        .slice(0, 24)
      const role = String(record.role ?? '')
        .trim()
        .slice(0, 600)
      if (!name || !role) {
        return []
      }
      return [
        {
          id: typeof record.id === 'string' && record.id ? record.id : createId(),
          name,
          role,
          color:
            typeof record.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(record.color)
              ? record.color
              : '#6b7280',
          modelId:
            typeof record.modelId === 'string' && record.modelId ? record.modelId : undefined,
          ttsVoice:
            typeof record.ttsVoice === 'string' && record.ttsVoice
              ? record.ttsVoice.slice(0, 80)
              : undefined,
        },
      ]
    })
    return roles.length > 0 ? roles : GROUP_PRESETS
  } catch {
    return GROUP_PRESETS
  }
}

export const saveGroupRoles = (roles: GroupParticipant[]) => {
  try {
    localStorage.setItem(ROLES_KEY, JSON.stringify(roles.slice(0, 12)))
  } catch {
    // 存储不可用时仅保留本次会话内的角色。
  }
  return roles
}
