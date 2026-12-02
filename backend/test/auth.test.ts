import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { after, before, beforeEach, test } from 'node:test'
import express from 'express'
import jwt from 'jsonwebtoken'
import { MongoMemoryReplSet } from 'mongodb-memory-server'
import request from 'supertest'

const testJwtSecret = randomBytes(32).toString('hex')
const testPassword = randomBytes(32).toString('base64url')
const alternateTestPassword = randomBytes(32).toString('base64url')
const incorrectTestPassword = randomBytes(32).toString('base64url')
const managerTestPassword = randomBytes(32).toString('base64url')

let mongoServer: MongoMemoryReplSet
let app: typeof import('../src/app.ts').app
let User: typeof import('../src/models/User.ts').User
let Company: typeof import('../src/models/Company.ts').Company
let connectToDatabase: typeof import('../src/database.ts').connectToDatabase
let runManagerSeed: typeof import('../src/seed-manager.ts').runManagerSeed
let authenticate: typeof import('../src/middleware/authenticate.ts').authenticate
let authorizeRoles: typeof import('../src/middleware/authorize.ts').authorizeRoles
let mongoose: typeof import('mongoose')
let bcrypt: typeof import('bcryptjs')

before(async () => {
  mongoServer = await MongoMemoryReplSet.create({ replSet: { count: 1 } })
  process.env.MONGODB_URI = mongoServer.getUri()
  process.env.JWT_SECRET = testJwtSecret
  process.env.JWT_EXPIRY = '3600'

  const [
    appModule,
    databaseModule,
    userModule,
    companyModule,
    seedModule,
    authModule,
    authorizeModule,
  ] = await Promise.all([
    import('../src/app.ts'),
    import('../src/database.ts'),
    import('../src/models/User.ts'),
    import('../src/models/Company.ts'),
    import('../src/seed-manager.ts'),
    import('../src/middleware/authenticate.ts'),
    import('../src/middleware/authorize.ts'),
  ])
  app = appModule.app
  connectToDatabase = databaseModule.connectToDatabase
  User = userModule.User
  Company = companyModule.Company
  runManagerSeed = seedModule.runManagerSeed
  authenticate = authModule.authenticate
  authorizeRoles = authorizeModule.authorizeRoles
  mongoose = await import('mongoose')
  bcrypt = await import('bcryptjs')
  await connectToDatabase()
})

