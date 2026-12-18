import { create } from 'zustand'

export type ClawdMode = 'idle' | 'thinking' | 'writing' | 'speaking' | 'celebrating'

type ClawdState = {
  mode: ClawdMode
  courier: { id: number; x: number; y: number } | null
  setMode: (mode: ClawdMode) => void
  launchCourier: (x: number, y: number) => void
  clearCourier: () => void
}

let courierId = 0

export const useClawd = create<ClawdState>((set) => ({
  mode: 'idle',
  courier: null,
  setMode: (mode) => set({ mode }),
  launchCourier: (x, y) => set({ courier: { id: ++courierId, x, y } }),
  clearCourier: () => set({ courier: null }),
}))
