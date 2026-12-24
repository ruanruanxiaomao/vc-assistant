import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  AGENT_CHECKPOINT_TTL_MS,
  MAX_AGENT_CHECKPOINTS,
  cacheAgentCheckpoint,
  clearAgentCheckpointCache,
  getCachedAgentCheckpoint,
  isStoredAgentCheckpoint,
  selectCheckpointIdsToPrune,
} from '../src/services/agent/checkpoints.js'

const now = 1_800_000_000_000

test('prunes checkpoints older than TTL and keeps recently updated ones', () => {
  const records = [
    { id: 'fresh', updatedAt: now - 1000 },
    { id: 'edge', updatedAt: now - AGENT_CHECKPOINT_TTL_MS },
    { id: 'expired', updatedAt: now - AGENT_CHECKPOINT_TTL_MS - 1 },
  ]
  assert.deepEqual(selectCheckpointIdsToPrune(records, now), ['expired'])
})

test('caps checkpoint storage to newest MAX_AGENT_CHECKPOINTS regardless of input order', () => {
  const records = Array.from({ length: MAX_AGENT_CHECKPOINTS + 5 }, (_, index) => ({
    id: `cp-${index}`,
    updatedAt: now - index * 1000,
  })).reverse()
  const removed = selectCheckpointIdsToPrune(records, now)
  assert.deepEqual(removed.sort(), ['cp-20', 'cp-21', 'cp-22', 'cp-23', 'cp-24'])
})

test('validates persisted checkpoint structure before trusting IndexedDB data', () => {
  assert.equal(
    isStoredAgentCheckpoint({ id: 'a', messages: [{ role: 'user', content: 'hi' }], nextIndex: 0, updatedAt: now }),
    true
  )
  assert.equal(isStoredAgentCheckpoint(null), false)
  assert.equal(isStoredAgentCheckpoint({ id: '', messages: [], nextIndex: 0, updatedAt: now }), false)
  assert.equal(isStoredAgentCheckpoint({ id: 'a', messages: 'bad', nextIndex: 0, updatedAt: now }), false)
  assert.equal(isStoredAgentCheckpoint({ id: 'a', messages: [], nextIndex: -1, updatedAt: now }), false)
  assert.equal(isStoredAgentCheckpoint({ id: 'a', messages: [], nextIndex: 0, updatedAt: 'now' }), false)
})

test('clears in-memory checkpoints when history is replaced', () => {
  const record = { id: 'cp-cache', messages: [], nextIndex: 0, updatedAt: now }
  cacheAgentCheckpoint(record, now)
  assert.equal(getCachedAgentCheckpoint('cp-cache'), record)
  clearAgentCheckpointCache()
  assert.equal(getCachedAgentCheckpoint('cp-cache'), undefined)
})
