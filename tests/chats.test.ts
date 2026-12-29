import { expect, it } from 'vitest'
import { update, type State } from '../src/chats'
const message = { id: '1', chatId: '42', time: 123, text: 'Привет', mine: false }
it('сохраняет входящие незнакомого чата и не сбрасывает чужой черновик', () => {
  let state: State = update(
    { active: null, chats: [] },
    { type: 'open', id: '43', phone: '79000000000' },
  )
  state = update(state, { type: 'edit', id: '43', patch: { draft: 'Мой текст' } })
  state = update(state, { type: 'message', message })
  expect(state.active).toBe('43')
  expect(state.chats[0].unread).toBe(1)
  expect(state.chats[1].draft).toBe('Мой текст')
  expect(update(state, { type: 'message', message })).toBe(state)
  state = update(state, { type: 'message', message: { ...message, chatId: '43' } })
  expect(state.chats.map((c) => c.messages.length)).toEqual([1, 1])
  state = update(state, { type: 'open', id: '42', phone: '79000000001' })
  expect(state.chats).toHaveLength(2)
  expect(state.chats[0].unread).toBe(0)
  expect(state.chats[0].messages[0]).toEqual(message)
})
