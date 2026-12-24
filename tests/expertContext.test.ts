import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildExpertConversationContext } from '../src/services/expert/context.js'
import type { AssistantMessage, UserMessage } from '../src/services/chat/types.js'

test('buildExpertConversationContext includes recent turns and parsed text attachments', async () => {
  const history: Array<UserMessage | AssistantMessage> = [
    {
      id: 'u1',
      role: 'user',
      content: '我们正在准备初中生物复习。',
      files: [],
      createdAt: 1,
    },
    {
      id: 'a1',
      role: 'assistant',
      createdAt: 2,
      model: null,
      prefix: true,
      status: 'done',
      blocks: [{ type: 'text', text: '好的，接下来可以按章节出题。' }],
    },
  ]
  const question: UserMessage = {
    id: 'u2',
    role: 'user',
    content: '根据附件给初中生出 5 道题',
    createdAt: 3,
    files: [
      {
        id: 'f1',
        serverId: null,
        name: 'photosynthesis-notes.txt',
        size: 20,
        isImage: false,
        mimeType: 'text/plain',
      },
    ],
  }
  const context = await buildExpertConversationContext({
    history,
    question,
    blobs: new Map([['f1', new Blob(['光合作用需要二氧化碳和水，并释放氧气。'])]]),
  })
  assert.match(context, /此前对话摘录/)
  assert.match(context, /我们正在准备初中生物复习/)
  assert.match(context, /用户本轮上传的资料/)
  assert.match(context, /photosynthesis-notes\.txt/)
  assert.match(context, /光合作用需要二氧化碳和水/)
})
