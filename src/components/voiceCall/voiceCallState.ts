import { create } from 'zustand'

export const useVoiceCall = create(() => ({ open: false }))

export const openVoiceCall = () => useVoiceCall.setState({ open: true })
export const closeVoiceCall = () => useVoiceCall.setState({ open: false })
