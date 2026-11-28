import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { after, before, beforeEach, test } from 'node:test'
import jwt from 'jsonwebtoken'
import { MongoMemoryReplSet } from 'mongodb-memory-server'
import request from 'supertest'

const testJwtSecret = randomBytes(32).toString('hex')
const testPassword = randomBytes(32).toString('base64url')

let mongoServer: MongoMemoryReplSet
let app: typeof import('../src/app.ts').app
let User: typeof import('../src/models/User.ts').User
let Company: typeof import('../src/models/Company.ts').Company
let Deal: typeof import('../src/models/Deal.ts').Deal
let connectToDatabase: typeof import('../src/database.ts').connectToDatabase
let mongoose: typeof import('mongoose')
let bcrypt: typeof import('bcryptjs')

before(async () => {
  mongoServer = await MongoMemoryReplSet.create({ replSet: { count: 1 } })
  process.env.MONGODB_URI = mongoServer.getUri()
  process.env.JWT_SECRET = testJwtSecret
  process.env.JWT_EXPIRY = '3600'

  const [appModule, databaseModule, userModule, companyModule, dealModule] =
    await Promise.all([
      import('../src/app.ts'),
      import('../src/database.ts'),
      import('../src/models/User.ts'),
      import('../src/models/Company.ts'),
      import('../src/models/Deal.ts'),
    ])
  app = appModule.app
  connectToDatabase = databaseModule.connectToDatabase
  User = userModule.User
  Company = companyModule.Company
  Deal = dealModule.Deal
  mongoose = await import('mongoose')
  bcrypt = await import('bcryptjs')
  await connectToDatabase()
  await Company.init()
  await Deal.init()
})

