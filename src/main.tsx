import { createRoot } from 'react-dom/client'
import { useEffect, useLayoutEffect, useReducer, useRef, useState, type FormEvent } from 'react'
import {
  ArrowLeft,
  ArrowUp,
  Check,
  ChevronDown,
  Eye,
  EyeOff,
  LogOut,
  MessageCircle,
  Phone,
  SquarePen,
  X,
} from 'lucide-react'
import { client, listen, normalizePhone, type Api } from './api'
import { demoState, update, type Chat } from './chats'
import mark from './mark.svg'
import '@fontsource-variable/inter'
import './styles.css'

function Login({ start }: { start: (api: Api | null) => void }) {
  const [visible, toggle] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function connect(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    const data = new FormData(e.currentTarget)
    const value = (field: string) => String(data.get(field) ?? '').trim()
    setBusy(true)
    setError('')
    try {
      const api = client(value('idInstance'), value('apiTokenInstance'), value('apiUrl'))
      await api.connect(new AbortController().signal)
      start(api)
    } catch (err) {
      setError((err as Error).message)
      setBusy(false)
    }
  }
  return (
    <main className="login">
      <form onSubmit={connect} autoComplete="off" className="card">
        <img width="58" height="58" alt="" src={mark} />
        <h1>Чат MAX</h1>
        <p>
          Подключите инстанс{' '}
          <a href="https://console.green-api.com/" target="_blank" rel="noreferrer">
            GREEN-API
          </a>
        </p>
        <label htmlFor="id">idInstance</label>
        <input
          id="id"
          readOnly={busy}
          name="idInstance"
          inputMode="numeric"
          placeholder="Например, 3100000001"
          required
        />
        <label htmlFor="token">apiTokenInstance</label>
        <div className="secret">
          <input
            id="token"
            readOnly={busy}
            name="apiTokenInstance"
            type={visible ? 'text' : 'password'}
            placeholder="Токен доступа"
            autoComplete="off"
            required
          />
          <button
            type="button"
            className="icon"
            aria-label={visible ? 'Скрыть токен' : 'Показать токен'}
            onClick={() => toggle(!visible)}
          >
            {visible ? <EyeOff /> : <Eye />}
          </button>
        </div>
        <details>
          <summary>
            Адрес API <ChevronDown size={16} />
          </summary>
          <input
            readOnly={busy}
            name="apiUrl"
            aria-label="apiUrl"
            type="text"
            placeholder="https://3100.api.green-api.com"
          />
          <small>Оставьте пустым для автоматического выбора.</small>
        </details>
        {error && <div role="alert">{error}</div>}
        <button className="primary" disabled={busy}>
          {busy ? 'Подключение…' : 'Подключиться'}
        </button>
        <button className="demo" type="button" disabled={busy} onClick={() => start(null)}>
          Открыть демо без ключей
        </button>
        <small className="note">
          Используйте тестовый инстанс. Чат читает и удаляет уведомления из его очереди. Ключи хранятся
          только в памяти вкладки.
        </small>
      </form>
    </main>
  )
}

function Avatar({ chat }: { chat: Chat }) {
  const letters = chat.name.startsWith('+')
    ? chat.name.slice(-2)
    : chat.name
        .split(' ')
        .map((part) => part[0])
        .slice(0, 2)
        .join('')
  return (
    <span aria-hidden className={'avatar color' + (Number(chat.id.slice(-2)) % 4)}>
      {letters}
    </span>
  )
}
const time = (ms: number) =>
  new Date(ms).toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' })
function day(ms: number) {
  const date = new Date(ms)
  return date.toDateString() === new Date().toDateString()
    ? 'Сегодня'
    : date.toLocaleDateString('ru', { day: 'numeric', month: 'long' })
}

