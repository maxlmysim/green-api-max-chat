import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { preview } from 'vite'

const server = await preview({ preview: { host: '127.0.0.1', port: 0 } })
let browser
try {
  browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  page.setDefaultTimeout(4500)
  const errors = []

  page.on('pageerror', (error) => errors.push(error.message))
  const queue = [],
    deleted = [],
    sent = []
  let queueError = true
  let releaseSend
  let authorized = false,
    reject = true
  await page.route('**/*', async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    if (url.hostname === '127.0.0.1') return route.continue()
    if (url.hostname !== '3100.api.green-api.com') return route.abort()
    let json
    switch (url.pathname.split('/')[2]) {
      case 'getStateInstance':
        json = { stateInstance: authorized ? 'authorized' : 'notAuthorized' }
        break
      case 'checkAccount':
        json = { exist: true, chatId: req.postDataJSON().phoneNumber === 79990000001 ? '111' : '222' }
        break
      case 'sendMessage':
        sent.push(req.postDataJSON())
        if (reject) return route.abort()
        if (sent.length === 3)
          await new Promise((resolve) => {
            releaseSend = resolve
          })
        json = { idMessage: String(sent.length) }
        break
      case 'receiveNotification':
        if (queueError) return route.fulfill({ status: 400, json: {} })
        json = queue[0] ?? null
        break
      case 'deleteNotification':
        assert.equal(req.method(), 'DELETE')
        assert.equal(String(queue[0].receiptId), url.pathname.split('/').pop())
        deleted.push(queue.shift().receiptId)
        json = { result: true }
        break
      default:
        throw Error('Неожиданный метод')
    }
    await route.fulfill({ json })
  })
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  const text = (value) => page.getByText(value, { exact: true })
  const field = page.getByLabel('Сообщение', { exact: true })
  const capture = async (name) => {
    await page.evaluate(() => document.fonts.ready)
    assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth))
    if (process.env.SCREENSHOTS)
      await page.screenshot({ path: process.env.SCREENSHOTS + '/' + name + '.png' })
  }
  await page.goto(server.resolvedUrls.local[0])
  await text('Чат MAX').waitFor()
  await capture('login')
  await click('Открыть демо без ключей')
  await capture('desktop')
  await page.setViewportSize({ width: 375, height: 740 })
  await capture('mobile')
  await field.fill('А'.repeat(300))
  await field.press('Enter')
  await page
    .getByRole('log')
    .getByText(/автоматический ответ/)
    .waitFor()
  await capture('long')
  await click('К чатам')
  await text('Михаил Орлов').click()
  await click('К чатам')
  await click('Выйти')
  assert.equal(sent.length, 0)
  await capture('phone-login')
  await page.getByLabel('idInstance').fill('3100000001')
  await page.getByLabel('apiTokenInstance').fill('dummy')
  await click('Подключиться')
  await text('Авторизуйте инстанс MAX в кабинете GREEN-API.').waitFor()
  authorized = true
  await click('Подключиться')
  await page.getByText(/webhookUrl/).waitFor()
  await page.getByLabel('Номер получателя').click({ timeout: 1500 })
  queueError = false
  await page.getByText(/webhookUrl/).waitFor({ state: 'hidden' })
  const create = async (phone) => {
    await page.getByLabel('Номер получателя').fill(phone)
    await click('Создать чат')
    await field.waitFor()
  }
  await create('+7 999 000-00-01')
  await field.fill('  ')
  assert.ok(await page.getByRole('button', { name: 'Отправить' }).isDisabled())
  await field.fill('Привет')
  await field.press('Enter')
  await page.getByRole('alert').waitFor()
  assert.equal(await field.inputValue(), 'Привет')
  reject = false
  await field.press('Enter')
  await page.getByRole('log').getByText('Привет').waitFor()
  assert.deepEqual(sent, [
    { chatId: '111', message: 'Привет' },
    { chatId: '111', message: 'Привет' },
  ])
  await click('К чатам')
  await click('Новый чат')
  await create('+79990000002')
  await field.fill('Черновик')
  for (const receiptId of [1, 2])
    queue.push({
      receiptId,
      body: {
        typeWebhook: 'incomingMessageReceived',
        senderData: { chatId: '111' },
        idMessage: '42',
        timestamp: Math.floor(Date.now() / 1000),
        messageData: { typeMessage: 'textMessage', textMessageData: { textMessage: 'Ответ из MAX' } },
      },
    })
  await page.waitForFunction(() => document.querySelector('nav b')?.textContent === '1')
  assert.equal(await field.inputValue(), 'Черновик')
  await click('К чатам')
  await text('+79990000001').click()
  await page.getByRole('log').getByText('Ответ из MAX').waitFor()
  await page.setViewportSize({ width: 1280, height: 800 })
  await text('Черновик · Черновик').waitFor()
  const deadline = Date.now() + 3500
  while (deleted.length < 2 && Date.now() < deadline)
    await new Promise((resolve) => setTimeout(resolve, 50))
  assert.deepEqual(deleted, [1, 2])
  assert.equal(await page.getByRole('log').getByText('Ответ из MAX').count(), 1)
  await field.fill('Проверка фокуса')
  await field.press('Enter')
  await click('Новый чат')
  const phone = page.getByLabel('Номер получателя')
  await phone.fill('7999')
  releaseSend()
  await page.getByRole('log').getByText('Проверка фокуса').waitFor()
  await page.keyboard.type('0000002')
  assert.equal(await phone.inputValue(), '79990000002')
  assert.equal(await field.inputValue(), '')
  await click('Выйти')
  assert.equal(await page.getByLabel('apiTokenInstance').inputValue(), '')
  assert.deepEqual(errors, [])
  console.log(
    'Пройдены сценарии входа, демо, отправки, сбоя сети, двух чатов, повторного события и выхода.',
  )
} finally {
  await browser?.close()
  await server.close()
}
