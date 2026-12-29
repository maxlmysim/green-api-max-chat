import type { Message } from './api'

export type Chat = {
  id: string
  name: string
  phone?: string
  messages: Message[]
  unread: number
  draft: string
  sending?: boolean
  error?: string
}
export type State = { chats: Chat[]; active: string | null }
type Action =
  | { type: 'select'; id: string | null }
  | { type: 'open'; id: string; phone: string }
  | { type: 'edit'; id: string; patch: Partial<Pick<Chat, 'draft' | 'sending' | 'error'>> }
  | { type: 'message'; message: Message }

function create(id: string, name: string): Chat {
  return { id, name, messages: [], unread: 0, draft: '' }
}
export function update(state: State, action: Action): State {
  const { chats, active } = state
  if (action.type === 'select')
    return { active: action.id, chats: chats.map((c) => (c.id === action.id ? { ...c, unread: 0 } : c)) }
  if (action.type === 'edit')
    return { active, chats: chats.map((c) => (c.id === action.id ? { ...c, ...action.patch } : c)) }
  const id = action.type === 'open' ? action.id : action.message.chatId
  const existing = chats.find((c) => c.id === id)
  const rest = chats.filter((c) => c.id !== id)
  if (action.type === 'open') {
    const chat = existing ?? create(id, '+' + action.phone)
    return { active: id, chats: [{ ...chat, phone: action.phone, unread: 0 }, ...rest] }
  }
  const msg = action.message
  const chat = existing ?? create(id, msg.name || 'MAX ' + id)
  if (chat.messages.some((m) => m.id === msg.id && m.mine === msg.mine)) return state
  const next = {
    ...chat,
    messages: [...chat.messages, msg],
    unread: active === id || msg.mine ? chat.unread : chat.unread + 1,
  }
  return { active, chats: [next, ...rest] }
}

export function demoState(): State {
  const now = Date.now()
  function sample(id: string, name: string, lines: [number, boolean, string][]): Chat {
    return {
      ...create(id, name),
      messages: lines.map(([minutes, mine, text], index) => ({
        id: String(index),
        chatId: id,
        text,
        mine,
        time: now - minutes * 60000,
      })),
    }
  }
  return {
    active: '1',
    chats: [
      sample('1', 'Анна Морозова', [
        [12, false, 'Привет! Ты в субботу свободен?'],
        [11, true, 'Привет, да! Есть планы?'],
        [8, false, 'Давай выберемся за город? Нашла красивый маршрут вдоль озера 🏔️'],
        [6, true, 'Звучит здорово! Где встречаемся?'],
        [4, false, 'У вокзала в 9 утра. Я возьму термос с кофе.'],
        [2, true, 'Тогда с меня круассаны 🥐'],
        [1, false, 'Договорились! До субботы 💙'],
      ]),
      sample('2', 'Михаил Орлов', [[35, false, 'Снимки уже в альбоме 📷']]),
      sample('3', 'София Волкова', [[92, true, 'Спасибо за подборку!']]),
    ],
  }
}