function Dialog({
  chat,
  back,
  edit,
  send,
}: {
  chat: Chat
  back: () => void
  edit: (text: string) => void
  send: () => void
}) {
  const scroll = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const box = scroll.current!
    box.scrollTop = box.scrollHeight
  }, [chat.messages.length])
  useLayoutEffect(() => {
    const area = field.current!
    area.style.height = 'auto'
    area.style.height = area.scrollHeight + 'px'
  }, [chat.draft])
  useEffect(() => {
    if (matchMedia('(min-width: 761px)').matches) field.current?.focus()
  }, [])
  return (
    <>
      <header>
        <button className="icon back" aria-label="К чатам" onClick={back}>
          <ArrowLeft />
        </button>
        <Avatar chat={chat} />
        <strong>{chat.name}</strong>
      </header>
      <div className="history" ref={scroll}>
        <div className="feed" role="log" aria-label="Переписка">
          {!chat.messages.length && <div className="hint">Напишите первое сообщение</div>}
          {chat.messages.map((msg, i) => (
            <div key={String(msg.mine) + msg.id}>
              {(!i || day(chat.messages[i - 1].time) !== day(msg.time)) && (
                <div className="day">{day(msg.time)}</div>
              )}
              <div className={'bubble' + (msg.mine ? ' mine' : '')}>
                {msg.text}
                <span className="time">
                  {time(msg.time)}
                  {msg.mine && (
                    <span title="Принято к отправке">
                      <Check size={15} />
                    </span>
                  )}
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="bottom">
        {chat.error && <div role="alert">{chat.error}</div>}
        <form
          className="composer"
          onSubmit={(e) => {
            e.preventDefault()
            field.current?.focus()
            send()
          }}
        >
          <textarea
            ref={field}
            rows={1}
            placeholder="Сообщение"
            aria-label="Сообщение"
            maxLength={4000}
            value={chat.draft}
            readOnly={chat.sending}
            onChange={(e) => edit(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                send()
              }
            }}
          />
          {chat.draft.length >= 3900 && <small>{4000 - chat.draft.length}</small>}
          <button disabled={!chat.draft.trim() || chat.sending} aria-label="Отправить">
            <ArrowUp size={23} strokeWidth={2.6} />
          </button>
        </form>
      </div>
    </>
  )
}

function Room({ api, logout }: { api: Api | null; logout: () => void }) {
  const [state, dispatch] = useReducer(update, api, (api) =>
    api ? { chats: [], active: null } : demoState(),
  )
  const [creating, show] = useState(!!api)
  const [checking, setChecking] = useState(false)
  const [error, fail] = useState('')
  const [status, setStatus] = useState('')
  const [controller] = useState(() => new AbortController())
  const { signal } = controller
  const active = state.chats.find((c) => c.id === state.active)
  useEffect(() => {
    if (api) void listen(api, signal, (message) => dispatch({ type: 'message', message }), setStatus)
    return () => controller.abort()
  }, [api, controller, signal])
  async function open(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (checking) return
    setChecking(true)
    fail('')
    try {
      const phone = normalizePhone(String(new FormData(e.currentTarget).get('phone')))
      const known = state.chats.find((c) => c.phone === phone)
      const id = known?.id ?? (api ? await api.lookup(phone, signal) : phone)
      dispatch({ type: 'open', id, phone })
      show(false)
    } catch (err) {
      fail((err as Error).message)
    } finally {
      setChecking(false)
    }
  }
  async function send() {
    if (!active || active.sending || !active.draft.trim()) return
    const { id, draft } = active
    dispatch({ type: 'edit', id, patch: { sending: true, error: '' } })
    try {
      const messageId = api ? await api.send(id, draft, signal) : crypto.randomUUID()
      dispatch({
        type: 'message',
        message: { id: messageId, chatId: id, text: draft, mine: true, time: Date.now() },
      })
      dispatch({ type: 'edit', id, patch: { sending: false, draft: '' } })
      if (!api)
        setTimeout(() => {
          if (!signal.aborted)
            dispatch({
              type: 'message',
              message: {
                id: crypto.randomUUID(),
                chatId: id,
                text: 'Получено! Это автоматический ответ в демо.',
                mine: false,
                time: Date.now(),
              },
            })
        }, 850)
    } catch (err) {
      dispatch({ type: 'edit', id, patch: { sending: false, error: (err as Error).message } })
    }
  }

  return (
    <main className={'room' + (active ? ' selected' : '')}>
      <aside>
        <header>
          <h1>Чаты</h1>
          <button
            className="icon new"
            disabled={checking}
            aria-label={creating ? 'Закрыть форму' : 'Новый чат'}
            title={creating ? 'Закрыть форму' : 'Новый чат'}
            onClick={() => {
              fail('')
              show(!creating)
            }}
          >
            {creating ? <X /> : <SquarePen />}
          </button>
        </header>
        {creating && (
          <form className="create" onSubmit={open}>
            <label htmlFor="phone">Номер получателя</label>
            <div className="phone">
              <Phone size={18} />
              <input
                autoFocus
                required
                type="tel"
                id="phone"
                name="phone"
                placeholder="+7 или +375"
                readOnly={checking}
              />
            </div>
            {error && <div role="alert">{error}</div>}
            <button className="primary" disabled={checking}>
              {checking ? 'Поиск…' : 'Создать чат'}
            </button>
          </form>
        )}
        <nav>
          {state.chats.map((chat) => {
            const last = chat.messages.at(-1)
            return (
              <button
                key={chat.id}
                disabled={checking}
                aria-current={chat.id === state.active}
                onClick={() => {
                  show(false)
                  dispatch({ type: 'select', id: chat.id })
                }}
              >
                <Avatar chat={chat} />
                <span className="preview">
                  <strong>{chat.name}</strong>
                  <span>
                    {chat.draft
                      ? 'Черновик · ' + chat.draft
                      : last
                        ? (last.mine ? 'Вы: ' : '') + last.text
                        : 'Нет сообщений'}
                  </span>
                </span>
                <span className="meta">
                  {last && time(last.time)}
                  {chat.unread > 0 && <b>{chat.unread}</b>}
                </span>
              </button>
            )
          })}
        </nav>
        <footer>
          <img src={mark} width="30" height="30" alt="" />
          <strong>{api ? 'MAX' : 'Деморежим'}</strong>
          <button className="icon" title="Выйти" aria-label="Выйти" onClick={logout}>
            <LogOut />
          </button>
        </footer>
      </aside>
      <section className="conversation">
        {active ? (
          <Dialog
            key={active.id}
            chat={active}
            back={() => dispatch({ type: 'select', id: null })}
            edit={(draft) => dispatch({ type: 'edit', id: active.id, patch: { draft, error: '' } })}
            send={send}
          />
        ) : (
          <div className="hint">
            <MessageCircle size={19} /> Выберите чат или создайте новый
          </div>
        )}
      </section>
      {status && (
        <div className="status" role="alert">
          {status} Повторим автоматически.
        </div>
      )}
      {!api && <div className="badge">Демо · без отправки в MAX</div>}
    </main>
  )
}

function App() {
  const [api, start] = useState<Api | null>()
  return api === undefined ? <Login start={start} /> : <Room api={api} logout={() => start(undefined)} />
}
createRoot(document.getElementById('root')!).render(<App />)
