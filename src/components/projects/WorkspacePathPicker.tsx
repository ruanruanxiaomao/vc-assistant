import { useCallback, useEffect, useState } from 'react'
import clsx from 'clsx'
import { listWorkspaceFiles, type FileEntry } from '../../services/agent/tools.js'
import { Button } from '../base/Button.js'
import { IconFolderOutline16 } from '../base/icons.js'
import styles from './WorkspacePathPicker.module.css'

const HIDDEN_ROOT_ENTRIES = new Set(['system-files', 'phone-files', 'skills'])
const textOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

/** 从应用知识库浏览并选择项目关联资料（文件或目录），避免手动输入路径。 */
export const WorkspacePathPicker = ({
  selected,
  onAdd,
  disabled = false,
}: {
  selected: string[]
  onAdd: (path: string) => void
  disabled?: boolean
}) => {
  const [path, setPath] = useState('')
  const [entries, setEntries] = useState<FileEntry[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async (nextPath: string) => {
    setLoading(true)
    setError('')
    try {
      const result = await listWorkspaceFiles(nextPath)
      const visible = result.entries
        .filter((entry) => nextPath !== '' || !HIDDEN_ROOT_ENTRIES.has(entry.path))
        .sort((left, right) =>
          left.type === right.type
            ? left.name.localeCompare(right.name, 'zh-CN')
            : left.type === 'directory'
              ? -1
              : 1
        )
      setEntries(visible)
      setPath(nextPath)
    } catch (caught) {
      setError(textOf(caught))
      setEntries([])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load('')
  }, [load])

  const parentPath = path ? path.split('/').slice(0, -1).join('/') : ''

  return (
    <div className={styles.picker}>
      <div className={styles.bar}>
        <Button
          size="s"
          variant="outlined"
          disabled={!path || loading}
          onClick={() => void load(parentPath)}
        >
          上一级
        </Button>
        <code className={styles.path} title={path ? `/${path}` : '知识库根目录'}>
          {path ? `/${path}` : '知识库根目录'}
        </code>
        {path ? (
          <Button
            size="s"
            variant="outlined"
            disabled={disabled || loading || selected.includes(path)}
            onClick={() => onAdd(path)}
          >
            {selected.includes(path) ? '已关联' : '关联当前目录'}
          </Button>
        ) : null}
      </div>

      {loading ? (
        <div className={styles.state}>正在读取知识库…</div>
      ) : error ? (
        <div className={styles.error} role="alert">
          {error}
        </div>
      ) : entries.length === 0 ? (
        <div className={styles.state}>这个目录还没有文件。</div>
      ) : (
        <div className={styles.list}>
          {entries.map((entry) => {
            const included = selected.includes(entry.path)
            if (entry.type === 'directory') {
              return (
                <div key={entry.path} className={styles.row}>
                  <button
                    type="button"
                    className={styles.main}
                    title={`打开 ${entry.path}`}
                    disabled={loading}
                    onClick={() => void load(entry.path)}
                  >
                    <IconFolderOutline16 />
                    <span>{entry.name}</span>
                  </button>
                  <Button
                    size="s"
                    variant="outlined"
                    disabled={disabled || included}
                    onClick={() => onAdd(entry.path)}
                  >
                    {included ? '已关联' : '关联目录'}
                  </Button>
                </div>
              )
            }
            return (
              <div key={entry.path} className={styles.row}>
                <span className={clsx(styles.main, styles.file)} title={entry.path}>
                  {entry.name}
                </span>
                <Button
                  size="s"
                  variant="outlined"
                  disabled={disabled || included}
                  onClick={() => onAdd(entry.path)}
                >
                  {included ? '已关联' : '关联'}
                </Button>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
