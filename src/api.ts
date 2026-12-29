export type Message = {
  id: string
  chatId: string
  text: string
  time: number
  mine: boolean
  name?: string
}

export function normalizePhone(input: string) {
  const digits = input
    .trim()
    .replace(/[\s()-]/g, '')
    .replace(/^\+/, '')
  if (!/^(7\d{10}|375\d{9})$/.test(digits)) {
    throw new Error('Введите номер с кодом +7 или +375.')
  }
  return digits
}

class ApiError extends Error {}

export function client(id: string, token: string, host: string) {
  if (!/^\d{4,15}$/.test(id) || !/^[a-zA-Z0-9_-]+$/.test(token)) {
    throw new ApiError('Проверьте idInstance и токен.')
  }
  const origin = host.replace(/\/$/, '') || 'https://' + id.slice(0, 4) + '.api.green-api.com'
  if (!/^https:\/\/(?:\d{4}\.)?api\.green-api\.com$/.test(origin)) {
    throw new ApiError('Скопируйте apiUrl из кабинета GREEN-API, включая https://.')
  }
  async function request(method: string, signal: AbortSignal, data?: object, suffix = '') {
    const url = origin + '/waInstance' + id + '/' + method + '/' + token + suffix
    const sending = method === 'sendMessage'
    try {
      const response = await fetch(url, {
        method: data ? 'POST' : method === 'deleteNotification' ? 'DELETE' : 'GET',
        headers: data ? { 'Content-Type': 'application/json' } : {},
        body: JSON.stringify(data),
        signal: AbortSignal.any([signal, AbortSignal.timeout(35000)]),
        cache: 'no-store',
        credentials: 'omit',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
      })
      if ([401, 403, 404].includes(response.status))
        throw new ApiError('Проверьте idInstance, токен и адрес API.')
      if (response.status === 429) throw new ApiError('Слишком много запросов. Подождите немного.')
      if (!response.ok) {
        if (sending && response.status >= 500) throw new Error()
        if (method === 'receiveNotification' && response.status === 400)
          throw new ApiError('Проверьте настройки входящих сообщений и очистите webhookUrl.')
        throw new ApiError('GREEN-API отклонил запрос (' + response.status + ').')
      }
      const raw = await response.text()
      return raw.trim() ? JSON.parse(raw) : null
    } catch (error) {
      if (error instanceof ApiError || signal.aborted) throw error
      throw new ApiError(
        sending
          ? 'Отправка не подтверждена. Перед повтором проверьте чат в MAX.'
          : 'Нет связи с GREEN-API. Проверьте сеть и адрес API.',
      )
    }
  }
  return {
    async connect(signal: AbortSignal) {
      const result = await request('getStateInstance', signal)
      if (result?.stateInstance !== 'authorized')
        throw new ApiError('Авторизуйте инстанс MAX в кабинете GREEN-API.')
    },
    async lookup(phone: string, signal: AbortSignal): Promise<string> {
      const result = await request('checkAccount', signal, { phoneNumber: Number(phone) })
      if (!result?.exist || !/^\d+$/.test(result.chatId))
        throw new ApiError('Аккаунт MAX не найден. Проверьте номер и настройки приватности.')
      return String(result.chatId)
    },
    async send(chatId: string, message: string, signal: AbortSignal): Promise<string> {
      if (!message.trim() || message.length > 4000) throw new ApiError('Введите от 1 до 4000 символов.')
      const result = await request('sendMessage', signal, { chatId, message })
      if (!result?.idMessage)
        throw new ApiError('Отправка не подтверждена. Перед повтором проверьте чат в MAX.')
      return String(result.idMessage)
    },
    receive: (signal: AbortSignal) =>
      request('receiveNotification', signal, undefined, '?receiveTimeout=20'),
    async acknowledge(receipt: number, signal: AbortSignal) {
      const result = await request('deleteNotification', signal, undefined, '/' + receipt)
      if (result?.result !== true) throw new ApiError('Не удалось подтвердить уведомление.')
    },
  }
}

export type Api = ReturnType<typeof client>

type EventBody = {
  typeWebhook?: string
  idMessage?: string
  timestamp?: number
  senderData?: { chatId?: string; senderName?: string }
  messageData?: {
    typeMessage?: string
    textMessageData?: { textMessage?: string }
    extendedTextMessageData?: { text?: string }
  }
}

export function incoming(body: EventBody | null): Message | null {
  const chatId = body?.senderData?.chatId
  if (
    body?.typeWebhook !== 'incomingMessageReceived' ||
    !chatId ||
    !/^\d+$/.test(chatId) ||
    !body.idMessage
  )
    return null
  const data = body.messageData
  const text =
    data?.typeMessage === 'textMessage'
      ? data.textMessageData?.textMessage
      : data?.typeMessage === 'extendedTextMessage' || data?.typeMessage === 'quotedMessage'
        ? data.extendedTextMessageData?.text
        : null
  if (typeof text !== 'string' || !text) return null
  return {
    chatId: String(chatId),
    id: String(body.idMessage),
    text,
    mine: false,
    time: body.timestamp ? body.timestamp * 1000 : Date.now(),
    name: body.senderData?.senderName,
  }
}

export async function listen(
  api: Api,
  signal: AbortSignal,
  deliver: (message: Message) => void,
  status: (error: string) => void,
) {
  let retry = 1000
  while (!signal.aborted) {
    let delay = 250
    try {
      const item = await api.receive(signal)
      if (signal.aborted) return
      if (item !== null) {
        if (!Number.isSafeInteger(item.receiptId)) throw new ApiError('Некорректный ответ очереди.')
        const message = incoming(item.body)
        if (message) deliver(message)
        await api.acknowledge(item.receiptId, signal)
      }
      retry = 1000
      status('')
    } catch (error) {
      if (signal.aborted) return
      status(error instanceof ApiError ? error.message : 'Ошибка получения сообщений.')
      delay = retry
      retry = Math.min(30000, retry * 2)
    }
    await new Promise((resolve) => setTimeout(resolve, delay))
  }
}
