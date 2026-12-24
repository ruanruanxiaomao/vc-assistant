import {
  listReferenceRecords,
  putReferenceRecord,
  deleteReferenceRecord,
} from '../chat/db.js'
import {
  mergeReference,
  paperToReference,
  type LibraryPaper,
  type ReferenceEntry,
} from './library.js'

export const loadReferences = (): Promise<ReferenceEntry[]> => listReferenceRecords()

/** 收入论文：同 DOI 或同去重键视为同一篇，合并缺失字段而非新增重复条目。 */
export const savePaperReference = async (paper: LibraryPaper): Promise<ReferenceEntry> => {
  const incoming = paperToReference(paper)
  const all = await listReferenceRecords()
  const existing = all.find(
    (ref) => ref.id === incoming.id || (incoming.doi !== undefined && ref.doi === incoming.doi)
  )
  const next = existing ? mergeReference(existing, incoming) : incoming
  await putReferenceRecord(next)
  return next
}

export const removeReference = (id: string): Promise<void> => deleteReferenceRecord(id)
