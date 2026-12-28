import { createRoot } from 'react-dom/client'
import { App } from './app/App.js'
import { applyPlatformAttributes } from './app/platform.js'
import { setupTheme } from './app/theme.js'
import { ErrorBoundary } from './components/base/ErrorBoundary.js'
import { ensureKatex } from './services/markdown/katex.js'
import { hydrateSecrets } from './services/settings.js'
import { showToast } from './components/base/toastState.js'
import './app/theme.css'
import './app/global.css'

ensureKatex()
setupTheme()
applyPlatformAttributes()

const renderApp = () => {
  createRoot(document.getElementById('root') as HTMLElement).render(
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  )
}

// 首次渲染前先完成 Keystore 密钥水合，避免无 Key 提示弹窗、MCP 请求和连接器拿到空密钥。
void hydrateSecrets().then(renderApp, () => {
  showToast('密钥保险箱解密失败，本次未加载已保存密钥，原有数据未被覆盖')
  renderApp()
})