beforeEach(async () => {
  await Deal.deleteMany({})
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

async function createTestCompany(
  ownerSalesRepId: string,
  name = 'Northwind',
  archivedAt: Date | null = null,
) {
  return Company.create({
    name,
    industry: 'Software',
    website: `https://${name.toLowerCase().replace(/[^a-z0-9]/g, '')}.example`,
    ownerSalesRep: ownerSalesRepId,
    archivedAt,
  })
}

function dealDetails(companyId: string) {
  return {
    title: 'Annual renewal',
    value: '1234.5600',
    expectedCloseDate: '2030-10-25T00:00:00.000Z',
    companyId,
  }
}

function assertSafeDealResponse(deal: Record<string, unknown>): void {
  assert.deepEqual(Object.keys(deal).sort(), [
    'companyId',
    'createdAt',
    'expectedCloseDate',
    'id',
    'ownerSalesRepId',
    'title',
    'updatedAt',
    'value',
  ])
  for (const value of Object.values(deal)) {
    assert.equal(value === null || typeof value !== 'object', true)
  }
}

test('all Deal endpoints require authentication', async () => {
  const unauthenticatedRequests = await Promise.all([
    request(app).post('/api/deals').send({}),
    request(app).get('/api/deals'),
    request(app).get('/api/deals/not-a-deal-id'),
    request(app).patch('/api/deals/not-a-deal-id').send({}),
    request(app).delete('/api/deals/not-a-deal-id'),
  ])

  assert.deepEqual(
    unauthenticatedRequests.map((response) => response.status),
    [401, 401, 401, 401, 401],
  )
})

test('Deal validation rejects missing, malformed, out-of-range and unexpected values', async () => {
  const owner = await createTestUser('SALES_REP', 'deal-validation@example.com')
  const company = await createTestCompany(owner._id.toString())
  const authorization = `Bearer ${bearerToken(owner)}`
  const details = dealDetails(company._id.toString())

  const missingTitle = await request(app)
    .post('/api/deals')
    .set('Authorization', authorization)
    .send({ ...details, title: undefined })
  const missingValue = await request(app)
    .post('/api/deals')
    .set('Authorization', authorization)
    .send({
      title: details.title,
      expectedCloseDate: details.expectedCloseDate,
      companyId: details.companyId,
    })
  const missingExpectedCloseDate = await request(app)
    .post('/api/deals')
    .set('Authorization', authorization)
    .send({ title: details.title, value: details.value, companyId: details.companyId })
  const missingCompany = await request(app)
    .post('/api/deals')
    .set('Authorization', authorization)
    .send({
      title: details.title,
      value: details.value,
      expectedCloseDate: details.expectedCloseDate,
    })
  const numericValue = await request(app)
    .post('/api/deals')
    .set('Authorization', authorization)
    .send({ ...details, value: 1234.56 })
  const excessivePrecision = await request(app)
    .post('/api/deals')
    .set('Authorization', authorization)
    .send({ ...details, value: '12345678901234567890123456789012345' })
  const outOfRange = await request(app)
    .post('/api/deals')
    .set('Authorization', authorization)
    .send({ ...details, value: `1${'0'.repeat(7000)}` })
  const invalidDate = await request(app)
    .post('/api/deals')
    .set('Authorization', authorization)
    .send({ ...details, expectedCloseDate: 'not-a-date' })
  const invalidCompanyId = await request(app)
    .post('/api/deals')
    .set('Authorization', authorization)
    .send({ ...details, companyId: '0123456789ab' })
  const unexpectedLifecycleField = await request(app)
    .post('/api/deals')
    .set('Authorization', authorization)
    .send({ ...details, stage: 'WON' })
  const malformedDealId = await request(app)
    .get('/api/deals/not-a-deal-id')
    .set('Authorization', authorization)

  assert.equal(missingTitle.status, 400)
  assert.equal(missingValue.status, 400)
  assert.equal(missingExpectedCloseDate.status, 400)
  assert.equal(missingCompany.status, 400)
  assert.equal(numericValue.status, 400)
  assert.equal(excessivePrecision.status, 400)
  assert.equal(outOfRange.status, 400)
  assert.equal(invalidDate.status, 400)
  assert.equal(invalidCompanyId.status, 400)
  assert.equal(unexpectedLifecycleField.status, 400)
  assert.equal(malformedDealId.status, 400)
})

test('Deal API preserves Decimal128 values as exact strings', async () => {
  const owner = await createTestUser('SALES_REP', 'deal-decimal@example.com')
  const company = await createTestCompany(owner._id.toString())
  const authorization = `Bearer ${bearerToken(owner)}`

  const created = await request(app)
    .post('/api/deals')
    .set('Authorization', authorization)
    .send({ ...dealDetails(company._id.toString()), value: '0.1000' })
  const preciseValue = '1234567890123456789012345678901234'
  const updated = await request(app)
    .patch(`/api/deals/${created.body.deal?.id ?? 'missing'}`)
    .set('Authorization', authorization)
    .send({ value: preciseValue })

  assert.equal(created.status, 201)
  assert.equal(created.body.deal.value, '0.1000')
  assert.equal(updated.status, 200)
  assert.equal(updated.body.deal.value, preciseValue)

  const stored = await Deal.findById(created.body.deal.id)
  assert.ok(stored)
  assert.equal(stored.value.toString(), preciseValue)
})

test('Sales Reps own created Deals and Managers can assign valid owners', async () => {
  const manager = await createTestUser('MANAGER', 'deal-owner-manager@example.com')
  const owner = await createTestUser('SALES_REP', 'deal-owner-rep@example.com')
  const otherOwner = await createTestUser('SALES_REP', 'deal-other-owner@example.com')
  const company = await createTestCompany(otherOwner._id.toString())
  const managerAuthorization = `Bearer ${bearerToken(manager)}`

  const repCannotAssignOwner = await request(app)
    .post('/api/deals')
    .set('Authorization', `Bearer ${bearerToken(owner)}`)
    .send({ ...dealDetails(company._id.toString()), ownerSalesRepId: otherOwner._id.toString() })
  const createdByRep = await request(app)
    .post('/api/deals')
    .set('Authorization', `Bearer ${bearerToken(otherOwner)}`)
    .send(dealDetails(company._id.toString()))
  const missingManagerOwner = await request(app)
    .post('/api/deals')
    .set('Authorization', managerAuthorization)
    .send(dealDetails(company._id.toString()))
  const invalidManagerOwner = await request(app)
    .post('/api/deals')
    .set('Authorization', managerAuthorization)
    .send({
      ...dealDetails(company._id.toString()),
      ownerSalesRepId: manager._id.toString(),
    })
  const malformedManagerOwner = await request(app)
    .post('/api/deals')
    .set('Authorization', managerAuthorization)
    .send({
      ...dealDetails(company._id.toString()),
      ownerSalesRepId: 'not-an-object-id',
    })
  const nonexistentManagerOwner = await request(app)
    .post('/api/deals')
    .set('Authorization', managerAuthorization)
    .send({
      ...dealDetails(company._id.toString()),
      ownerSalesRepId: company._id.toString(),
    })
  const assignedByManager = await request(app)
    .post('/api/deals')
    .set('Authorization', managerAuthorization)
    .send({
      ...dealDetails(company._id.toString()),
      ownerSalesRepId: owner._id.toString(),
    })

  assert.equal(repCannotAssignOwner.status, 403)
  assert.equal(createdByRep.status, 201)
  assert.equal(createdByRep.body.deal.ownerSalesRepId, otherOwner._id.toString())
  assert.equal(missingManagerOwner.status, 400)
  assert.equal(invalidManagerOwner.status, 400)
  assert.equal(malformedManagerOwner.status, 400)
  assert.equal(nonexistentManagerOwner.status, 400)
  assert.equal(assignedByManager.status, 201)
  assert.equal(assignedByManager.body.deal.ownerSalesRepId, owner._id.toString())

  const repCannotTransfer = await request(app)
    .patch(`/api/deals/${assignedByManager.body.deal.id}`)
    .set('Authorization', `Bearer ${bearerToken(owner)}`)
    .send({ ownerSalesRepId: otherOwner._id.toString() })
  const managerCanTransfer = await request(app)
    .patch(`/api/deals/${assignedByManager.body.deal.id}`)
    .set('Authorization', managerAuthorization)
    .send({ ownerSalesRepId: otherOwner._id.toString() })

  assert.equal(repCannotTransfer.status, 403)
  assert.equal(managerCanTransfer.status, 200)
  assert.equal(managerCanTransfer.body.deal.ownerSalesRepId, otherOwner._id.toString())
})

test('Managers access all Deals while Sales Reps access only their own', async () => {
  const manager = await createTestUser('MANAGER', 'deal-access-manager@example.com')
  const owner = await createTestUser('SALES_REP', 'deal-access-owner@example.com')
  const otherOwner = await createTestUser('SALES_REP', 'deal-access-other@example.com')
  const ownerCompany = await createTestCompany(owner._id.toString(), 'Owner Company')
  const otherCompany = await createTestCompany(otherOwner._id.toString(), 'Other Company')
  const created = await request(app)
    .post('/api/deals')
    .set('Authorization', `Bearer ${bearerToken(owner)}`)
    .send(dealDetails(ownerCompany._id.toString()))
  const dealId = created.body.deal.id as string
  const otherRepAuthorization = `Bearer ${bearerToken(otherOwner)}`
  const otherRepList = await request(app)
    .get('/api/deals')
    .set('Authorization', otherRepAuthorization)
  const otherRepDetail = await request(app)
    .get(`/api/deals/${dealId}`)
    .set('Authorization', otherRepAuthorization)
  const otherRepUpdate = await request(app)
    .patch(`/api/deals/${dealId}`)
    .set('Authorization', otherRepAuthorization)
    .send({ title: 'Unauthorized update' })
  const managerList = await request(app)
    .get('/api/deals')
    .set('Authorization', `Bearer ${bearerToken(manager)}`)
  const managerDetail = await request(app)
    .get(`/api/deals/${dealId}`)
    .set('Authorization', `Bearer ${bearerToken(manager)}`)

  assert.equal(created.status, 201)
  assert.deepEqual(otherRepList.body.deals, [])
  assert.equal(otherRepDetail.status, 404)
  assert.equal(otherRepUpdate.status, 404)
  assert.equal(managerList.body.deals.length, 1)
  assert.equal(managerDetail.status, 200)
  assert.equal(managerDetail.body.deal.companyId, ownerCompany._id.toString())
  assert.notEqual(managerDetail.body.deal.companyId, otherCompany._id.toString())
})

test('Only Deal owners and Managers can delete Deals', async () => {
  const manager = await createTestUser('MANAGER', 'deal-delete-manager@example.com')
  const owner = await createTestUser('SALES_REP', 'deal-delete-owner@example.com')
  const otherOwner = await createTestUser('SALES_REP', 'deal-delete-other@example.com')
  const company = await createTestCompany(owner._id.toString())
  const created = await request(app)
    .post('/api/deals')
    .set('Authorization', `Bearer ${bearerToken(owner)}`)
    .send(dealDetails(company._id.toString()))
  const dealId = created.body.deal.id as string
  const deniedDelete = await request(app)
    .delete(`/api/deals/${dealId}`)
    .set('Authorization', `Bearer ${bearerToken(otherOwner)}`)
  const ownerDelete = await request(app)
    .delete(`/api/deals/${dealId}`)
    .set('Authorization', `Bearer ${bearerToken(owner)}`)

  assert.equal(deniedDelete.status, 404)
  assert.equal(ownerDelete.status, 204)
  assert.equal(await Deal.countDocuments(), 0)

  const recreated = await request(app)
    .post('/api/deals')
    .set('Authorization', `Bearer ${bearerToken(owner)}`)
    .send(dealDetails(company._id.toString()))
  const managerDelete = await request(app)
    .delete(`/api/deals/${recreated.body.deal.id}`)
    .set('Authorization', `Bearer ${bearerToken(manager)}`)

  assert.equal(managerDelete.status, 204)
  assert.equal(await Deal.countDocuments(), 0)
})

test('Deal creation and reassignment require an accessible active Company', async () => {
  const manager = await createTestUser('MANAGER', 'deal-company-manager@example.com')
  const owner = await createTestUser('SALES_REP', 'deal-company-owner@example.com')
  const otherOwner = await createTestUser('SALES_REP', 'deal-company-other@example.com')
  const ownerCompany = await createTestCompany(owner._id.toString(), 'Owner Company')
  const privateCompany = await createTestCompany(otherOwner._id.toString(), 'Private Company')
  const authorization = `Bearer ${bearerToken(owner)}`
  const inaccessibleCompany = await request(app)
    .post('/api/deals')
    .set('Authorization', authorization)
    .send(dealDetails(privateCompany._id.toString()))
  const missingCompany = await request(app)
    .post('/api/deals')
    .set('Authorization', authorization)
    .send(dealDetails('507f1f77bcf86cd799439011'))
  const invalidCompanyId = await request(app)
    .post('/api/deals')
    .set('Authorization', authorization)
    .send(dealDetails('not-an-object-id'))
  const created = await request(app)
    .post('/api/deals')
    .set('Authorization', authorization)
    .send(dealDetails(ownerCompany._id.toString()))

  const archivedOwnerCompany = await request(app)
    .post(`/api/companies/${ownerCompany._id}/archive`)
    .set('Authorization', `Bearer ${bearerToken(manager)}`)
  const archivedPrivateCompany = await request(app)
    .post(`/api/companies/${privateCompany._id}/archive`)
    .set('Authorization', `Bearer ${bearerToken(manager)}`)
  const archivedCreate = await request(app)
    .post('/api/deals')
    .set('Authorization', `Bearer ${bearerToken(manager)}`)
    .send({
      ...dealDetails(privateCompany._id.toString()),
      ownerSalesRepId: owner._id.toString(),
    })
  const archivedReassignment = await request(app)
    .patch(`/api/deals/${created.body.deal.id}`)
    .set('Authorization', authorization)
    .send({ companyId: ownerCompany._id.toString() })
  const unrelatedUpdate = await request(app)
    .patch(`/api/deals/${created.body.deal.id}`)
    .set('Authorization', authorization)
    .send({ title: 'Updated after Company archive' })

  assert.equal(inaccessibleCompany.status, 404)
  assert.equal(missingCompany.status, 404)
  assert.equal(invalidCompanyId.status, 400)
  assert.equal(created.status, 201)
  assert.equal(archivedOwnerCompany.status, 200)
  assert.equal(archivedPrivateCompany.status, 200)
  assert.equal(archivedCreate.status, 409)
  assert.equal(archivedReassignment.status, 409)
  assert.equal(unrelatedUpdate.status, 200)
  assert.equal(unrelatedUpdate.body.deal.companyId, ownerCompany._id.toString())
})

test('Archiving a Company leaves existing Deals unchanged and accessible', async () => {
  const manager = await createTestUser('MANAGER', 'deal-archive-manager@example.com')
  const owner = await createTestUser('SALES_REP', 'deal-archive-owner@example.com')
  const company = await createTestCompany(owner._id.toString())
  const created = await request(app)
    .post('/api/deals')
    .set('Authorization', `Bearer ${bearerToken(owner)}`)
    .send(dealDetails(company._id.toString()))
  const dealId = created.body.deal.id as string
  const beforeArchive = await Deal.findById(dealId)
  assert.ok(beforeArchive)
  const originalDeal = {
    title: beforeArchive.title,
    value: beforeArchive.value.toString(),
    expectedCloseDate: beforeArchive.expectedCloseDate.toISOString(),
    ownerSalesRep: beforeArchive.ownerSalesRep.toString(),
    company: beforeArchive.company.toString(),
    updatedAt: beforeArchive.updatedAt.toISOString(),
  }

  const archived = await request(app)
    .post(`/api/companies/${company._id}/archive`)
    .set('Authorization', `Bearer ${bearerToken(manager)}`)
  const afterArchive = await Deal.findById(dealId)
  const accessibleAfterArchive = await request(app)
    .get(`/api/deals/${dealId}`)
    .set('Authorization', `Bearer ${bearerToken(owner)}`)

  assert.equal(archived.status, 200)
  assert.ok(afterArchive)
  assert.deepEqual(
    {
      title: afterArchive.title,
      value: afterArchive.value.toString(),
      expectedCloseDate: afterArchive.expectedCloseDate.toISOString(),
      ownerSalesRep: afterArchive.ownerSalesRep.toString(),
      company: afterArchive.company.toString(),
      updatedAt: afterArchive.updatedAt.toISOString(),
    },
    originalDeal,
  )
  assert.equal(accessibleAfterArchive.status, 200)

  const unrelatedUpdate = await request(app)
    .patch(`/api/deals/${dealId}`)
    .set('Authorization', `Bearer ${bearerToken(owner)}`)
    .send({ title: 'Still editable' })
  assert.equal(unrelatedUpdate.status, 200)
  assert.equal(unrelatedUpdate.body.deal.companyId, company._id.toString())
})

test('PATCH rejects invalid, non-string, excessive-precision and out-of-range decimals', async () => {
  const owner = await createTestUser('SALES_REP', 'deal-patch-decimal-invalid@example.com')
  const company = await createTestCompany(owner._id.toString())
  const created = await request(app)
    .post('/api/deals')
    .set('Authorization', `Bearer ${bearerToken(owner)}`)
    .send(dealDetails(company._id.toString()))
  const dealId = created.body.deal.id as string
  const authorization = `Bearer ${bearerToken(owner)}`
  const invalidValues = [
    'not-a-decimal',
    1234.56,
    '12345678901234567890123456789012345',
    `1${'0'.repeat(7000)}`,
  ]

  assert.equal(created.status, 201)
  for (const value of invalidValues) {
    const response = await request(app)
      .patch(`/api/deals/${dealId}`)
      .set('Authorization', authorization)
      .send({ value })
    assert.equal(response.status, 400, `Expected ${String(value).slice(0, 40)} to be rejected`)
  }

  const unchanged = await Deal.findById(dealId)
  assert.ok(unchanged)
  assert.equal(unchanged.value.toString(), '1234.5600')
})

test('PATCH accepts Decimal128 boundary values and rejects scientific notation', async () => {
  const owner = await createTestUser('SALES_REP', 'deal-patch-decimal-boundaries@example.com')
  const company = await createTestCompany(owner._id.toString())
  const created = await request(app)
    .post('/api/deals')
    .set('Authorization', `Bearer ${bearerToken(owner)}`)
    .send(dealDetails(company._id.toString()))
  const dealId = created.body.deal.id as string
  const authorization = `Bearer ${bearerToken(owner)}`
  const validValues = [
    ['9999999999999999999999999999999999', '9999999999999999999999999999999999'],
    ['-123.4500', '-123.4500'],
    ['0000.00100', '0.00100'],
  ]

  assert.equal(created.status, 201)
  for (const [value, expected] of validValues) {
    const response = await request(app)
      .patch(`/api/deals/${dealId}`)
      .set('Authorization', authorization)
      .send({ value })
    assert.equal(response.status, 200)
    assert.equal(response.body.deal.value, expected)
  }

  const scientificNotation = await request(app)
    .patch(`/api/deals/${dealId}`)
    .set('Authorization', authorization)
    .send({ value: '1e3' })
  assert.equal(scientificNotation.status, 400)
})

test('Managers can reassign Deals only to valid Sales Representatives', async () => {
  const manager = await createTestUser('MANAGER', 'deal-patch-owner-manager@example.com')
  const owner = await createTestUser('SALES_REP', 'deal-patch-owner-current@example.com')
  const newOwner = await createTestUser('SALES_REP', 'deal-patch-owner-new@example.com')
  const company = await createTestCompany(owner._id.toString())
  const created = await request(app)
    .post('/api/deals')
    .set('Authorization', `Bearer ${bearerToken(owner)}`)
    .send(dealDetails(company._id.toString()))
  const dealId = created.body.deal.id as string
  const managerAuthorization = `Bearer ${bearerToken(manager)}`

  assert.equal(created.status, 201)
  const malformedOwner = await request(app)
    .patch(`/api/deals/${dealId}`)
    .set('Authorization', managerAuthorization)
    .send({ ownerSalesRepId: 'not-an-object-id' })
  const nonexistentOwner = await request(app)
    .patch(`/api/deals/${dealId}`)
    .set('Authorization', managerAuthorization)
    .send({ ownerSalesRepId: '507f1f77bcf86cd799439011' })
  const managerAsOwner = await request(app)
    .patch(`/api/deals/${dealId}`)
    .set('Authorization', managerAuthorization)
    .send({ ownerSalesRepId: manager._id.toString() })
  const reassigned = await request(app)
    .patch(`/api/deals/${dealId}`)
    .set('Authorization', managerAuthorization)
    .send({ ownerSalesRepId: newOwner._id.toString() })

  assert.equal(malformedOwner.status, 400)
  assert.equal(nonexistentOwner.status, 400)
  assert.equal(managerAsOwner.status, 400)
  assert.equal(reassigned.status, 200)
  assert.equal(reassigned.body.deal.ownerSalesRepId, newOwner._id.toString())
})

test('PATCH rejects unexpected fields and Sales Rep ownership changes', async () => {
  const owner = await createTestUser('SALES_REP', 'deal-patch-strict-owner@example.com')
  const otherOwner = await createTestUser('SALES_REP', 'deal-patch-strict-other@example.com')
  const company = await createTestCompany(owner._id.toString())
  const created = await request(app)
    .post('/api/deals')
    .set('Authorization', `Bearer ${bearerToken(owner)}`)
    .send(dealDetails(company._id.toString()))
  const dealId = created.body.deal.id as string
  const authorization = `Bearer ${bearerToken(owner)}`
  const unexpectedField = await request(app)
    .patch(`/api/deals/${dealId}`)
    .set('Authorization', authorization)
    .send({ stage: 'WON' })
  const ownershipChange = await request(app)
    .patch(`/api/deals/${dealId}`)
    .set('Authorization', authorization)
    .send({ ownerSalesRepId: otherOwner._id.toString() })

  assert.equal(unexpectedField.status, 400)
  assert.equal(ownershipChange.status, 403)
})

test('Deal ID validation distinguishes malformed IDs from valid missing IDs', async () => {
  const owner = await createTestUser('SALES_REP', 'deal-id-validation@example.com')
  const authorization = `Bearer ${bearerToken(owner)}`
  const missingDealId = '507f1f77bcf86cd799439011'

  const missingGet = await request(app)
    .get(`/api/deals/${missingDealId}`)
    .set('Authorization', authorization)
  const missingPatch = await request(app)
    .patch(`/api/deals/${missingDealId}`)
    .set('Authorization', authorization)
    .send({ title: 'Updated title' })
  const missingDelete = await request(app)
    .delete(`/api/deals/${missingDealId}`)
    .set('Authorization', authorization)

  assert.equal(missingGet.status, 404)
  assert.equal(missingPatch.status, 404)
  assert.equal(missingDelete.status, 404)

  const malformedGet = await request(app)
    .get('/api/deals/not-an-object-id')
    .set('Authorization', authorization)
  const malformedPatch = await request(app)
    .patch('/api/deals/not-an-object-id')
    .set('Authorization', authorization)
    .send({ title: 'Updated title' })
  const malformedDelete = await request(app)
    .delete('/api/deals/not-an-object-id')
    .set('Authorization', authorization)

  assert.equal(malformedGet.status, 400)
  assert.equal(malformedPatch.status, 400)
  assert.equal(malformedDelete.status, 400)
})

test('Deal API responses expose only safe scalar Deal fields', async () => {
  const owner = await createTestUser('SALES_REP', 'deal-response-safety@example.com')
  const company = await createTestCompany(owner._id.toString())
  const authorization = `Bearer ${bearerToken(owner)}`
  const created = await request(app)
    .post('/api/deals')
    .set('Authorization', authorization)
    .send(dealDetails(company._id.toString()))

  assert.equal(created.status, 201)
  assertSafeDealResponse(created.body.deal)

  const detail = await request(app)
    .get(`/api/deals/${created.body.deal.id}`)
    .set('Authorization', authorization)
  const list = await request(app).get('/api/deals').set('Authorization', authorization)
  const updated = await request(app)
    .patch(`/api/deals/${created.body.deal.id}`)
    .set('Authorization', authorization)
    .send({ title: 'Safe response update' })

  assert.equal(detail.status, 200)
  assert.equal(list.status, 200)
  assert.equal(updated.status, 200)
  assertSafeDealResponse(detail.body.deal)
  assert.equal(list.body.deals.length, 1)
  assertSafeDealResponse(list.body.deals[0])
  assertSafeDealResponse(updated.body.deal)
})

test('Owners and Managers can delete Deals after Company archival', async () => {
  const manager = await createTestUser('MANAGER', 'deal-archive-delete-manager@example.com')
  const owner = await createTestUser('SALES_REP', 'deal-archive-delete-owner@example.com')
  const company = await createTestCompany(owner._id.toString())
  const authorization = `Bearer ${bearerToken(owner)}`
  const firstDeal = await request(app)
    .post('/api/deals')
    .set('Authorization', authorization)
    .send(dealDetails(company._id.toString()))
  const secondDeal = await request(app)
    .post('/api/deals')
    .set('Authorization', authorization)
    .send({ ...dealDetails(company._id.toString()), title: 'Second deal' })
  const archived = await request(app)
    .post(`/api/companies/${company._id}/archive`)
    .set('Authorization', `Bearer ${bearerToken(manager)}`)

  assert.equal(firstDeal.status, 201)
  assert.equal(secondDeal.status, 201)
  assert.equal(archived.status, 200)

  const ownerDelete = await request(app)
    .delete(`/api/deals/${firstDeal.body.deal.id}`)
    .set('Authorization', authorization)
  const managerDelete = await request(app)
    .delete(`/api/deals/${secondDeal.body.deal.id}`)
    .set('Authorization', `Bearer ${bearerToken(manager)}`)

  assert.equal(ownerDelete.status, 204)
  assert.equal(managerDelete.status, 204)
  assert.equal(await Deal.countDocuments(), 0)
})
