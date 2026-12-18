import { create } from 'zustand'
import { closeAppPage, openAppPage } from '../navigation/appPageState.js'

export const useFeatureCenter = create(() => ({
  open: false,
}))

export const openFeatureCenter = () => {
  useFeatureCenter.setState({ open: true })
  openAppPage('features')
}

export const closeFeatureCenter = () => {
  useFeatureCenter.setState({ open: false })
  closeAppPage()
}
