import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { after, before, beforeEach, test } from 'node:test'
import express from 'express'
import jwt from 'jsonwebtoken'
import { MongoMemoryServer } from 'mongodb-memory-server'
import request from 'supertest'

const testJwtSecret = randomBytes(32).toString('hex')
const testPassword = randomBytes(32).toString('base64url')
const alternateTestPassword = randomBytes(32).toString('base64url')
const incorrectTestPassword = randomBytes(32).toString('base64url')
const managerTestPassword = randomBytes(32).toString('base64url')

let mongoServer: MongoMemoryServer
let app: typeof import('../src/app.ts').app
let User: typeof import('../src/models/User.ts').User
let connectToDatabase: typeof import('../src/database.ts').connectToDatabase
let runManagerSeed: typeof import('../src/seed-manager.ts').runManagerSeed
let authenticate: typeof import('../src/middleware/authenticate.ts').authenticate
let authorizeRoles: typeof import('../src/middleware/authorize.ts').authorizeRoles
let mongoose: typeof import('mongoose')
let bcrypt: typeof import('bcryptjs')

before(async () => {
  mongoServer = await MongoMemoryServer.create()
  process.env.MONGODB_URI = mongoServer.getUri()
  process.env.JWT_SECRET = testJwtSecret
  process.env.JWT_EXPIRY = '3600'

  const [appModule, databaseModule, userModule, seedModule, authModule, authorizeModule] =
    await Promise.all([
      import('../src/app.ts'),
      import('../src/database.ts'),
      import('../src/models/User.ts'),
      import('../src/seed-manager.ts'),
      import('../src/middleware/authenticate.ts'),
      import('../src/middleware/authorize.ts'),
    ])
  app = appModule.app
  connectToDatabase = databaseModule.connectToDatabase
  User = userModule.User
  runManagerSeed = seedModule.runManagerSeed
  authenticate = authModule.authenticate
  authorizeRoles = authorizeModule.authorizeRoles
  mongoose = await import('mongoose')
  bcrypt = await import('bcryptjs')
  await connectToDatabase()
})

beforeEach(async () => {
  await User.deleteMany({})
})

after(async () => {
  if (mongoose) {
    await mongoose.default.disconnect()
  }
  if (mongoServer) {
    await mongoServer.stop()
  }
})

test('connects to a valid MongoDB URI', () => {
  assert.equal(mongoose.default.connection.readyState, 1)
})

test('registration creates a normalized sales representative with a password hash', async () => {
  const managerAttempt = await request(app)
    .post('/api/auth/register')
    .send({
      name: 'Representative',
      email: 'rep@example.com',
      password: testPassword,
      role: 'MANAGER',
    })
  assert.equal(managerAttempt.status, 400)
  assert.equal(await User.countDocuments(), 0)

  const response = await request(app)
    .post('/api/auth/register')
    .send({
      name: 'Representative',
      email: 'Rep@Example.com',
      password: testPassword,
    })

  assert.equal(response.status, 201)
  assert.equal(response.body.user.role, 'SALES_REP')
  assert.equal(response.body.user.email, 'rep@example.com')
  assert.equal('passwordHash' in response.body.user, false)

  const storedUser = await User.findOne({ email: 'rep@example.com' }).select('+passwordHash')
  assert.ok(storedUser)
  assert.notEqual(storedUser.passwordHash, testPassword)
  assert.equal(await bcrypt.compare(testPassword, storedUser.passwordHash), true)
})

test('registration rejects duplicate emails without regard to case', async () => {
  const first = await request(app).post('/api/auth/register').send({
    name: 'Representative',
    email: 'rep@example.com',
    password: testPassword,
  })
  const duplicate = await request(app).post('/api/auth/register').send({
    name: 'Another Representative',
    email: 'REP@example.com',
    password: alternateTestPassword,
  })

  assert.equal(first.status, 201)
  assert.equal(duplicate.status, 409)
})

