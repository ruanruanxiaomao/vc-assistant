/**
 * Adapted from @duskmoon/pi-academic-search (https://www.npmjs.com/package/@duskmoon/pi-academic-search).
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

export type AcademicSourceId = 'openalex' | 'crossref' | 'arxiv' | 'semantic-scholar'

export interface PaperResult {
  id: string
  title: string
  authors: string[]
  year?: number
  venue?: string
  abstract?: string
  doi?: string
  arxivId?: string
  citationCount?: number
  referenceCount?: number
  isOpenAccess: boolean
  pdfUrl?: string
  landingPageUrl?: string
  sources: string[]
  sourceUrl: string
}

export interface SearchOptions {
  query: string
  limit: number
  year?: string
  openAccessOnly?: boolean
  signal?: AbortSignal
}

export type FetchText = (url: string, signal?: AbortSignal) => Promise<string>
