import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  collectFlashcards,
  collectStudyNotes,
  connectorSummary,
  parseKyImport,
} from '../src/services/connectors/kyNext.js'

test('recommended wrongbook package maps items array into flashcards', () => {
  const raw = JSON.stringify({
    spec: 'ky-next/import/v1',
    module: 'wrongbook',
    items: [
      {
        snap: { stem: 'stem-1', answer: 'answer-1', explain: 'explain-1' },
        sub: 'en',
        causes: ['concept'],
      },
    ],
  })
  const parsed = parseKyImport(raw)
  assert.ok(parsed.bundle)
  assert.equal(collectFlashcards(parsed.bundle).length, 1)
  assert.equal(connectorSummary(parsed.bundle).flashcards, 1)
})

test('top-level wrongbook array is detected and imported', () => {
  const parsed = parseKyImport(
    JSON.stringify([{ snap: { stem: 'stem-2', answer: 'answer-2' } }])
  )
  assert.ok(parsed.bundle)
  assert.equal(collectFlashcards(parsed.bundle).length, 1)
})

test('math question wrapper and nested data.schedule wrapper are normalized', () => {
  const math = parseKyImport(
    JSON.stringify({
      data: {
        questions: [{ stem: 'math-stem', options: ['A', 'B'], answer: 'A', explainSteps: [] }],
      },
    })
  )
  assert.ok(math.bundle)
  assert.equal(collectFlashcards(math.bundle).length, 1)
  assert.match(collectStudyNotes(math.bundle)[0]?.content ?? '', /math-stem/)

  const schedule = parseKyImport(
    JSON.stringify({
      data: {
        courses: [
          {
            name: 'Math',
            weekday: 1,
            periods: [1, 2],
            weeks: [[1, 16]],
            teacher: 'T',
            room: 'R',
          },
        ],
      },
    })
  )
  assert.ok(schedule.bundle)
  assert.match(collectStudyNotes(schedule.bundle)[0]?.content ?? '', /Math/)
})
