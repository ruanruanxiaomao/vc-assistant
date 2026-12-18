import { Capacitor, registerPlugin } from '@capacitor/core'
import { dataUrlToFile } from '../../utils/dataUrlFile.js'

type CameraCapturePlugin = {
  takePhoto(): Promise<{ cancelled?: boolean; dataUrl?: string; name?: string }>
}

const CameraCapture = registerPlugin<CameraCapturePlugin>('CameraCapture')

export const isCameraCaptureAvailable = () =>
  Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('CameraCapture')

/** 打开系统相机；用户取消时返回 null，拍到的照片压成 2048px 内的 JPEG File。 */
export const takePhotoFile = async (): Promise<File | null> => {
  const result = await CameraCapture.takePhoto()
  if (result.cancelled || !result.dataUrl || !result.name) {
    return null
  }
  return dataUrlToFile(result.dataUrl, result.name)
}
