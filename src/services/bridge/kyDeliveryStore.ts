import { create } from 'zustand'
import { kyClientOnline, onKyDeliveryReceipt, type KyDeliveryReceipt } from './localAiServer.js'
import { onKyFileDelivered } from './kyDeliveryProtocol.js'

export type KyPathDelivery = {
  inboxId?: string
  title: string
  targetModule?: string
  sentAt: number
  receipt?: KyDeliveryReceipt
}

const STORAGE_KEY = 'vc_ky_path_deliveries_v1'
const MAX_DELIVERIES = 120

const loadDeliveries = (): Record<string, KyPathDelivery> => {
  try {
    if (typeof localStorage === 'undefined') {
      return {}
    }
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') as unknown
    return raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Record<string, KyPathDelivery>)
      : {}
  } catch {
    return {}
  }
}

const saveDeliveries = (deliveries: Record<string, KyPathDelivery>): void => {
  try {
    if (typeof localStorage === 'undefined') {
      return
    }
    const entries = Object.entries(deliveries)
      .sort((a, b) => b[1].sentAt - a[1].sentAt)
      .slice(0, MAX_DELIVERIES)
    localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)))
  } catch {
    // 存储空间不足或隐私模式下不阻塞投递流程。
  }
}

type KyDeliveryBridgeState = {
  kyOnline: boolean
  onlineKnown: boolean
  receipts: Record<string, KyDeliveryReceipt>
  latestByTitle: Record<string, KyDeliveryReceipt>
  deliveries: Record<string, KyPathDelivery>
  recordReceipt: (receipt: KyDeliveryReceipt) => void
  recordDelivery: (path: string, entry: KyPathDelivery) => void
}

const matchDeliveryPath = (
  deliveries: Record<string, KyPathDelivery>,
  receipt: KyDeliveryReceipt
): string | undefined => {
  const ts = receipt.ts ?? Date.now()
  const found = Object.entries(deliveries).find(([, entry]) => {
    if (entry.inboxId && entry.inboxId === receipt.id) {
      return true
    }
    return Boolean(
      entry.title && receipt.title && entry.title === receipt.title && ts >= entry.sentAt - 5_000
    )
  })
  return found?.[0]
}

export const useKyDeliveryStore = create<KyDeliveryBridgeState>((set) => ({
  kyOnline: false,
  onlineKnown: false,
  receipts: {},
  latestByTitle: {},
  deliveries: loadDeliveries(),
  recordReceipt: (receipt) =>
    set((state) => {
      const path = matchDeliveryPath(state.deliveries, receipt)
      const deliveries = path
        ? { ...state.deliveries, [path]: { ...state.deliveries[path], receipt } }
        : state.deliveries
      if (path) {
        saveDeliveries(deliveries)
      }
      return {
        receipts: receipt.id ? { ...state.receipts, [receipt.id]: receipt } : state.receipts,
        latestByTitle: receipt.title
          ? { ...state.latestByTitle, [receipt.title]: receipt }
          : state.latestByTitle,
        deliveries,
      }
    }),
  recordDelivery: (path, entry) =>
    set((state) => {
      const deliveries = { ...state.deliveries, [path]: entry }
      saveDeliveries(deliveries)
      return { deliveries }
    }),
}))

onKyFileDelivered(({ path, title, targetModule, inboxId }) => {
  useKyDeliveryStore.getState().recordDelivery(path, {
    ...(inboxId ? { inboxId } : {}),
    title,
    ...(targetModule ? { targetModule } : {}),
    sentAt: Date.now(),
  })
})

export const refreshKyOnline = async (): Promise<boolean> => {
  try {
    const online = await kyClientOnline()
    useKyDeliveryStore.setState({ kyOnline: online, onlineKnown: true })
    return online
  } catch {
    return false
  }
}

let started = false

/** 全局只挂载一次的回执监听与轻量在线轮询（页面可见时 10s 一次，切回前台立即刷新）。 */
export const startKyDeliveryMonitor = (): void => {
  if (started) {
    return
  }
  started = true
  void onKyDeliveryReceipt((receipt) => {
    useKyDeliveryStore.getState().recordReceipt(receipt)
    void refreshKyOnline()
  })
  void refreshKyOnline()
  window.setInterval(() => {
    if (document.visibilityState !== 'hidden') {
      void refreshKyOnline()
    }
  }, 10_000)
  window.addEventListener('focus', () => void refreshKyOnline())
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      void refreshKyOnline()
    }
  })
}
