import { execShellCommand, tokenizeShellCommand } from '../../systemAccess/shell.js'
import { recordShellAudit } from '../../systemAccess/shellAudit.js'
import {
  captureScreenImage,
  describeScreenImage,
  inputFocusedText,
  inputUiText,
  launchApp,
  pressKey,
  restoreClipboardText,
  setClipboardText,
  scrollUiNode,
  SensitiveBlockedError,
  setAutomationOverlay,
  snapshotScreen,
  swipeScreenCoordinates,
  tapScreenCoordinates,
  tapUiNode,
  tapUiText,
} from '../../systemAccess/automation.js'
import { recordAutomationAudit } from '../../systemAccess/automationAudit.js'
import type { ToolExecution } from '../toolRuntime.js'
import {
  requireAutomationAccess,
  canAttachImageToModel,
  parseUiIndex,
  parseNormalizedCoordinate,
  requireShellAccess,
} from '../toolRuntime.js'

export const runAutomationTools = async (
  execution: ToolExecution
): Promise<string | undefined> => {
  const { name, args, context, signal, approvePhoneChange, checkAutomationStopped, handleSensitiveBlock } = execution
  switch (name) {
    case 'run_shell_command': {
      requireShellAccess()
      const command = args.command.trim()
      const argv = tokenizeShellCommand(command)
      await approvePhoneChange(
        argv[0],
        'update',
        `将通过 Shizuku 执行系统命令：${command}`,
        '用户拒绝执行该命令，命令未运行'
      )
      const requestedTimeout = Number(args.timeoutMs)
      const timeoutMs =
        Number.isFinite(requestedTimeout) && requestedTimeout > 0 ? requestedTimeout : undefined
      const result = await execShellCommand(argv, timeoutMs)
      recordShellAudit(command, result)
      return JSON.stringify(result)
    }
    case 'get_screen_snapshot': {
      requireAutomationAccess()
      const result = await snapshotScreen()
      if (result.sensitiveScreen) {
        recordAutomationAudit('get_screen_snapshot', result.packageName || '(unknown)', 'sensitive')
        return JSON.stringify({
          ...result,
          messageForUser:
            '当前是敏感（资金/凭据）界面：不要继续自动点击或输入，请提醒用户亲自操作，完成后由用户告知你，你再重新读取快照确认结果。',
        })
      }
      if (result.nodeCount < 10) {
        return JSON.stringify({
          ...result,
          hint: '当前界面节点很少（纯图片/WebView 页面或微信等不暴露节点树的应用居多），可用 see_screen 看带坐标网格的截图，再用 tap_screen/swipe_screen 按坐标操作、type_text 输入。',
        })
      }
      return JSON.stringify(result)
    }
    case 'tap_ui_node': {
      requireAutomationAccess()
      const index = parseUiIndex(args.index)
      const label = args.label?.trim() ?? ''
      const stoppedNode = await checkAutomationStopped('tap_ui_node', label || `#${index}`)
      if (stoppedNode) {
        return stoppedNode
      }
      await setAutomationOverlay(label ? `AI：点击「${label}」` : `AI：点击元素 #${index}`)
      try {
        const result = await tapUiNode(index, label || undefined)
        recordAutomationAudit('tap_ui_node', label || `#${index}`, 'done')
        return JSON.stringify(result)
      } catch (error) {
        return handleSensitiveBlock('tap_ui_node', label || `#${index}`, error)
      }
    }
    case 'tap_ui_text': {
      requireAutomationAccess()
      const text = args.text.trim()
      const stoppedText = await checkAutomationStopped('tap_ui_text', text)
      if (stoppedText) {
        return stoppedText
      }
      await setAutomationOverlay(`AI：点击「${text}」`)
      try {
        const result = await tapUiText(text)
        recordAutomationAudit('tap_ui_text', text, 'done')
        return JSON.stringify(result)
      } catch (error) {
        return handleSensitiveBlock('tap_ui_text', text, error)
      }
    }
    case 'input_ui_text': {
      requireAutomationAccess()
      const index = parseUiIndex(args.index)
      const label = args.label?.trim() ?? ''
      const stoppedinputuitext = await checkAutomationStopped('input_ui_text', label || `#${index}`)
      if (stoppedinputuitext) {
        return stoppedinputuitext
      }
      await setAutomationOverlay('AI：输入文字')
      try {
        const result = await inputUiText(index, args.text, label || undefined)
        recordAutomationAudit('input_ui_text', label || `#${index}`, 'done')
        return JSON.stringify(result)
      } catch (error) {
        return handleSensitiveBlock('input_ui_text', label || `#${index}`, error)
      }
    }
    case 'scroll_ui_node': {
      requireAutomationAccess()
      const index = parseUiIndex(args.index)
      const label = args.label?.trim() ?? ''
      const forward = args.forward === 'true'
      const stoppedscrolluinode = await checkAutomationStopped(
        'scroll_ui_node',
        label || `#${index}`
      )
      if (stoppedscrolluinode) {
        return stoppedscrolluinode
      }
      await setAutomationOverlay(forward ? 'AI：向下滚动' : 'AI：向上滚动')
      try {
        const result = await scrollUiNode(index, forward, label || undefined)
        recordAutomationAudit('scroll_ui_node', label || `#${index}`, 'done')
        return JSON.stringify(result)
      } catch (error) {
        return handleSensitiveBlock('scroll_ui_node', label || `#${index}`, error)
      }
    }
    case 'tap_screen': {
      requireAutomationAccess()
      const x = parseNormalizedCoordinate(args.x, 'x')
      const y = parseNormalizedCoordinate(args.y, 'y')
      const label = args.label?.trim() ?? ''
      const target = label || `坐标(${x},${y})`
      const stoppedTapScreen = await checkAutomationStopped('tap_screen', target)
      if (stoppedTapScreen) {
        return stoppedTapScreen
      }
      await setAutomationOverlay(`AI：看图点按 ${target}`)
      try {
        const result = await tapScreenCoordinates(x, y)
        recordAutomationAudit('tap_screen', target, 'done')
        return JSON.stringify(result)
      } catch (error) {
        return handleSensitiveBlock('tap_screen', target, error)
      }
    }
    case 'swipe_screen': {
      requireAutomationAccess()
      const x1 = parseNormalizedCoordinate(args.x1, 'x1')
      const y1 = parseNormalizedCoordinate(args.y1, 'y1')
      const x2 = parseNormalizedCoordinate(args.x2, 'x2')
      const y2 = parseNormalizedCoordinate(args.y2, 'y2')
      const target = `(${x1},${y1})→(${x2},${y2})`
      const stoppedSwipeScreen = await checkAutomationStopped('swipe_screen', target)
      if (stoppedSwipeScreen) {
        return stoppedSwipeScreen
      }
      await setAutomationOverlay('AI：滑动屏幕')
      try {
        const result = await swipeScreenCoordinates(x1, y1, x2, y2)
        recordAutomationAudit('swipe_screen', target, 'done')
        return JSON.stringify(result)
      } catch (error) {
        return handleSensitiveBlock('swipe_screen', target, error)
      }
    }
    case 'type_text': {
      requireAutomationAccess()
      const text = args.text
      const target = text.slice(0, 20)
      const stoppedTypeText = await checkAutomationStopped('type_text', target)
      if (stoppedTypeText) {
        return stoppedTypeText
      }
      await setAutomationOverlay('AI：输入文字')
      try {
        await inputFocusedText(text)
        recordAutomationAudit('type_text', target, 'done')
        return JSON.stringify({ done: true, via: 'focused-node' })
      } catch (error) {
        if (error instanceof SensitiveBlockedError) {
          return handleSensitiveBlock('type_text', target, error)
        }
        // 节点树不可见的应用（微信等）聚焦节点也定位不到：先走剪贴板+粘贴键（中文原样可用，
        // 不依赖按键映射表），系统命令不可用或粘贴失败时再用 Shizuku input text 兜底（仅 ASCII 可靠）。
        try {
          await setClipboardText(text)
          const pasteResult = await execShellCommand(['input', 'keyevent', '279'], 10_000)
          recordShellAudit('input keyevent 279 (paste)', pasteResult)
          await restoreClipboardText().catch(() => undefined)
          if (pasteResult.exitCode === 0) {
            recordAutomationAudit('type_text', target, 'done')
            return JSON.stringify({
              done: true,
              via: 'clipboard-paste',
              verifyWith:
                '请立即用 see_screen 截图核对输入框里实际出现的文字是否与要输入的完全一致',
            })
          }
        } catch {
          // 剪贴板写入被拒或系统命令未开启：继续走 input text 兜底
        }
        try {
          const shellResult = await execShellCommand(['input', 'text', text], 10_000)
          recordShellAudit(`input text ${target}`, shellResult)
          if (shellResult.exitCode === 0) {
            recordAutomationAudit('type_text', target, 'done')
            return JSON.stringify({ done: true, via: 'shell-input' })
          }
        } catch {
          // 系统命令未开启或不可用：如实告知，不假装成功
        }
        recordAutomationAudit('type_text', target, 'failed')
        return JSON.stringify({
          done: false,
          messageForUser:
            '还没有输入进去：当前没有找到已聚焦的输入框，或剪贴板/粘贴键与系统命令兜底都失败了。请先点开输入框（节点页用 input_ui_text 的索引或无节点页用 tap_screen 坐标点输入框），等键盘弹起后再让我输入；如果该应用节点树完全不可见，请在设置里开启「系统命令」并授权 Shizuku。',
        })
      }
    }
    case 'press_key': {
      requireAutomationAccess()
      const key = args.key.trim()
      const stoppedpresskey = await checkAutomationStopped('press_key', key)
      if (stoppedpresskey) {
        return stoppedpresskey
      }
      await setAutomationOverlay(`AI：按${key}键`)
      try {
        const result = await pressKey(key)
        recordAutomationAudit('press_key', key, 'done')
        return JSON.stringify(result)
      } catch (error) {
        return handleSensitiveBlock('press_key', key, error)
      }
    }
    case 'launch_app': {
      requireAutomationAccess()
      const packageName = args.packageName.trim()
      const stoppedlaunchapp = await checkAutomationStopped('launch_app', packageName)
      if (stoppedlaunchapp) {
        return stoppedlaunchapp
      }
      await setAutomationOverlay(`AI：打开 ${packageName}`)
      try {
        const result = await launchApp(packageName)
        recordAutomationAudit(
          'launch_app',
          packageName,
          result.foregroundOk === false ? 'failed' : 'done'
        )
        if (result.foregroundOk === false) {
          return JSON.stringify({
            ...result,
            messageForUser:
              '没能把目标应用切到前台。请告诉用户手动打开该应用，或在设置里开启系统命令以便用 am start 兜底；不要重试或凭猜测继续操作界面。',
          })
        }
        if (result.sensitiveTarget) {
          return JSON.stringify({
            ...result,
            messageForUser:
              '已打开银行/支付类应用界面。资金操作必须由用户本人完成：不要继续自动点击或输入，请提醒用户亲自转账/付款（看清收款方与金额），完成后由用户告知你，你再读取结果确认。',
          })
        }
        return JSON.stringify(result)
      } catch (error) {
        return handleSensitiveBlock('launch_app', packageName, error)
      }
    }
    case 'see_screen': {
      requireAutomationAccess()
      await setAutomationOverlay('AI：正在看屏幕')
      const image = await captureScreenImage()
      if (image.sensitiveScreen) {
        recordAutomationAudit('see_screen', image.packageName || '(unknown)', 'sensitive')
      }
      // 普通界面且主模型能看图：原图直灌（与浏览器截图同一通道）；敏感界面仍走脱敏描述，不把原图发给模型。
      if (!image.sensitiveScreen && context.onModelImage && canAttachImageToModel()) {
        context.onModelImage(
          image.imageDataUrl,
          `设备屏幕截图（${image.packageName || '未知应用'}），图上已绘制 0..1000 归一化坐标网格。请直接看图描述界面，并给出要点击元素的归一化坐标。`
        )
        return JSON.stringify({
          packageName: image.packageName,
          sensitiveScreen: false,
          source: 'model-image',
          imageAttached: true,
          coordinateSpace:
            '截图已绘制 0..1000 归一化坐标网格（x 横轴、y 纵轴）；tap_screen/swipe_screen 的坐标必须取自刚才附上的这张最新截图，点完立刻重新截图核对。',
          width: image.width,
          height: image.height,
          hint: '截图原图已附在下一条消息里，直接看图判断后再用 tap_screen / type_text 操作；看不清的元素再补一次 see_screen。',
        })
      }
      try {
        const description = await describeScreenImage(image, signal)
        return JSON.stringify({
          packageName: image.packageName,
          sensitiveScreen: image.sensitiveScreen,
          ...(image.sensitiveReason ? { sensitiveReason: image.sensitiveReason } : {}),
          source: 'vision',
          coordinateSpace:
            '截图已绘制 0..1000 归一化坐标网格（x 横轴、y 纵轴）；description 中关键元素附有中心坐标。tap_screen/swipe_screen 的坐标必须取自这张最新截图，点完立刻重新截图或快照核对。',
          description,
          width: image.width,
          height: image.height,
        })
      } catch (error) {
        // 不自动降级本地 OCR：低质量识别会误导后续操作。失败原因与更换模型的指引如实返回。
        recordAutomationAudit('see_screen', image.packageName || '(unknown)', 'failed')
        return JSON.stringify({
          packageName: image.packageName,
          sensitiveScreen: image.sensitiveScreen,
          visionUnavailable: true,
          reason: error instanceof Error ? error.message : String(error),
          messageForUser:
            '当前模型无法识图（不支持图片输入、视觉识图未开启或调用失败），已停止且不会自动降级本地 OCR。请在设置 → 设备与权限 → 无障碍自动化中开启「视觉识图」并为识图模型选择一个支持视觉的模型档案（或切换顶部模型档案），再让我重新看屏幕。',
        })
      }
    }
    default:
      return undefined
  }
}
