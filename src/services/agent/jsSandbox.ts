/**
 * AI 代码执行沙箱：QuickJS 编译到 WebAssembly，在独立解释器里跑不可信脚本。
 *
 * 为什么不用 Web Worker：Worker 与应用同源，能读 localStorage/IndexedDB、能发网络请求，
 * 对 AI 生成的代码不构成隔离。QuickJS 没有 DOM、没有网络、没有文件系统，
 * 且能设硬性内存上限与中断式超时（业界通行做法：Bruno 等已从 Node vm 迁到 QuickJS-WASM）。
 *
 * 引擎体积约 2.3MB，用动态 import 懒加载：只有真正调用 run_js 时才拉取。
 */
import { throwIfAborted } from '../../utils/abort.js'

const TIMEOUT_MS = 3_000
const MEMORY_LIMIT_BYTES = 32 * 1024 * 1024
const STACK_LIMIT_BYTES = 1024 * 1024
const MAX_CODE_CHARS = 100_000
const MAX_LOG_LINES = 100
const MAX_LOG_LINE_CHARS = 2_000
const MAX_LOG_TOTAL_CHARS = 10_000
const MAX_RESULT_CHARS = 12_000

export type JsRunSuccess = {
  ok: true
  value: string
  logs: string[]
  ms: number
}

export type JsRunFailure = {
  ok: false
  error: string
  logs: string[]
  ms: number
}

let enginePromise: Promise<{
  module: import('quickjs-emscripten-core').QuickJSWASMModule
  interruptAfter: typeof import('quickjs-emscripten-core').shouldInterruptAfterDeadline
}> | null = null

/**
 * 只加载 release-sync 单一变体：官方入口会同时打进 4 个变体（约 3.4MB），
 * 单变体 + 独立 wasm 更小，且仍然默认懒加载。
 */
const loadEngine = () =>
  (enginePromise ??= (async () => {
    const [core, variantModule] = await Promise.all([
      import('quickjs-emscripten-core'),
      import('@jitl/quickjs-wasmfile-release-sync'),
    ])
    // 变体包的 default 导出是 QuickJSSyncVariant；pnpm 的 ESM/CJS 互操作让类型退化成模块命名空间，这里显式收窄。
    const variant = variantModule as unknown as {
      default: import('quickjs-emscripten-core').QuickJSSyncVariant
    }
    return {
      module: await core.newQuickJSWASMModuleFromVariant(variant.default),
      interruptAfter: core.shouldInterruptAfterDeadline,
    }
  })()).catch((error) => {
    // 加载失败不能缓存成永久拒绝，否则之后每次 run_js 都直接失败。
    enginePromise = null
    throw error
  })

const describe = (value: unknown): string => {
  if (typeof value === 'string') {
    return value
  }
  if (value instanceof Error) {
    return `${value.name}: ${value.message}`
  }
  try {
    const json = JSON.stringify(value)
    if (json !== undefined) {
      return json
    }
  } catch {
    // 循环引用等无法序列化时退回 String()
  }
  return String(value)
}

/** 在 QuickJS 沙箱里执行一段 JS，返回序列化结果与控制台输出。 */
export const runJavaScript = async (
  code: string,
  signal?: AbortSignal
): Promise<JsRunSuccess | JsRunFailure> => {
  if (!code.trim()) {
    throw new Error('缺少要执行的代码')
  }
  if (code.length > MAX_CODE_CHARS) {
    throw new Error(`代码过长（上限 ${MAX_CODE_CHARS} 字符）`)
  }
  const mod = await loadEngine()
  throwIfAborted(signal ?? new AbortController().signal)

  const started = Date.now()
  const logs: string[] = []
  let loggedChars = 0
  const engine = mod.module
  const runtime = engine.newRuntime()
  runtime.setMemoryLimit(MEMORY_LIMIT_BYTES)
  runtime.setMaxStackSize(STACK_LIMIT_BYTES)
  runtime.setInterruptHandler(mod.interruptAfter(Date.now() + TIMEOUT_MS))

  const vm = runtime.newContext()
  const failure = (error: string): JsRunFailure => ({
    ok: false,
    error,
    logs,
    ms: Date.now() - started,
  })

  try {
    const logFn = vm.newFunction(
      '__log',
      (...handles: import('quickjs-emscripten-core').QuickJSHandle[]) => {
        if (logs.length >= MAX_LOG_LINES || loggedChars >= MAX_LOG_TOTAL_CHARS) {
          return
        }
        const parts = handles.map((handle) => {
          try {
            return describe(vm.dump(handle))
          } catch {
            return '[无法序列化]'
          }
        })
        const limit = Math.min(MAX_LOG_LINE_CHARS, MAX_LOG_TOTAL_CHARS - loggedChars)
        const line = parts.join(' ').slice(0, limit)
        if (!line) {
          return
        }
        logs.push(line)
        loggedChars += line.length
      }
    )
    vm.setProp(vm.global, '__log', logFn)
    logFn.dispose()
    const consoleCode = vm.evalCode(
      'globalThis.console = { log: __log, info: __log, warn: __log, error: __log, debug: __log }'
    )
    if (consoleCode.error) {
      const message = describe(vm.dump(consoleCode.error))
      consoleCode.error.dispose()
      return failure(`沙箱初始化失败：${message}`)
    }
    consoleCode.value.dispose()

    const codeHandle = vm.newString(code)
    vm.setProp(vm.global, '__code', codeHandle)
    codeHandle.dispose()
    const maxHandle = vm.newNumber(MAX_RESULT_CHARS)
    vm.setProp(vm.global, '__max', maxHandle)
    maxHandle.dispose()

    // 在沙箱内完成取值与截断：若在宿主侧 dump 一个巨大的对象/字符串，
    // 会先把整份数据复制进宿主内存，32MB 沙箱上限就失去意义。
    const result = vm.evalCode(`(() => {
      const value = (0, eval)(__code)
      let out
      try {
        out = typeof value === 'string' ? value : JSON.stringify(value)
      } catch (error) {
        out = String(value)
      }
      return (out === undefined ? 'undefined' : out).slice(0, __max)
    })()`)
    if (result.error) {
      const message = describe(vm.dump(result.error))
      result.error.dispose()
      return failure(message)
    }
    let value: string
    try {
      value = vm.getString(result.value).slice(0, MAX_RESULT_CHARS)
    } finally {
      result.value.dispose()
    }
    return { ok: true, value, logs, ms: Date.now() - started }
  } catch (error) {
    return failure(error instanceof Error ? error.message : String(error))
  } finally {
    vm.dispose()
    runtime.dispose()
  }
}
