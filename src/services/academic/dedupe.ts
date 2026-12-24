/**
 * Adapted from @duskmoon/pi-academic-search src/dedupe.ts.
 *
 * MIT License
 *
 * Copyright (c) 2026 duskmoon314
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */

import type { PaperResult } from './types.js'

export function normalizeDoi(doi: string | undefined): string | null {
  if (!doi) {
    return null
  }
  const normalized = doi
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\/(?:dx\.)?doi\.org\//, '')
  return normalized || null
}

export function normalizeArxivId(id: string | undefined): string | null {
  if (!id) {
    return null
  }
  const normalized = id
    .trim()
    .toLowerCase()
    .replace(/^arxiv:/, '')
    .replace(/v\d+$/, '')
  return normalized || null
}

export function normalizeTitle(title: string | undefined): string | null {
  if (!title) {
    return null
  }
  return (
    title
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, '')
      .replace(/\s+/g, ' ')
      .trim() || null
  )
}

const lastSurname = (name: string) => {
  const parts = name.trim().split(/\s+/)
  return parts[parts.length - 1]?.toLowerCase() ?? ''
}

function hasAuthorOverlap(a: PaperResult, b: PaperResult): boolean {
  const surnamesA = new Set(a.authors.map(lastSurname).filter(Boolean))
  return b.authors.some((name) => {
    const surname = lastSurname(name)
    return surname && surnamesA.has(surname)
  })
}

export function deduplicatePapers(papers: PaperResult[]): PaperResult[] {
  const byDoi = new Map<string, PaperResult>()
  const byArxiv = new Map<string, PaperResult>()
  const byTitle = new Map<string, PaperResult>()
  const result: PaperResult[] = []

  for (const paper of papers) {
    const doiKey = normalizeDoi(paper.doi)
    const arxivKey = normalizeArxivId(paper.arxivId)
    const titleKey = normalizeTitle(paper.title)
    let existing: PaperResult | undefined

    if (doiKey) {
      existing = byDoi.get(doiKey)
    }
    if (!existing && arxivKey) {
      existing = byArxiv.get(arxivKey)
    }
    if (!existing && titleKey && titleKey.length >= 20) {
      const candidate = byTitle.get(titleKey)
      if (candidate) {
        const yearMatch =
          candidate.year !== undefined &&
          paper.year !== undefined &&
          candidate.year === paper.year
        if (yearMatch || hasAuthorOverlap(candidate, paper)) {
          existing = candidate
        }
      }
    }

    if (existing) {
      mergeInto(existing, paper)
      if (doiKey) {
        byDoi.set(doiKey, existing)
      }
      if (arxivKey) {
        byArxiv.set(arxivKey, existing)
      }
      if (titleKey) {
        byTitle.set(titleKey, existing)
      }
      continue
    }

    result.push(paper)
    if (doiKey) {
      byDoi.set(doiKey, paper)
    }
    if (arxivKey) {
      byArxiv.set(arxivKey, paper)
    }
    if (titleKey) {
      byTitle.set(titleKey, paper)
    }
  }

  return result
}

function mergeInto(existing: PaperResult, incoming: PaperResult): void {
  for (const src of incoming.sources) {
    if (!existing.sources.includes(src)) {
      existing.sources.push(src)
    }
  }
  if (incoming.citationCount != null) {
    existing.citationCount = Math.max(existing.citationCount ?? 0, incoming.citationCount)
  }
  if (incoming.referenceCount != null) {
    existing.referenceCount = Math.max(existing.referenceCount ?? 0, incoming.referenceCount)
  }
  if (incoming.isOpenAccess) {
    existing.isOpenAccess = true
  }
  existing.pdfUrl ??= incoming.pdfUrl
  existing.landingPageUrl ??= incoming.landingPageUrl
  existing.abstract ??= incoming.abstract
  existing.year ??= incoming.year
  existing.venue ??= incoming.venue
  existing.doi ??= incoming.doi
  existing.arxivId ??= incoming.arxivId
}
