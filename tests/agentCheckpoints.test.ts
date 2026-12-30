import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  AGENT_CHECKPOINT_TTL_MS,
  MAX_AGENT_CHECKPOINTS,
  cacheAgentCheckpoint,
  clearAgentCheckpointCache,
  getCachedAgentCheckpoint,
  isStoredAgentCheckpoint,
  repairCheckpointMessages,
  selectCheckpointIdsToPrune,
} from '../src/services/agent/checkpoints.js'
import {
  canContinueReply,
  getContextRounds,
  toRequestMessages,
} from '../src/services/chat/reply.js'
import type { AssistantMessage, UserMessage } from '../src/services/chat/types.js'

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

test('repairs orphaned tool_call ids and distinguishes readonly from side-effecting tools', () => {
  const repaired = repairCheckpointMessages([
    { role: 'user', content: 'check files' },
    {
      role: 'assistant',
      content: null,
      tool_calls: [
        { id: 'call_read', type: 'function', function: { name: 'read_file', arguments: '{}' } },
        { id: 'call_write', type: 'function', function: { name: 'write_file', arguments: '{}' } },
      ],
    },
  ])
  const toolMessages = repaired.slice(-2)
  assert.equal(toolMessages.length, 2)
  assert.equal(toolMessages[0].role, 'tool')
  assert.equal(toolMessages[0].tool_call_id, 'call_read')
  assert.match(String(toolMessages[0].content), /可直接重新调用/)
  assert.equal(toolMessages[1].role, 'tool')
  assert.equal(toolMessages[1].tool_call_id, 'call_write')
  assert.match(String(toolMessages[1].content), /核查目标当前状态/)
})

test('error rounds with progress stay in context with an interruption anchor while empty errors are filtered', () => {
  const user: UserMessage = {
    id: 'u1',
    role: 'user',
    content: 'fix the file',
    files: [],
    createdAt: 1,
  }
  const interrupted: AssistantMessage = {
    id: 'a1',
    role: 'assistant',
    createdAt: 2,
    model: null,
    prefix: true,
    status: 'error',
    blocks: [],
    agentTrace: [{ name: 'write_file', arguments: '{"path":"a.md"}', result: 'written' }],
    error: { kind: 'network', message: 'offline' },
  }
  assert.equal(getContextRounds([user, interrupted]).length, 1)
  assert.equal(canContinueReply({ ...interrupted, hasCheckpoint: true }), true)
  const nextQuestion: UserMessage = {
    id: 'u2',
    role: 'user',
    content: '继续',
    files: [],
    createdAt: 3,
  }
  const request = toRequestMessages([user, interrupted], nextQuestion)
  assert.equal(request.length, 3)
  const assistant = request.find((message) => message.role === 'assistant')
  assert.ok(assistant)
  assert.match(JSON.stringify(assistant.content), /上一轮回复因网络\/服务中断未完成/)
  assert.equal(
    getContextRounds([user, { ...interrupted, id: 'a2', agentTrace: [], blocks: [] }]).length,
    0
  )
})

test('clears in-memory checkpoints when history is replaced', () => {
  const record = { id: 'cp-cache', messages: [], nextIndex: 0, updatedAt: now }
  cacheAgentCheckpoint(record, now)
  assert.equal(getCachedAgentCheckpoint('cp-cache'), record)
  clearAgentCheckpointCache()
  assert.equal(getCachedAgentCheckpoint('cp-cache'), undefined)
})
