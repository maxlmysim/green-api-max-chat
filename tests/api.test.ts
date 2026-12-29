import { afterEach, expect, it, vi } from 'vitest'
import { client, normalizePhone, incoming, listen } from '../src/api'

const signal = new AbortController().signal
const make = (host = '') => client('3100000001', 'private-key', host)
const http = vi.fn()
function respond(...values: unknown[]) {
  vi.stubGlobal('fetch', http)
  for (const value of values) http.mockResolvedValueOnce(new Response(JSON.stringify(value)))
}
afterEach(() => {
  vi.unstubAllGlobals()
  http.mockReset()
  vi.useRealTimers()
})

it('проверяет номер и отправляет на идентификатор MAX', async () => {
  respond({ stateInstance: 'authorized' }, { exist: true, chatId: '123' }, { idMessage: '456' })
  const api = make()
  await api.connect(signal)
  const id = await api.lookup(normalizePhone('+375 (29) 111-22-33'), signal)
  expect(await api.send(id, 'Привет', signal)).toBe('456')
  expect(http.mock.calls.map(([url]) => url)).toEqual(
    ['getStateInstance', 'checkAccount', 'sendMessage'].map(
      (method) => 'https://3100.api.green-api.com/waInstance3100000001/' + method + '/private-key',
    ),
  )
  expect(http.mock.calls[1][1].body).toBe('{"phoneNumber":375291112233}')
  expect(JSON.parse(http.mock.calls[2][1].body)).toEqual({ chatId: '123', message: 'Привет' })
})
it('ограничивает хост и не показывает секреты из ответа сервера', async () => {
  for (const host of [
    'http://3100.api.green-api.com',
    'https://3100.api.green-api.com.evil.org',
    'https://evil.org',
  ]) {
    expect(() => make(host)).toThrow()
  }
  vi.stubGlobal('fetch', http.mockResolvedValueOnce(new Response('private-key', { status: 403 })))
  await expect(make('https://3101.api.green-api.com/').connect(signal)).rejects.toThrow(/ключ|токен/i)
  expect(http.mock.calls[0][0]).toContain('3101.api.green-api.com/')
})
it('не отправляет пустой или слишком длинный текст', async () => {
  for (const text of ['  ', 'a'.repeat(4001)])
    await expect(make().send('123', text, signal)).rejects.toThrow()
  expect(http).not.toHaveBeenCalled()
})
it('отклоняет посторонние символы в номере и отсутствующий аккаунт', async () => {
  expect(normalizePhone('+7 999 111-22-33')).toBe('79991112233')
  for (const input of ['123', '+7abc9991112233', '+79991112233@c.us'])
    expect(() => normalizePhone(input)).toThrow()
  respond({ exist: false, chatId: '' })
  await expect(make().lookup('79991112233', signal)).rejects.toThrow(/MAX/)
})
const event = {
  typeWebhook: 'incomingMessageReceived',
  idMessage: '42',
  timestamp: 1763115112,
  senderData: { chatId: '123', senderName: 'Ира' },
  messageData: { typeMessage: 'textMessage', textMessageData: { textMessage: 'Ответ' } },
}
it('читает текст, ссылку и ответ с цитатой, пропускает файлы и исходящие', () => {
  expect(incoming(event)).toMatchObject({ chatId: '123', text: 'Ответ', id: '42' })
  for (const typeMessage of ['extendedTextMessage', 'quotedMessage']) {
    expect(
      incoming({ ...event, messageData: { typeMessage, extendedTextMessageData: { text: 'Ссылка' } } })
        ?.text,
    ).toBe('Ссылка')
  }
  expect(incoming({ ...event, typeWebhook: 'outgoingAPIMessageReceived' })).toBeNull()
  expect(incoming({ ...event, messageData: { typeMessage: 'imageMessage' } })).toBeNull()
})
it('подтверждает события по одному после обработки и останавливается при выходе', async () => {
  vi.useFakeTimers()
  const controller = new AbortController()
  respond(
    null,
    { receiptId: 77, body: { typeWebhook: 'stateInstanceChanged' } },
    { result: true },
    { receiptId: 78, body: event },
    { result: true },
  )
  const onMessage = vi.fn()
  http.mockImplementation(async () => new Response(''))
  void listen(make(), controller.signal, onMessage, vi.fn())
  await vi.advanceTimersByTimeAsync(5000)
  expect(onMessage).toHaveBeenCalledOnce()
  expect(
    http.mock.calls.filter(([, init]) => init.method === 'DELETE').map(([url]) => url.split('/').pop()),
  ).toEqual(['77', '78'])
  expect(onMessage.mock.invocationCallOrder[0]).toBeLessThan(http.mock.invocationCallOrder[4])
  const before = http.mock.calls.length
  controller.abort()
  await vi.advanceTimersByTimeAsync(35000)
  expect(http.mock.calls).toHaveLength(before)
})

it('после ошибки подтверждения повторяет опрос с задержкой', async () => {
  vi.useFakeTimers()
  const controller = new AbortController()
  const item = { receiptId: 1, body: event }
  respond(item, { result: false }, item, { result: true })
  const status = vi.fn()
  void listen(make(), controller.signal, vi.fn(), status)
  await vi.advanceTimersByTimeAsync(999)
  expect(http).toHaveBeenCalledTimes(2)
  expect(status.mock.calls[0][0]).toMatch(/подтвердить/)
  await vi.advanceTimersByTimeAsync(5)
  expect(http).toHaveBeenCalledTimes(4)
  expect(status).toHaveBeenLastCalledWith('')
  controller.abort()
})
