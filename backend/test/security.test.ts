import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { before, test } from 'node:test'
import request from 'supertest'
import { createGracefulShutdown } from '../src/shutdown.ts'

let app: typeof import('../src/app.ts').app

before(async () => {
  process.env.RENDER = 'false'
  process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/security-test'
  process.env.JWT_SECRET = randomBytes(32).toString('hex')

  const appModule = await import('../src/app.ts')
  app = appModule.app
})

test('Helmet sends security headers without imposing a CSP on the API', async () => {
  const response = await request(app).get('/api/health')

  assert.equal(response.status, 200)
  assert.equal(response.headers['x-content-type-options'], 'nosniff')
  assert.equal(response.headers['x-frame-options'], 'SAMEORIGIN')
  assert.equal(response.headers['content-security-policy'], undefined)
  assert.equal(response.headers['x-powered-by'], undefined)
})

test('request logs contain metadata but redact bodies, authorization and query strings', async () => {
  const originalLog = console.log
  const output: string[] = []
  console.log = (...args: Parameters<typeof console.log>) => {
    output.push(args.map(String).join(' '))
  }

  const password = 'request-log-password-never-output'
  const authorization = 'Bearer request-log-token-never-output'
  const querySecret = 'request-log-query-never-output'
  let response: Awaited<ReturnType<ReturnType<typeof request>['post']>>

  try {
    response = await request(app)
      .post(`/api/health?token=${querySecret}`)
      .set('Authorization', authorization)
      .send({ password })
  } finally {
    console.log = originalLog
  }

  assert.equal(response.status, 404)
  assert.match(response.headers['x-request-id'], /^[\da-f-]{36}$/i)
  assert.equal(output.length, 1)
  assert.equal(output[0].includes(password), false)
  assert.equal(output[0].includes(authorization), false)
  assert.equal(output[0].includes(querySecret), false)

  const record = JSON.parse(output[0]) as Record<string, unknown>
  assert.equal(record.event, 'http_request')
  assert.equal(record.level, 'warn')
  assert.equal(typeof record.timestamp, 'string')
  assert.equal(record.requestId, response.headers['x-request-id'])
  assert.equal(record.method, 'POST')
  assert.equal(record.path, '/api/health')
  assert.equal(record.status, 404)
  assert.equal(typeof record.durationMs, 'number')
})

test('login and registration have independent limits and CRM health is not rate-limited', async () => {
  const loginStatuses: number[] = []
  for (let attempt = 0; attempt < 11; attempt += 1) {
    const response = await request(app).post('/api/auth/login').send({})
    loginStatuses.push(response.status)
  }
  assert.deepEqual(loginStatuses, [...Array<number>(10).fill(400), 429])

  const registrationStatuses: number[] = []
  for (let attempt = 0; attempt < 11; attempt += 1) {
    const response = await request(app).post('/api/auth/register').send({})
    registrationStatuses.push(response.status)
  }
  assert.deepEqual(registrationStatuses, [...Array<number>(10).fill(400), 429])

  const limited = await request(app).post('/api/auth/register').send({})
  assert.equal(limited.body.error, 'Too many authentication attempts. Please try again later.')
  assert.equal((await request(app).get('/api/health')).status, 200)
})

test('graceful shutdown drains HTTP before disconnecting and is idempotent', async () => {
  const order: string[] = []
  let closeAllCalls = 0
  const server = {
    close(callback: (error?: Error) => void) {
      order.push('close')
      queueMicrotask(() => {
        order.push('closed')
        callback()
      })
    },
    closeAllConnections() {
      closeAllCalls += 1
    },
  }
  const shutdown = createGracefulShutdown(
    server,
    async () => {
      order.push('disconnect')
    },
    () => {
      assert.fail('Unexpected shutdown failure')
    },
  )

  await Promise.all([shutdown(), shutdown()])

  assert.deepEqual(order, ['close', 'closed', 'disconnect'])
  assert.equal(closeAllCalls, 0)
})

test('graceful shutdown forces connections closed after its timeout and still disconnects', async () => {
  let closeAllCalls = 0
  let disconnected = false
  const failures: string[] = []
  const server = {
    close(_callback: (error?: Error) => void) {},
    closeAllConnections() {
      closeAllCalls += 1
    },
  }
  const shutdown = createGracefulShutdown(
    server,
    async () => {
      disconnected = true
    },
    (failure) => failures.push(failure),
    5,
  )

  await shutdown()

  assert.equal(closeAllCalls, 1)
  assert.equal(disconnected, true)
  assert.deepEqual(failures, ['timeout'])
})

test('graceful shutdown reports MongoDB close failures without rejecting', async () => {
  const failures: string[] = []
  const server = {
    close(callback: (error?: Error) => void) {
      callback()
    },
    closeAllConnections() {},
  }
  const shutdown = createGracefulShutdown(
    server,
    async () => {
      throw new Error('test database close failure')
    },
    (failure) => failures.push(failure),
  )

  await assert.doesNotReject(shutdown())
  assert.deepEqual(failures, ['database-close'])
})
