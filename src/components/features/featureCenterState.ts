import { create } from 'zustand'
import { closeAppPage, openAppPage } from '../navigation/appPageState.js'

export type FeatureId = 'planner' | 'flashcards' | 'voice' | 'meeting' | 'ocr' | 'rss'

type FeatureCenterState = {
  open: boolean
  initial: FeatureId | null
}

export const useFeatureCenter = create<FeatureCenterState>(() => ({
  open: false,
  initial: null,
}))

export const openFeatureCenter = (initial: FeatureId | null = null) => {
  useFeatureCenter.setState({ open: true, initial })
  openAppPage('features')
}

export const closeFeatureCenter = () => {
  useFeatureCenter.setState({ open: false, initial: null })
  closeAppPage()
}