beforeEach(async () => {
  await Company.deleteMany({})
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

async function createTestUser(role: 'MANAGER' | 'SALES_REP', email: string) {
  return User.create({
    name: role === 'MANAGER' ? 'Test Manager' : 'Test Sales Rep',
    email,
    passwordHash: await bcrypt.hash(testPassword, 4),
    role,
  })
}

function bearerToken(user: {
  _id: { toString(): string }
  role: 'MANAGER' | 'SALES_REP'
}): string {
  return jwt.sign({ role: user.role }, testJwtSecret, { subject: user._id.toString() })
}

const companyDetails = {
  name: 'Northwind',
  industry: 'Software',
  website: 'https://northwind.example',
}

test('connects to a valid MongoDB URI and initializes Company indexes', async () => {
  assert.equal(mongoose.default.connection.readyState, 1)
  const indexes = await Company.collection.indexes()
  assert.ok(indexes.some((index) => index.name === 'ownerSalesRep_1_archivedAt_1'))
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

test('Sales Rep ownership options require authentication', async () => {
  const response = await request(app).get('/api/users/sales-reps')

  assert.equal(response.status, 401)
})

test('Sales Reps cannot retrieve Company ownership options', async () => {
  const salesRep = await createTestUser('SALES_REP', 'ownership-options-rep@example.com')
  const response = await request(app)
    .get('/api/users/sales-reps')
    .set('Authorization', `Bearer ${bearerToken(salesRep)}`)

  assert.equal(response.status, 403)
})

test('Managers receive only safe Sales Rep ownership options', async () => {
  const manager = await createTestUser('MANAGER', 'ownership-options-manager@example.com')
  await createTestUser('MANAGER', 'ownership-options-other-manager@example.com')
  const firstRep = await createTestUser('SALES_REP', 'ownership-options-first@example.com')
  const secondRep = await createTestUser('SALES_REP', 'ownership-options-second@example.com')

  const response = await request(app)
    .get('/api/users/sales-reps')
    .set('Authorization', `Bearer ${bearerToken(manager)}`)

  assert.equal(response.status, 200)
  const users = response.body.users as Array<{ id: string; name: string; email: string }>
  assert.deepEqual(
    users.map((user) => user.id).sort(),
    [firstRep._id.toString(), secondRep._id.toString()].sort(),
  )
  for (const user of users) {
    assert.deepEqual(Object.keys(user).sort(), ['email', 'id', 'name'])
    assert.equal('passwordHash' in user, false)
  }
})

test('Sales Rep ownership options return an empty array when none exist', async () => {
  const manager = await createTestUser('MANAGER', 'ownership-options-empty@example.com')
  const response = await request(app)
    .get('/api/users/sales-reps')
    .set('Authorization', `Bearer ${bearerToken(manager)}`)

  assert.equal(response.status, 200)
  assert.deepEqual(response.body, { users: [] })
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

test('company validation rejects missing, malformed and unknown fields', async () => {
  const salesRep = await createTestUser('SALES_REP', 'company-validation@example.com')
  const authorization = `Bearer ${bearerToken(salesRep)}`

  const missingWebsite = await request(app)
    .post('/api/companies')
    .set('Authorization', authorization)
    .send({ name: companyDetails.name, industry: companyDetails.industry })
  const malformedWebsite = await request(app)
    .post('/api/companies')
    .set('Authorization', authorization)
    .send({ ...companyDetails, website: 'not-a-url' })
  const unknownField = await request(app)
    .post('/api/companies')
    .set('Authorization', authorization)
    .send({ ...companyDetails, extra: 'not allowed' })
  const emptyUpdate = await request(app)
    .patch('/api/companies/507f1f77bcf86cd799439011')
    .set('Authorization', authorization)
    .send({})
  const malformedId = await request(app)
    .get('/api/companies/not-an-object-id')
    .set('Authorization', authorization)
  const overlongPatch = await request(app)
    .patch('/api/companies/507f1f77bcf86cd799439011')
    .set('Authorization', authorization)
    .send({ name: 'C'.repeat(201) })
  const nonCanonicalObjectId = await request(app)
    .get('/api/companies/0123456789ab')
    .set('Authorization', authorization)

  assert.equal(missingWebsite.status, 400)
  assert.equal(malformedWebsite.status, 400)
  assert.equal(unknownField.status, 400)
  assert.equal(emptyUpdate.status, 400)
  assert.equal(malformedId.status, 400)
  assert.equal(nonCanonicalObjectId.status, 400)
  assert.equal(overlongPatch.status, 400)
})

test('sales representatives create companies for themselves and only see their own', async () => {
  const manager = await createTestUser('MANAGER', 'company-manager-access@example.com')
  const owner = await createTestUser('SALES_REP', 'company-owner@example.com')
  const otherRep = await createTestUser('SALES_REP', 'company-other@example.com')
  const attemptedOwnerAssignment = await request(app)
    .post('/api/companies')
    .set('Authorization', `Bearer ${bearerToken(owner)}`)
    .send({ ...companyDetails, ownerSalesRepId: otherRep._id.toString() })
  const created = await request(app)
    .post('/api/companies')
    .set('Authorization', `Bearer ${bearerToken(owner)}`)
    .send(companyDetails)

  const privateCompany = await Company.create({
    ...companyDetails,
    name: 'Private Company',
    ownerSalesRep: otherRep._id,
  })
  const list = await request(app)
    .get('/api/companies')
    .set('Authorization', `Bearer ${bearerToken(owner)}`)
  const inaccessible = await request(app)
    .get(`/api/companies/${privateCompany._id}`)
    .set('Authorization', `Bearer ${bearerToken(owner)}`)
  const managerList = await request(app)
    .get('/api/companies')
    .set('Authorization', `Bearer ${bearerToken(manager)}`)
  const managerCanReadPrivateCompany = await request(app)
    .get(`/api/companies/${privateCompany._id}`)
    .set('Authorization', `Bearer ${bearerToken(manager)}`)

  assert.equal(attemptedOwnerAssignment.status, 403)
  assert.equal(created.status, 201)
  assert.equal(created.body.company.ownerSalesRepId, owner._id.toString())
  assert.equal(created.body.company.archivedAt, null)
  assert.equal(list.status, 200)
  assert.deepEqual(list.body.companies.map((company: { id: string }) => company.id), [
    created.body.company.id,
  ])
  assert.equal(inaccessible.status, 404)
  assert.equal(managerList.body.companies.length, 2)
  assert.equal(managerCanReadPrivateCompany.status, 200)
})

test('managers assign and transfer company ownership; sales reps can edit but not transfer', async () => {
  const manager = await createTestUser('MANAGER', 'company-manager@example.com')
  const firstOwner = await createTestUser('SALES_REP', 'company-first-owner@example.com')
  const secondOwner = await createTestUser('SALES_REP', 'company-second-owner@example.com')
  const managerAuthorization = `Bearer ${bearerToken(manager)}`

  const missingOwner = await request(app)
    .post('/api/companies')
    .set('Authorization', managerAuthorization)
    .send(companyDetails)
  const invalidOwner = await request(app)
    .post('/api/companies')
    .set('Authorization', managerAuthorization)
    .send({ ...companyDetails, ownerSalesRepId: manager._id.toString() })
  const created = await request(app)
    .post('/api/companies')
    .set('Authorization', managerAuthorization)
    .send({ ...companyDetails, ownerSalesRepId: firstOwner._id.toString() })

  assert.equal(missingOwner.status, 400)
  assert.equal(invalidOwner.status, 400)
  assert.equal(created.status, 201)
  assert.equal(created.body.company.ownerSalesRepId, firstOwner._id.toString())

  const ownerAuthorization = `Bearer ${bearerToken(firstOwner)}`
  const edited = await request(app)
    .patch(`/api/companies/${created.body.company.id}`)
    .set('Authorization', ownerAuthorization)
    .send({ name: 'Updated Northwind' })
  const deniedTransfer = await request(app)
    .patch(`/api/companies/${created.body.company.id}`)
    .set('Authorization', ownerAuthorization)
    .send({ ownerSalesRepId: secondOwner._id.toString() })
  const transferred = await request(app)
    .patch(`/api/companies/${created.body.company.id}`)
    .set('Authorization', managerAuthorization)
    .send({ ownerSalesRepId: secondOwner._id.toString() })
  const newOwnerCanRead = await request(app)
    .get(`/api/companies/${created.body.company.id}`)
    .set('Authorization', `Bearer ${bearerToken(secondOwner)}`)

  assert.equal(edited.status, 200)
  assert.equal(edited.body.company.name, 'Updated Northwind')
  assert.equal(deniedTransfer.status, 403)
  assert.equal(transferred.status, 200)
  assert.equal(transferred.body.company.ownerSalesRepId, secondOwner._id.toString())
  assert.equal(newOwnerCanRead.status, 200)
})

test('managers can access all companies and only managers can archive or restore', async () => {
  const manager = await createTestUser('MANAGER', 'archive-manager@example.com')
  const owner = await createTestUser('SALES_REP', 'archive-owner@example.com')
  const created = await request(app)
    .post('/api/companies')
    .set('Authorization', `Bearer ${bearerToken(owner)}`)
    .send(companyDetails)
  const companyId = created.body.company.id as string
  const ownerAuthorization = `Bearer ${bearerToken(owner)}`
  const managerAuthorization = `Bearer ${bearerToken(manager)}`

  const deniedArchive = await request(app)
    .post(`/api/companies/${companyId}/archive`)
    .set('Authorization', ownerAuthorization)
  const archived = await request(app)
    .post(`/api/companies/${companyId}/archive`)
    .set('Authorization', managerAuthorization)
  const ownerCannotReadArchived = await request(app)
    .get(`/api/companies/${companyId}`)
    .set('Authorization', ownerAuthorization)
  const ownerCannotRestore = await request(app)
    .post(`/api/companies/${companyId}/restore`)
    .set('Authorization', ownerAuthorization)
  const managersCanReadArchived = await request(app)
    .get(`/api/companies/${companyId}`)
    .set('Authorization', managerAuthorization)
  const managerList = await request(app)
    .get('/api/companies')
    .set('Authorization', managerAuthorization)
  const restored = await request(app)
    .post(`/api/companies/${companyId}/restore`)
    .set('Authorization', managerAuthorization)
  const ownerCanReadRestored = await request(app)
    .get(`/api/companies/${companyId}`)
    .set('Authorization', ownerAuthorization)

  assert.equal(created.status, 201)
  assert.equal(deniedArchive.status, 403)
  assert.equal(archived.status, 200)
  assert.equal(typeof archived.body.company.archivedAt, 'string')
  assert.equal(ownerCannotReadArchived.status, 404)
  assert.equal(ownerCannotRestore.status, 403)
  assert.equal(managersCanReadArchived.status, 200)
  assert.equal(managerList.body.companies.length, 1)
  assert.notEqual(managerList.body.companies[0].archivedAt, null)
  assert.equal(restored.status, 200)
  assert.equal(restored.body.company.archivedAt, null)
  assert.equal(ownerCanReadRestored.status, 200)
})

test('archiving and restoring a company preserves its business fields', async () => {
  const manager = await createTestUser('MANAGER', 'archive-fields-manager@example.com')
  const owner = await createTestUser('SALES_REP', 'archive-fields-owner@example.com')
  const created = await request(app)
    .post('/api/companies')
    .set('Authorization', `Bearer ${bearerToken(owner)}`)
    .send(companyDetails)
  const companyId = created.body.company.id as string
  const managerAuthorization = `Bearer ${bearerToken(manager)}`

  const archived = await request(app)
    .post(`/api/companies/${companyId}/archive`)
    .set('Authorization', managerAuthorization)
  const restored = await request(app)
    .post(`/api/companies/${companyId}/restore`)
    .set('Authorization', managerAuthorization)

  const businessFields = (company: {
    name: string
    industry: string
    website: string
    ownerSalesRepId: string
  }) => ({
    name: company.name,
    industry: company.industry,
    website: company.website,
    ownerSalesRepId: company.ownerSalesRepId,
  })

  assert.equal(created.status, 201)
  assert.equal(archived.status, 200)
  assert.equal(restored.status, 200)
  assert.deepEqual(businessFields(archived.body.company), businessFields(created.body.company))
  assert.deepEqual(businessFields(restored.body.company), businessFields(created.body.company))
})

test('all Company endpoints require authentication', async () => {
  const companyId = '507f1f77bcf86cd799439011'
  const unauthenticatedResponses = await Promise.all([
    request(app).get('/api/companies'),
    request(app).post('/api/companies').send(companyDetails),
    request(app).get(`/api/companies/${companyId}`),
    request(app).patch(`/api/companies/${companyId}`).send({ name: 'Updated Northwind' }),
    request(app).post(`/api/companies/${companyId}/archive`),
    request(app).post(`/api/companies/${companyId}/restore`),
  ])

  assert.deepEqual(
    unauthenticatedResponses.map((response) => response.status),
    [401, 401, 401, 401, 401, 401],
  )
})
