import { Component, type ReactNode } from 'react'
import { Button } from './Button.js'
import styles from './ErrorBoundary.module.css'

type Props = {
  children: ReactNode
  resetKey?: unknown
}

type State = {
  failed: boolean
}

/** 捕获子树渲染异常并展示可恢复的降级卡片，避免整页白屏。 */
export class ErrorBoundary extends Component<Props, State> {
  override state: State = { failed: false }

  static getDerivedStateFromError(): State {
    return { failed: true }
  }

  override componentDidUpdate(prevProps: Props) {
    if (this.state.failed && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ failed: false })
    }
  }

  override render() {
    if (!this.state.failed) {
      return this.props.children
    }
    return (
      <div className={styles.fallback} role="alert">
        <p className={styles.title}>页面内容加载出现异常</p>
        <p className={styles.hint}>其它区域不受影响，可重试或切换会话。</p>
        <Button variant="outlined" size="m" onClick={() => this.setState({ failed: false })}>
          重试
        </Button>
      </div>
    )
  }
}