test('login accepts the correct password and rejects an incorrect one', async () => {
  await request(app).post('/api/auth/register').send({
    name: 'Representative',
    email: 'rep@example.com',
    password: testPassword,
  })

  const accepted = await request(app).post('/api/auth/login').send({
    email: 'REP@example.com',
    password: testPassword,
  })
  const rejected = await request(app).post('/api/auth/login').send({
    email: 'rep@example.com',
    password: incorrectTestPassword,
  })

  assert.equal(accepted.status, 200)
  assert.equal(typeof accepted.body.token, 'string')
  assert.equal('passwordHash' in accepted.body.user, false)
  assert.equal(rejected.status, 401)
  assert.equal(rejected.body.error, 'Invalid email or password.')
})

test('the protected current-user endpoint rejects missing, invalid and expired tokens', async () => {
  const created = await User.create({
    name: 'Representative',
    email: 'rep@example.com',
    passwordHash: await bcrypt.hash(testPassword, 12),
    role: 'SALES_REP',
  })
  const expiredToken = jwt.sign(
    { role: 'SALES_REP', exp: Math.floor(Date.now() / 1000) - 60 },
    testJwtSecret,
    { subject: created._id.toString() },
  )

  const missing = await request(app).get('/api/auth/me')
  const invalid = await request(app)
    .get('/api/auth/me')
    .set('Authorization', `Bearer ${randomBytes(32).toString('hex')}`)
  const expired = await request(app)
    .get('/api/auth/me')
    .set('Authorization', `Bearer ${expiredToken}`)

  assert.equal(missing.status, 401)
  assert.equal(invalid.status, 401)
  assert.equal(expired.status, 401)
})

test('the current-user endpoint returns only the authenticated user profile', async () => {
  await request(app).post('/api/auth/register').send({
    name: 'Representative',
    email: 'rep@example.com',
    password: testPassword,
  })
  const login = await request(app).post('/api/auth/login').send({
    email: 'rep@example.com',
    password: testPassword,
  })
  const response = await request(app)
    .get('/api/auth/me')
    .set('Authorization', `Bearer ${login.body.token}`)

  assert.equal(response.status, 200)
  assert.equal(response.body.user.email, 'rep@example.com')
  assert.equal(response.body.user.role, 'SALES_REP')
  assert.equal('passwordHash' in response.body.user, false)
})

test('role authorization returns 403 to a sales representative', async () => {
  await request(app).post('/api/auth/register').send({
    name: 'Representative',
    email: 'rep@example.com',
    password: testPassword,
  })
  const login = await request(app).post('/api/auth/login').send({
    email: 'rep@example.com',
    password: testPassword,
  })
  const managerOnlyApp = express()
  managerOnlyApp.get(
    '/manager',
    authenticate,
    authorizeRoles('MANAGER'),
    (_request, response) => response.sendStatus(204),
  )
  const response = await request(managerOnlyApp)
    .get('/manager')
    .set('Authorization', `Bearer ${login.body.token}`)

  assert.equal(response.status, 403)
})

test('manager seeding is idempotent and stores only a password hash', async () => {
  process.env.MANAGER_NAME = 'Seeded Manager'
  process.env.MANAGER_EMAIL = 'manager@example.com'
  process.env.MANAGER_PASSWORD = managerTestPassword

  assert.equal(await runManagerSeed(), 'created')
  assert.equal(await runManagerSeed(), 'exists')
  assert.equal(await User.countDocuments({ email: process.env.MANAGER_EMAIL }), 1)

  const storedManager = await User.findOne({ email: process.env.MANAGER_EMAIL }).select('+passwordHash')
  assert.ok(storedManager)
  assert.equal(storedManager.role, 'MANAGER')
  assert.equal(storedManager.passwordHash === managerTestPassword, false)
})

test('the existing health endpoint remains available', async () => {
  const response = await request(app).get('/api/health')
  assert.equal(response.status, 200)
  assert.deepEqual(response.body, { status: 'ok' })
})
