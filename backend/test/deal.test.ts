import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { after, before, beforeEach, test } from 'node:test'
import jwt from 'jsonwebtoken'
import { MongoMemoryReplSet } from 'mongodb-memory-server'
import request from 'supertest'
import type { DealStage } from '../src/types/dealLifecycle.ts'
import { validateDealStageTransition } from '../src/types/dealLifecycle.ts'

type SupertestResponse = Awaited<ReturnType<ReturnType<typeof request>['get']>>

const testJwtSecret = randomBytes(32).toString('hex')
const testPassword = randomBytes(32).toString('base64url')

let mongoServer: MongoMemoryReplSet
let app: typeof import('../src/app.ts').app
let User: typeof import('../src/models/User.ts').User
let Company: typeof import('../src/models/Company.ts').Company
let Deal: typeof import('../src/models/Deal.ts').Deal
let DealActivity: typeof import('../src/models/DealActivity.ts').DealActivity
let DealCollaborator: typeof import('../src/models/DealCollaborator.ts').DealCollaborator
let CompanyCollaborator: typeof import('../src/models/CompanyCollaborator.ts').CompanyCollaborator
let connectToDatabase: typeof import('../src/database.ts').connectToDatabase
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
    dealModule,
    dealActivityModule,
    dealCollaboratorModule,
    companyCollaboratorModule,
  ] = await Promise.all([
    import('../src/app.ts'),
    import('../src/database.ts'),
    import('../src/models/User.ts'),
    import('../src/models/Company.ts'),
    import('../src/models/Deal.ts'),
    import('../src/models/DealActivity.ts'),
    import('../src/models/DealCollaborator.ts'),
    import('../src/models/CompanyCollaborator.ts'),
  ])
  app = appModule.app
  connectToDatabase = databaseModule.connectToDatabase
  User = userModule.User
  Company = companyModule.Company
  Deal = dealModule.Deal
  DealActivity = dealActivityModule.DealActivity
  DealCollaborator = dealCollaboratorModule.DealCollaborator
  CompanyCollaborator = companyCollaboratorModule.CompanyCollaborator
  mongoose = await import('mongoose')
  bcrypt = await import('bcryptjs')
  await connectToDatabase()
  await Company.init()
  await Deal.init()
})

beforeEach(async () => {
  await CompanyCollaborator.deleteMany({})
  await DealCollaborator.deleteMany({})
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

async function createDealAtStage(
  ownerSalesRepId: string,
  companyId: string,
  stage: DealStage,
) {
  return Deal.create({
    title: 'Stage transition test Deal',
    value: mongoose.default.Types.Decimal128.fromString('10.00'),
    expectedCloseDate: new Date('2030-10-25T00:00:00.000Z'),
    ownerSalesRep: ownerSalesRepId,
    company: companyId,
    stage,
  })
}

async function createDiscoveryDeal(
  ownerSalesRepId: string,
  companyId: string,
  options: {
    id?: string
    title?: string
    value?: string
    expectedCloseDate?: Date
    stage?: DealStage
  } = {},
) {
  return Deal.create({
    ...(options.id ? { _id: new mongoose.default.Types.ObjectId(options.id) } : {}),
    title: options.title ?? 'Discovery Deal',
    value: mongoose.default.Types.Decimal128.fromString(options.value ?? '10.00'),
    expectedCloseDate: options.expectedCloseDate ?? new Date('2030-10-25T00:00:00.000Z'),
    ownerSalesRep: ownerSalesRepId,
    company: companyId,
    stage: options.stage ?? 'NEW',
  })
}

async function setCollectionValidator(
  collectionName: string,
  validator: Record<string, unknown>,
): Promise<void> {
  const database = mongoose.default.connection.db
  assert.ok(database)
  await database.command({ collMod: collectionName, validator })
}

function dealDetails(companyId: string) {
  return {
    title: 'Annual renewal',
    value: '1234.5600',
    expectedCloseDate: '2030-10-25T00:00:00.000Z',
    companyId,
  }
}

function assertSafeDealResponse(
  deal: Record<string, unknown>,
  includesCompanyName = false,
): void {
  const expectedKeys = [
    'companyId',
    'createdAt',
    'expectedCloseDate',
    'id',
    'ownerSalesRepId',
    'stage',
    'stageBeforeClosure',
    'title',
    'updatedAt',
    'value',
  ]
  if (includesCompanyName) {
    expectedKeys.push('companyName')
  }
  assert.deepEqual(Object.keys(deal).sort(), expectedKeys.sort())
  for (const value of Object.values(deal)) {
    assert.equal(value === null || typeof value !== 'object', true)
  }
}

test('all Deal endpoints require authentication', async () => {
  const unauthenticatedRequests = await Promise.all([
    request(app).post('/api/deals').send({}),
    request(app).get('/api/deals'),
    request(app).post('/api/deals/bulk/reassign').send({}),
    request(app).post('/api/deals/bulk/stage').send({}),
    request(app).get('/api/deals/export.csv'),
    request(app).get('/api/deals/not-a-deal-id'),
    request(app).patch('/api/deals/not-a-deal-id').send({}),
    request(app).patch('/api/deals/not-a-deal-id/stage').send({ stage: 'QUALIFIED' }),
    request(app).post('/api/deals/not-a-deal-id/reopen').send({}),
    request(app).post('/api/deals/not-a-deal-id/notes').send({ note: 'note' }),
    request(app).get('/api/deals/not-a-deal-id/activity'),
    request(app).delete('/api/deals/not-a-deal-id'),
  ])

  assert.deepEqual(
    unauthenticatedRequests.map((response) => response.status),
    [401, 401, 401, 401, 401, 401, 401, 401, 401, 401, 401, 401],
  )
})

test('Deal schema initializes the required compound query indexes', async () => {
  const indexes = await Deal.collection.indexes()
  const indexNames = indexes.map((index) => index.name)

  assert.ok(indexNames.includes('ownerSalesRep_1_updatedAt_-1'))
  assert.ok(indexNames.includes('stage_1_expectedCloseDate_1'))
  assert.ok(indexNames.includes('ownerSalesRep_1'))
  assert.ok(indexNames.includes('stage_1'))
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
  const negativeValue = await request(app)
    .post('/api/deals')
    .set('Authorization', authorization)
    .send({ ...details, value: '-0.01' })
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
  assert.equal(negativeValue.status, 400)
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

test('Deal creation records exactly one DEAL_CREATED activity with the authenticated actor', async () => {
  const manager = await createTestUser('MANAGER', 'deal-activity-create-manager@example.com')
  const owner = await createTestUser('SALES_REP', 'deal-activity-create-owner@example.com')
  const company = await createTestCompany(owner._id.toString())
  const created = await request(app)
    .post('/api/deals')
    .set('Authorization', `Bearer ${bearerToken(manager)}`)
    .send({
      ...dealDetails(company._id.toString()),
      ownerSalesRepId: owner._id.toString(),
    })

  assert.equal(created.status, 201)
  const activities = await DealActivity.find({ deal: created.body.deal.id })
  assert.equal(activities.length, 1)
  assert.equal(activities[0].deal.toString(), created.body.deal.id)
  assert.equal(activities[0].actor.toString(), manager._id.toString())
  assert.equal(activities[0].type, 'DEAL_CREATED')
  assert.equal(activities[0].fromStage, null)
  assert.equal(activities[0].toStage, 'NEW')
  assert.equal(activities[0].reason, null)
  assert.equal(activities[0].note, null)
  assert.equal(activities[0].previousOwner, null)
  assert.equal(activities[0].newOwner.toString(), owner._id.toString())
})

test('Deal creation rolls back when DEAL_CREATED activity persistence fails', async () => {
  const owner = await createTestUser('SALES_REP', 'deal-activity-rollback-owner@example.com')
  const company = await createTestCompany(owner._id.toString())
  const responsePromise = (async () => {
    await setCollectionValidator(DealActivity.collection.name, {
      type: { $in: ['REJECTED_BY_TEST_VALIDATOR'] },
    })
    try {
      return await request(app)
        .post('/api/deals')
        .set('Authorization', `Bearer ${bearerToken(owner)}`)
        .send(dealDetails(company._id.toString()))
    } finally {
      await setCollectionValidator(DealActivity.collection.name, {})
    }
  })()
  const response = await responsePromise

  assert.equal(response.status, 500)
  assert.equal(await Deal.countDocuments({ ownerSalesRep: owner._id }), 0)
  assert.equal(await DealActivity.countDocuments({ actor: owner._id }), 0)
})

test('Deal creation failure does not create a DEAL_CREATED activity', async () => {
  const owner = await createTestUser('SALES_REP', 'deal-activity-deal-failure-owner@example.com')
  const company = await createTestCompany(owner._id.toString())
  let response: SupertestResponse
  await setCollectionValidator(Deal.collection.name, {
    title: { $in: ['REJECTED_BY_TEST_VALIDATOR'] },
  })
  try {
    response = await request(app)
      .post('/api/deals')
      .set('Authorization', `Bearer ${bearerToken(owner)}`)
      .send(dealDetails(company._id.toString()))
  } finally {
    await setCollectionValidator(Deal.collection.name, {})
  }

  assert.equal(response.status, 500)
  assert.equal(await Deal.countDocuments({ ownerSalesRep: owner._id }), 0)
  assert.equal(await DealActivity.countDocuments({ actor: owner._id }), 0)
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

test('Deal discovery preserves Manager, owner, and collaborator visibility in totals', async () => {
  const manager = await createTestUser('MANAGER', 'deal-discovery-access-manager@example.com')
  const owner = await createTestUser('SALES_REP', 'deal-discovery-access-owner@example.com')
  const otherOwner = await createTestUser('SALES_REP', 'deal-discovery-access-other@example.com')
  const viewer = await createTestUser('SALES_REP', 'deal-discovery-access-viewer@example.com')
  const editor = await createTestUser('SALES_REP', 'deal-discovery-access-editor@example.com')
  const unrelated = await createTestUser('SALES_REP', 'deal-discovery-access-unrelated@example.com')
  const ownerCompany = await createTestCompany(owner._id.toString(), 'Discovery Owner Company')
  const otherCompany = await createTestCompany(otherOwner._id.toString(), 'Discovery Other Company')
  const ownDeal = await createDiscoveryDeal(owner._id.toString(), ownerCompany._id.toString())
  const viewDeal = await createDiscoveryDeal(otherOwner._id.toString(), otherCompany._id.toString())
  const editDeal = await createDiscoveryDeal(otherOwner._id.toString(), otherCompany._id.toString())
  const hiddenDeal = await createDiscoveryDeal(otherOwner._id.toString(), otherCompany._id.toString())
  await DealCollaborator.create([
    { deal: viewDeal._id, salesRep: viewer._id, permission: 'VIEW' },
    { deal: editDeal._id, salesRep: editor._id, permission: 'EDIT' },
  ])

  const listFor = async (user: typeof manager) =>
    request(app).get('/api/deals').set('Authorization', `Bearer ${bearerToken(user)}`)
  const managerList = await listFor(manager)
  const ownerList = await listFor(owner)
  const viewerList = await listFor(viewer)
  const editorList = await listFor(editor)
  const unrelatedList = await listFor(unrelated)
  const unrelatedCompanySearch = await request(app)
    .get('/api/deals')
    .query({ search: 'Discovery Other Company' })
    .set('Authorization', `Bearer ${bearerToken(unrelated)}`)
  const viewerCompanySearch = await request(app)
    .get('/api/deals')
    .query({ search: 'Discovery Other Company' })
    .set('Authorization', `Bearer ${bearerToken(viewer)}`)

  assert.equal(managerList.body.pagination.total, 4)
  assert.deepEqual(
    managerList.body.deals.map((deal: { id: string }) => deal.id).sort(),
    [ownDeal, viewDeal, editDeal, hiddenDeal].map((deal) => deal._id.toString()).sort(),
  )
  assert.deepEqual(
    [...new Set(managerList.body.deals.map((deal: { companyName: string }) => deal.companyName))]
      .sort(),
    ['Discovery Other Company', 'Discovery Owner Company'],
  )
  assert.deepEqual(ownerList.body.deals.map((deal: { id: string }) => deal.id), [
    ownDeal._id.toString(),
  ])
  assert.deepEqual(viewerList.body.deals.map((deal: { id: string }) => deal.id), [
    viewDeal._id.toString(),
  ])
  assert.deepEqual(editorList.body.deals.map((deal: { id: string }) => deal.id), [
    editDeal._id.toString(),
  ])
  assert.equal(unrelatedList.body.pagination.total, 0)
  assert.deepEqual(unrelatedList.body.deals, [])
  assert.equal(unrelatedCompanySearch.body.pagination.total, 0)
  assert.deepEqual(unrelatedCompanySearch.body.deals, [])
  assert.equal(viewerCompanySearch.body.pagination.total, 1)
  assert.deepEqual(viewerCompanySearch.body.deals.map((deal: { id: string }) => deal.id), [
    viewDeal._id.toString(),
  ])
})

test('Deal discovery searches titles and Company names and combines filters server-side', async () => {
  const manager = await createTestUser('MANAGER', 'deal-discovery-filters-manager@example.com')
  const ownerA = await createTestUser('SALES_REP', 'deal-discovery-filters-owner-a@example.com')
  const ownerB = await createTestUser('SALES_REP', 'deal-discovery-filters-owner-b@example.com')
  const acme = await createTestCompany(ownerA._id.toString(), 'Acme Northern')
  const globex = await createTestCompany(ownerB._id.toString(), 'Globex West')

  const annualDeal = await createDiscoveryDeal(ownerA._id.toString(), acme._id.toString(), {
    title: 'Annual Renewal',
    stage: 'PROPOSAL',
  })
  const wonDeal = await createDiscoveryDeal(ownerB._id.toString(), acme._id.toString(), {
    title: 'Won Expansion',
    stage: 'WON',
  })
  const globexDeal = await createDiscoveryDeal(ownerB._id.toString(), globex._id.toString(), {
    title: 'Proposal Review',
    stage: 'PROPOSAL',
  })
  const acmeProposal = await createDiscoveryDeal(ownerB._id.toString(), acme._id.toString(), {
    title: 'Proposal Renewal',
    stage: 'PROPOSAL',
  })
  const authorization = `Bearer ${bearerToken(manager)}`
  const list = (query: Record<string, string>) =>
    request(app).get('/api/deals').query(query).set('Authorization', authorization)

  const titleSearch = await list({ search: 'aNnUaL' })
  const companySearch = await list({ search: 'cMe nOr' })
  const companyFilter = await list({ companyId: acme._id.toString() })
  const stageFilter = await list({ stage: 'PROPOSAL' })
  const ownerFilter = await list({ ownerSalesRepId: ownerB._id.toString() })
  const combined = await list({
    search: 'rEnEwAl',
    companyId: acme._id.toString(),
    stage: 'PROPOSAL',
    ownerSalesRepId: ownerB._id.toString(),
  })

  assert.deepEqual(titleSearch.body.deals.map((deal: { id: string }) => deal.id), [
    annualDeal._id.toString(),
  ])
  assert.deepEqual(
    companySearch.body.deals.map((deal: { id: string }) => deal.id).sort(),
    [annualDeal, wonDeal, acmeProposal].map((deal) => deal._id.toString()).sort(),
  )
  assert.equal(companyFilter.body.pagination.total, 3)
  assert.equal(stageFilter.body.pagination.total, 3)
  assert.deepEqual(
    ownerFilter.body.deals.map((deal: { id: string }) => deal.id).sort(),
    [wonDeal, globexDeal, acmeProposal].map((deal) => deal._id.toString()).sort(),
  )
  assert.equal(combined.body.pagination.total, 1)
  assert.equal(combined.body.deals[0].id, acmeProposal._id.toString())
})

test('Deal discovery sorts Decimal128, dates, and updates with stable pagination', async () => {
  const manager = await createTestUser('MANAGER', 'deal-discovery-sorting@example.com')
  const owner = await createTestUser('SALES_REP', 'deal-discovery-sorting-owner@example.com')
  const company = await createTestCompany(owner._id.toString(), 'Sorting Company')
  const firstId = '000000000000000000000010'
  const secondId = '000000000000000000000020'
  const thirdId = '000000000000000000000030'
  const firstDate = new Date('2030-01-01T00:00:00.000Z')
  const secondDate = new Date('2030-02-01T00:00:00.000Z')
  const firstUpdatedAt = new Date('2030-03-01T00:00:00.000Z')
  const secondUpdatedAt = new Date('2030-04-01T00:00:00.000Z')
  const first = await createDiscoveryDeal(owner._id.toString(), company._id.toString(), {
    id: firstId,
    value: '10.00',
    expectedCloseDate: firstDate,
  })
  const second = await createDiscoveryDeal(owner._id.toString(), company._id.toString(), {
    id: secondId,
    value: '20.00',
    expectedCloseDate: secondDate,
  })
  const third = await createDiscoveryDeal(owner._id.toString(), company._id.toString(), {
    id: thirdId,
    value: '20.00',
    expectedCloseDate: secondDate,
  })
  await Deal.updateOne(
    { _id: first._id },
    { $set: { updatedAt: firstUpdatedAt } },
    { timestamps: false },
  )
  await Deal.updateMany(
    { _id: { $in: [second._id, third._id] } },
    { $set: { updatedAt: secondUpdatedAt } },
    { timestamps: false },
  )
  const authorization = `Bearer ${bearerToken(manager)}`
  const getIds = async (sortBy: string, sortOrder: string) => {
    const response = await request(app)
      .get('/api/deals')
      .query({ sortBy, sortOrder })
      .set('Authorization', authorization)
    assert.equal(response.status, 200)
    return response.body.deals.map((deal: { id: string }) => deal.id)
  }
  const ascendingIds = [firstId, secondId, thirdId]
  const descendingIds = [secondId, thirdId, firstId]

  assert.deepEqual(await getIds('value', 'asc'), ascendingIds)
  assert.deepEqual(await getIds('value', 'desc'), descendingIds)
  assert.deepEqual(await getIds('expectedCloseDate', 'asc'), ascendingIds)
  assert.deepEqual(await getIds('expectedCloseDate', 'desc'), descendingIds)
  assert.deepEqual(await getIds('updatedAt', 'asc'), ascendingIds)
  assert.deepEqual(await getIds('updatedAt', 'desc'), descendingIds)

  const firstPage = await request(app)
    .get('/api/deals')
    .query({ sortBy: 'value', sortOrder: 'asc', page: '1', pageSize: '2' })
    .set('Authorization', authorization)
  const secondPage = await request(app)
    .get('/api/deals')
    .query({ sortBy: 'value', sortOrder: 'asc', page: '2', pageSize: '2' })
    .set('Authorization', authorization)
  const emptyPage = await request(app)
    .get('/api/deals')
    .query({ page: '3', pageSize: '2' })
    .set('Authorization', authorization)
  const defaultList = await request(app)
    .get('/api/deals')
    .set('Authorization', authorization)

  assert.deepEqual(
    firstPage.body.deals.map((deal: { id: string }) => deal.id),
    [firstId, secondId],
  )
  assert.deepEqual(
    secondPage.body.deals.map((deal: { id: string }) => deal.id),
    [thirdId],
  )
  assert.equal(firstPage.body.pagination.total, 3)
  assert.equal(firstPage.body.pagination.totalPages, 2)
  assert.equal(secondPage.body.pagination.page, 2)
  assert.equal(emptyPage.body.deals.length, 0)
  assert.equal(emptyPage.body.pagination.total, 3)
  assert.deepEqual(
    defaultList.body.deals.map((deal: { id: string }) => deal.id),
    descendingIds,
  )
  assert.deepEqual(defaultList.body.pagination, {
    page: 1,
    pageSize: 25,
    total: 3,
    totalPages: 1,
  })
  assert.deepEqual(
    Object.keys(firstPage.body.deals[0]).sort(),
    [
      'companyId',
      'companyName',
      'createdAt',
      'expectedCloseDate',
      'id',
      'ownerSalesRepId',
      'stage',
      'stageBeforeClosure',
      'title',
      'updatedAt',
      'value',
    ],
  )
  assert.deepEqual(firstPage.body.deals[0].value, '10.00')
  assert.equal(firstPage.body.deals[0].companyName, 'Sorting Company')
  assert.equal(firstPage.body.deals[0].industry, undefined)
})

test('Deal discovery rejects malformed query values', async () => {
  const manager = await createTestUser('MANAGER', 'deal-discovery-invalid@example.com')
  const authorization = `Bearer ${bearerToken(manager)}`
  const invalidQueries = [
    { companyId: 'not-an-object-id' },
    { ownerSalesRepId: 'not-an-object-id' },
    { stage: 'CLOSED' },
    { sortBy: 'title' },
    { sortOrder: 'sideways' },
    { page: '0' },
    { page: '-1' },
    { page: '1.5' },
    { page: 'not-a-number' },
    { pageSize: '0' },
    { pageSize: '101' },
    { pageSize: '1.2' },
    { search: '   ' },
    { unexpected: 'value' },
  ]

  for (const query of invalidQueries) {
    const response = await request(app)
      .get('/api/deals')
      .query(query)
      .set('Authorization', authorization)
    assert.equal(response.status, 400, JSON.stringify(query))
  }

  const maximumPageSize = await request(app)
    .get('/api/deals')
    .query({ pageSize: '100' })
    .set('Authorization', authorization)
  assert.equal(maximumPageSize.status, 200)
  assert.equal(maximumPageSize.body.pagination.page, 1)
  assert.equal(maximumPageSize.body.pagination.pageSize, 100)
  assert.equal(maximumPageSize.body.pagination.total, 0)
  assert.equal(maximumPageSize.body.pagination.totalPages, 0)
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
    '-123.4500',
    1234.56,
    '12345678901234567890123456789012345',
    `1${'0'.repeat(7000)}`,
  ]
  const overlongTitle = await request(app)
    .patch(`/api/deals/${dealId}`)
    .set('Authorization', authorization)
    .send({ title: 'T'.repeat(201) })

  assert.equal(created.status, 201)
  assert.equal(overlongTitle.status, 400)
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

  assert.equal(malformedOwner.status, 400)
  assert.equal(nonexistentOwner.status, 400)
  assert.equal(managerAsOwner.status, 400)
  assert.equal(
    await DealActivity.countDocuments({
      deal: dealId,
      type: 'OWNER_REASSIGNED',
    }),
    0,
  )
  await DealCollaborator.create({
    deal: dealId,
    salesRep: newOwner._id,
    permission: 'EDIT',
  })
  const reassigned = await request(app)
    .patch(`/api/deals/${dealId}`)
    .set('Authorization', managerAuthorization)
    .send({ ownerSalesRepId: newOwner._id.toString() })

  assert.equal(reassigned.status, 200)
  assert.equal(reassigned.body.deal.ownerSalesRepId, newOwner._id.toString())
  assert.equal(
    await DealCollaborator.countDocuments({ deal: dealId, salesRep: newOwner._id }),
    0,
  )
  assert.equal(
    await DealCollaborator.countDocuments({ deal: dealId, salesRep: owner._id }),
    0,
  )

  const activities = await DealActivity.find({ deal: dealId, type: 'OWNER_REASSIGNED' })
  assert.equal(activities.length, 1)
  assert.equal(activities[0].deal.toString(), dealId)
  assert.equal(activities[0].actor.toString(), manager._id.toString())
  assert.equal(activities[0].previousOwner.toString(), owner._id.toString())
  assert.equal(activities[0].newOwner.toString(), newOwner._id.toString())
  assert.equal(activities[0].fromStage, null)
  assert.equal(activities[0].toStage, null)
  assert.equal(activities[0].reason, null)
  assert.equal(activities[0].note, null)

  const sameOwner = await request(app)
    .patch(`/api/deals/${dealId}`)
    .set('Authorization', managerAuthorization)
    .send({ ownerSalesRepId: newOwner._id.toString() })
  assert.equal(sameOwner.status, 200)
  assert.equal(await DealActivity.countDocuments({ deal: dealId, type: 'OWNER_REASSIGNED' }), 1)
})

test('Deal reassignment rolls back when OWNER_REASSIGNED activity persistence fails', async () => {
  const manager = await createTestUser('MANAGER', 'deal-owner-activity-failure-manager@example.com')
  const owner = await createTestUser('SALES_REP', 'deal-owner-activity-failure-owner@example.com')
  const newOwner = await createTestUser('SALES_REP', 'deal-owner-activity-failure-new@example.com')
  const company = await createTestCompany(owner._id.toString())
  const deal = await createDealAtStage(owner._id.toString(), company._id.toString(), 'NEW')
  await DealCollaborator.create({
    deal: deal._id,
    salesRep: newOwner._id,
    permission: 'EDIT',
  })

  let response: SupertestResponse
  await setCollectionValidator(DealActivity.collection.name, {
    type: { $in: ['REJECTED_BY_TEST_VALIDATOR'] },
  })
  try {
    response = await request(app)
      .patch(`/api/deals/${deal._id}`)
      .set('Authorization', `Bearer ${bearerToken(manager)}`)
      .send({ ownerSalesRepId: newOwner._id.toString() })
  } finally {
    await setCollectionValidator(DealActivity.collection.name, {})
  }

  assert.equal(response.status, 500)
  const storedDeal = await Deal.findById(deal._id)
  assert.ok(storedDeal)
  assert.equal(storedDeal.ownerSalesRep.toString(), owner._id.toString())
  assert.equal(
    await DealCollaborator.countDocuments({ deal: deal._id, salesRep: newOwner._id }),
    1,
  )
  assert.equal(
    await DealCollaborator.countDocuments({ deal: deal._id, salesRep: owner._id }),
    0,
  )
  assert.equal(
    await DealActivity.countDocuments({ deal: deal._id, type: 'OWNER_REASSIGNED' }),
    0,
  )
})

test('Deal reassignment rolls back when incoming collaborator cleanup fails', async () => {
  const manager = await createTestUser('MANAGER', 'deal-owner-cleanup-failure-manager@example.com')
  const owner = await createTestUser('SALES_REP', 'deal-owner-cleanup-failure-owner@example.com')
  const newOwner = await createTestUser('SALES_REP', 'deal-owner-cleanup-failure-new@example.com')
  const company = await createTestCompany(owner._id.toString())
  const deal = await createDealAtStage(owner._id.toString(), company._id.toString(), 'NEW')
  await DealCollaborator.create({
    deal: deal._id,
    salesRep: newOwner._id,
    permission: 'EDIT',
  })

  const collaboratorModel = DealCollaborator as unknown as {
    deleteOne: (filter: unknown) => { session: (session: unknown) => never }
  }
  const originalDeleteOne = collaboratorModel.deleteOne
  collaboratorModel.deleteOne = () => ({
    session: () => {
      throw new Error('test-only collaborator cleanup failure')
    },
  })

  let response: SupertestResponse
  try {
    response = await request(app)
      .patch(`/api/deals/${deal._id}`)
      .set('Authorization', `Bearer ${bearerToken(manager)}`)
      .send({ ownerSalesRepId: newOwner._id.toString() })
  } finally {
    collaboratorModel.deleteOne = originalDeleteOne
  }

  assert.equal(response.status, 500)
  const storedDeal = await Deal.findById(deal._id)
  assert.ok(storedDeal)
  assert.equal(storedDeal.ownerSalesRep.toString(), owner._id.toString())
  assert.equal(
    await DealCollaborator.countDocuments({ deal: deal._id, salesRep: newOwner._id }),
    1,
  )
  assert.equal(await DealActivity.countDocuments({ deal: deal._id }), 0)
  assert.equal(
    await DealActivity.countDocuments({ deal: deal._id, type: 'OWNER_REASSIGNED' }),
    0,
  )
})

test('Managers can reassign closed Deals without changing their lifecycle state', async () => {
  const manager = await createTestUser('MANAGER', 'deal-closed-owner-manager@example.com')
  const owner = await createTestUser('SALES_REP', 'deal-closed-owner-current@example.com')
  const newOwner = await createTestUser('SALES_REP', 'deal-closed-owner-new@example.com')
  const company = await createTestCompany(owner._id.toString())
  const deal = await createDealAtStage(owner._id.toString(), company._id.toString(), 'NEGOTIATION')
  const authorization = `Bearer ${bearerToken(manager)}`

  const closed = await request(app)
    .patch(`/api/deals/${deal._id}/stage`)
    .set('Authorization', authorization)
    .send({ stage: 'WON' })
  assert.equal(closed.status, 200)

  const reassigned = await request(app)
    .patch(`/api/deals/${deal._id}`)
    .set('Authorization', authorization)
    .send({ ownerSalesRepId: newOwner._id.toString() })

  assert.equal(reassigned.status, 200)
  assert.equal(reassigned.body.deal.ownerSalesRepId, newOwner._id.toString())
  assert.equal(reassigned.body.deal.stage, 'WON')
  assert.equal(reassigned.body.deal.stageBeforeClosure, 'NEGOTIATION')
  const activity = await DealActivity.findOne({ deal: deal._id, type: 'OWNER_REASSIGNED' })
  assert.ok(activity)
  assert.equal(activity.previousOwner.toString(), owner._id.toString())
  assert.equal(activity.newOwner.toString(), newOwner._id.toString())
})

test('Concurrent same-target Deal reassignment creates no duplicate activity', async () => {
  const manager = await createTestUser('MANAGER', 'deal-owner-concurrency-manager@example.com')
  const owner = await createTestUser('SALES_REP', 'deal-owner-concurrency-current@example.com')
  const newOwner = await createTestUser('SALES_REP', 'deal-owner-concurrency-new@example.com')
  const company = await createTestCompany(owner._id.toString())
  const deal = await createDealAtStage(owner._id.toString(), company._id.toString(), 'NEW')
  const authorization = `Bearer ${bearerToken(manager)}`

  const responses = await Promise.all([
    request(app)
      .patch(`/api/deals/${deal._id}`)
      .set('Authorization', authorization)
      .send({ ownerSalesRepId: newOwner._id.toString() }),
    request(app)
      .patch(`/api/deals/${deal._id}`)
      .set('Authorization', authorization)
      .send({ ownerSalesRepId: newOwner._id.toString() }),
  ])
  assert.ok(responses.every((response) => response.status === 200))

  const storedDeal = await Deal.findById(deal._id)
  assert.ok(storedDeal)
  assert.equal(storedDeal.ownerSalesRep.toString(), newOwner._id.toString())
  assert.equal(
    await DealCollaborator.countDocuments({ deal: deal._id, salesRep: newOwner._id }),
    0,
  )
  assert.equal(
    await DealCollaborator.countDocuments({ deal: deal._id, salesRep: owner._id }),
    0,
  )

  const activities = await DealActivity.find({ deal: deal._id, type: 'OWNER_REASSIGNED' })
  assert.equal(activities.length, 1)
  assert.equal(activities[0].actor.toString(), manager._id.toString())
  assert.equal(activities[0].previousOwner.toString(), owner._id.toString())
  assert.equal(activities[0].newOwner.toString(), newOwner._id.toString())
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
  assertSafeDealResponse(list.body.deals[0], true)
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

test('Deal lifecycle foundation adds safe NEW defaults without exposing lifecycle input', async () => {
  const owner = await createTestUser('SALES_REP', 'deal-lifecycle-default@example.com')
  const company = await createTestCompany(owner._id.toString())
  const authorization = `Bearer ${bearerToken(owner)}`

  const created = await request(app)
    .post('/api/deals')
    .set('Authorization', authorization)
    .send(dealDetails(company._id.toString()))

  assert.equal(created.status, 201)
  assert.equal(created.body.deal.stage, 'NEW')
  assert.equal(created.body.deal.stageBeforeClosure, null)

  const createdWithStage = await request(app)
    .post('/api/deals')
    .set('Authorization', authorization)
    .send({ ...dealDetails(company._id.toString()), stage: 'WON' })
  const createdWithStageBeforeClosure = await request(app)
    .post('/api/deals')
    .set('Authorization', authorization)
    .send({ ...dealDetails(company._id.toString()), stageBeforeClosure: 'NEGOTIATION' })
  const patchedStage = await request(app)
    .patch(`/api/deals/${created.body.deal.id}`)
    .set('Authorization', authorization)
    .send({ stage: 'PROPOSAL' })
  const patchedStageBeforeClosure = await request(app)
    .patch(`/api/deals/${created.body.deal.id}`)
    .set('Authorization', authorization)
    .send({ stageBeforeClosure: 'QUALIFIED' })

  assert.equal(createdWithStage.status, 400)
  assert.equal(createdWithStageBeforeClosure.status, 400)
  assert.equal(patchedStage.status, 400)
  assert.equal(patchedStageBeforeClosure.status, 400)
})

test('Deal stage transition matrix accepts every allowed forward transition', async () => {
  const owner = await createTestUser('SALES_REP', 'deal-stage-forward@example.com')
  const company = await createTestCompany(owner._id.toString())
  const transitions: Array<[DealStage, DealStage]> = [
    ['NEW', 'QUALIFIED'],
    ['QUALIFIED', 'PROPOSAL'],
    ['PROPOSAL', 'NEGOTIATION'],
    ['NEGOTIATION', 'WON'],
    ['NEGOTIATION', 'LOST'],
  ]

  for (const [fromStage, toStage] of transitions) {
    const deal = await createDealAtStage(owner._id.toString(), company._id.toString(), fromStage)
    const response = await request(app)
      .patch(`/api/deals/${deal._id}/stage`)
      .set('Authorization', `Bearer ${bearerToken(owner)}`)
      .send({ stage: toStage })

    assert.equal(response.status, 200, `${fromStage} -> ${toStage}`)
    assert.equal(response.body.deal.stage, toStage)
    assert.equal(await DealActivity.countDocuments({ deal: deal._id }), 1)
  }
})

test('Deal stage transition matrix accepts every allowed backward transition with a reason', async () => {
  const owner = await createTestUser('SALES_REP', 'deal-stage-backward@example.com')
  const company = await createTestCompany(owner._id.toString())
  const transitions: Array<[DealStage, DealStage]> = [
    ['QUALIFIED', 'NEW'],
    ['PROPOSAL', 'QUALIFIED'],
    ['NEGOTIATION', 'PROPOSAL'],
  ]

  for (const [fromStage, toStage] of transitions) {
    const deal = await createDealAtStage(owner._id.toString(), company._id.toString(), fromStage)
    const response = await request(app)
      .patch(`/api/deals/${deal._id}/stage`)
      .set('Authorization', `Bearer ${bearerToken(owner)}`)
      .send({ stage: toStage, reason: 'Reassessing the opportunity' })

    assert.equal(response.status, 200, `${fromStage} -> ${toStage}`)
    assert.equal(response.body.deal.stage, toStage)
    assert.equal(await DealActivity.countDocuments({ deal: deal._id }), 1)
  }
})

test('Forward Deal stage transitions record STAGE_CHANGED activities', async () => {
  const owner = await createTestUser('SALES_REP', 'deal-stage-activity-forward@example.com')
  const company = await createTestCompany(owner._id.toString())
  const deal = await createDealAtStage(owner._id.toString(), company._id.toString(), 'NEW')

  const response = await request(app)
    .patch(`/api/deals/${deal._id}/stage`)
    .set('Authorization', `Bearer ${bearerToken(owner)}`)
    .send({ stage: 'QUALIFIED' })

  assert.equal(response.status, 200)
  const activities = await DealActivity.find({ deal: deal._id })
  assert.equal(activities.length, 1)
  assert.equal(activities[0].deal.toString(), deal._id.toString())
  assert.equal(activities[0].actor.toString(), owner._id.toString())
  assert.equal(activities[0].type, 'STAGE_CHANGED')
  assert.equal(activities[0].fromStage, 'NEW')
  assert.equal(activities[0].toStage, 'QUALIFIED')
  assert.equal(activities[0].reason, null)
  assert.equal(activities[0].note, null)
  assert.equal(activities[0].previousOwner, null)
  assert.equal(activities[0].newOwner, null)
})

test('Backward Deal stage transitions record STAGE_MOVED_BACK activities and reason', async () => {
  const manager = await createTestUser('MANAGER', 'deal-stage-activity-backward-manager@example.com')
  const owner = await createTestUser('SALES_REP', 'deal-stage-activity-backward-owner@example.com')
  const company = await createTestCompany(owner._id.toString())
  const deal = await createDealAtStage(owner._id.toString(), company._id.toString(), 'QUALIFIED')
  const reason = 'Reassessing the opportunity'

  const response = await request(app)
    .patch(`/api/deals/${deal._id}/stage`)
    .set('Authorization', `Bearer ${bearerToken(manager)}`)
    .send({ stage: 'NEW', reason })

  assert.equal(response.status, 200)
  const activities = await DealActivity.find({ deal: deal._id })
  assert.equal(activities.length, 1)
  assert.equal(activities[0].deal.toString(), deal._id.toString())
  assert.equal(activities[0].actor.toString(), manager._id.toString())
  assert.equal(activities[0].type, 'STAGE_MOVED_BACK')
  assert.equal(activities[0].fromStage, 'QUALIFIED')
  assert.equal(activities[0].toStage, 'NEW')
  assert.equal(activities[0].reason, reason)
  assert.equal(activities[0].note, null)
  assert.equal(activities[0].previousOwner, null)
  assert.equal(activities[0].newOwner, null)
})

test('Deal stage remains unchanged when stage activity persistence fails', async () => {
  const owner = await createTestUser('SALES_REP', 'deal-stage-activity-failure@example.com')
  const company = await createTestCompany(owner._id.toString())
  const deal = await createDealAtStage(owner._id.toString(), company._id.toString(), 'NEW')
  let response: SupertestResponse
  await setCollectionValidator(DealActivity.collection.name, {
    type: { $in: ['REJECTED_BY_TEST_VALIDATOR'] },
  })
  try {
    response = await request(app)
      .patch(`/api/deals/${deal._id}/stage`)
      .set('Authorization', `Bearer ${bearerToken(owner)}`)
      .send({ stage: 'QUALIFIED' })
  } finally {
    await setCollectionValidator(DealActivity.collection.name, {})
  }

  assert.equal(response.status, 500)
  assert.equal((await Deal.findById(deal._id))?.stage, 'NEW')
  assert.equal(await DealActivity.countDocuments({ deal: deal._id }), 0)
})

test('Failed Deal stage update does not create a stage activity', async () => {
  const owner = await createTestUser('SALES_REP', 'deal-stage-update-failure@example.com')
  const company = await createTestCompany(owner._id.toString())
  const deal = await createDealAtStage(owner._id.toString(), company._id.toString(), 'NEW')
  let response: SupertestResponse
  await setCollectionValidator(Deal.collection.name, { stage: { $eq: 'NEW' } })
  try {
    response = await request(app)
      .patch(`/api/deals/${deal._id}/stage`)
      .set('Authorization', `Bearer ${bearerToken(owner)}`)
      .send({ stage: 'QUALIFIED' })
  } finally {
    await setCollectionValidator(Deal.collection.name, {})
  }

  assert.equal(response.status, 500)
  assert.equal((await Deal.findById(deal._id))?.stage, 'NEW')
  assert.equal(await DealActivity.countDocuments({ deal: deal._id }), 0)
})

test('Managers reopen WON and LOST Deals to the stage stored before closure', async () => {
  const manager = await createTestUser('MANAGER', 'deal-reopen-manager@example.com')
  const owner = await createTestUser('SALES_REP', 'deal-reopen-owner@example.com')
  const company = await createTestCompany(owner._id.toString())

  for (const closedStage of ['WON', 'LOST'] as const) {
    const deal = await createDealAtStage(owner._id.toString(), company._id.toString(), 'NEGOTIATION')
    const closed = await request(app)
      .patch(`/api/deals/${deal._id}/stage`)
      .set('Authorization', `Bearer ${bearerToken(manager)}`)
      .send({ stage: closedStage })

    assert.equal(closed.status, 200)
    assert.equal(closed.body.deal.stage, closedStage)
    assert.equal(closed.body.deal.stageBeforeClosure, 'NEGOTIATION')

    const reopened = await request(app)
      .post(`/api/deals/${deal._id}/reopen`)
      .set('Authorization', `Bearer ${bearerToken(manager)}`)
      .send({})

    assert.equal(reopened.status, 200)
    assert.equal(reopened.body.deal.stage, 'NEGOTIATION')
    assert.equal(reopened.body.deal.stageBeforeClosure, null)

    const stored = await Deal.findById(deal._id)
    assert.ok(stored)
    assert.equal(stored.stage, 'NEGOTIATION')
    assert.equal(stored.stageBeforeClosure, null)

    const activities = await DealActivity.find({
      deal: deal._id,
      type: 'DEAL_REOPENED',
    })
    assert.equal(activities.length, 1)
    assert.equal(activities[0].deal.toString(), deal._id.toString())
    assert.equal(activities[0].actor.toString(), manager._id.toString())
    assert.equal(activities[0].fromStage, closedStage)
    assert.equal(activities[0].toStage, 'NEGOTIATION')
    assert.equal(activities[0].reason, null)
    assert.equal(activities[0].note, null)
    assert.equal(activities[0].previousOwner, null)
    assert.equal(activities[0].newOwner, null)
  }
})

test('Manager reopening restores the stored stage rather than a hardcoded destination', async () => {
  const manager = await createTestUser('MANAGER', 'deal-reopen-exact-stage-manager@example.com')
  const owner = await createTestUser('SALES_REP', 'deal-reopen-exact-stage-owner@example.com')
  const company = await createTestCompany(owner._id.toString())
  const deal = await Deal.create({
    title: 'Closed Deal with stored prior stage',
    value: mongoose.default.Types.Decimal128.fromString('10.00'),
    expectedCloseDate: new Date('2030-10-25T00:00:00.000Z'),
    ownerSalesRep: owner._id,
    company: company._id,
    stage: 'WON',
    stageBeforeClosure: 'PROPOSAL',
  })

  const reopened = await request(app)
    .post(`/api/deals/${deal._id}/reopen`)
    .set('Authorization', `Bearer ${bearerToken(manager)}`)
    .send({})

  assert.equal(reopened.status, 200)
  assert.equal(reopened.body.deal.stage, 'PROPOSAL')
  assert.equal(reopened.body.deal.stageBeforeClosure, null)
  assert.equal((await Deal.findById(deal._id))?.stage, 'PROPOSAL')
  const activity = await DealActivity.findOne({ deal: deal._id, type: 'DEAL_REOPENED' })
  assert.ok(activity)
  assert.equal(activity.toStage, 'PROPOSAL')
})

test('Only Managers can reopen Deals, including Deals they own or collaborate on', async () => {
  const owner = await createTestUser('SALES_REP', 'deal-reopen-auth-owner@example.com')
  const otherRep = await createTestUser('SALES_REP', 'deal-reopen-auth-other@example.com')
  const viewRep = await createTestUser('SALES_REP', 'deal-reopen-auth-view@example.com')
  const editRep = await createTestUser('SALES_REP', 'deal-reopen-auth-edit@example.com')
  const company = await createTestCompany(owner._id.toString())
  const deal = await Deal.create({
    title: 'Manager-only reopen Deal',
    value: mongoose.default.Types.Decimal128.fromString('10.00'),
    expectedCloseDate: new Date('2030-10-25T00:00:00.000Z'),
    ownerSalesRep: owner._id,
    company: company._id,
    stage: 'WON',
    stageBeforeClosure: 'NEGOTIATION',
  })
  await DealCollaborator.create([
    { deal: deal._id, salesRep: viewRep._id, permission: 'VIEW' },
    { deal: deal._id, salesRep: editRep._id, permission: 'EDIT' },
  ])

  for (const user of [owner, otherRep, viewRep, editRep]) {
    const response = await request(app)
      .post(`/api/deals/${deal._id}/reopen`)
      .set('Authorization', `Bearer ${bearerToken(user)}`)
      .send({})

    assert.equal(response.status, 403)
  }

  const stored = await Deal.findById(deal._id)
  assert.ok(stored)
  assert.equal(stored.stage, 'WON')
  assert.equal(stored.stageBeforeClosure, 'NEGOTIATION')
  assert.equal(await DealActivity.countDocuments({ deal: deal._id, type: 'DEAL_REOPENED' }), 0)
})

test('Reopening rejects non-closed Deals and client-supplied destinations', async () => {
  const manager = await createTestUser('MANAGER', 'deal-reopen-validation-manager@example.com')
  const owner = await createTestUser('SALES_REP', 'deal-reopen-validation-owner@example.com')
  const company = await createTestCompany(owner._id.toString())
  const nonClosedDeal = await createDealAtStage(
    owner._id.toString(),
    company._id.toString(),
    'NEGOTIATION',
  )

  const nonClosed = await request(app)
    .post(`/api/deals/${nonClosedDeal._id}/reopen`)
    .set('Authorization', `Bearer ${bearerToken(manager)}`)
    .send({})
  assert.equal(nonClosed.status, 400)
  assert.equal((await Deal.findById(nonClosedDeal._id))?.stage, 'NEGOTIATION')

  const closedDeal = await Deal.create({
    title: 'Destination cannot be supplied',
    value: mongoose.default.Types.Decimal128.fromString('10.00'),
    expectedCloseDate: new Date('2030-10-25T00:00:00.000Z'),
    ownerSalesRep: owner._id,
    company: company._id,
    stage: 'LOST',
    stageBeforeClosure: 'NEGOTIATION',
  })
  const suppliedDestination = await request(app)
    .post(`/api/deals/${closedDeal._id}/reopen`)
    .set('Authorization', `Bearer ${bearerToken(manager)}`)
    .send({ stage: 'PROPOSAL' })

  assert.equal(suppliedDestination.status, 400)
  assert.equal((await Deal.findById(closedDeal._id))?.stage, 'LOST')
  assert.equal(await DealActivity.countDocuments({ deal: closedDeal._id, type: 'DEAL_REOPENED' }), 0)
})

test('Reopening rejects missing, null, and invalid stored previous stages', async () => {
  const manager = await createTestUser('MANAGER', 'deal-reopen-invalid-manager@example.com')
  const owner = await createTestUser('SALES_REP', 'deal-reopen-invalid-owner@example.com')
  const company = await createTestCompany(owner._id.toString())
  const scenarios: Array<{ name: string; hasPreviousStage: boolean; previousStage?: unknown }> = [
    { name: 'missing', hasPreviousStage: false },
    { name: 'null', hasPreviousStage: true, previousStage: null },
    { name: 'invalid', hasPreviousStage: true, previousStage: 'CLOSED' },
    { name: 'closed', hasPreviousStage: true, previousStage: 'LOST' },
  ]

  for (const scenario of scenarios) {
    const rawDeal = {
      title: `Invalid reopen stage ${scenario.name}`,
      value: mongoose.default.Types.Decimal128.fromString('10.00'),
      expectedCloseDate: new Date('2030-10-25T00:00:00.000Z'),
      ownerSalesRep: owner._id,
      company: company._id,
      stage: 'WON',
      createdAt: new Date(),
      updatedAt: new Date(),
    }
    if (scenario.hasPreviousStage) {
      Object.assign(rawDeal, { stageBeforeClosure: scenario.previousStage })
    }
    const inserted = await mongoose.default.connection.collection('deals').insertOne(rawDeal)

    const response = await request(app)
      .post(`/api/deals/${inserted.insertedId}/reopen`)
      .set('Authorization', `Bearer ${bearerToken(manager)}`)
      .send({})

    assert.equal(response.status, 400, scenario.name)
    const stored = await mongoose.default.connection
      .collection('deals')
      .findOne({ _id: inserted.insertedId })
    assert.ok(stored)
    assert.equal(stored.stage, 'WON')
    assert.equal(await DealActivity.countDocuments({ deal: inserted.insertedId }), 0)
  }
})

test('Activity insertion failure rolls back Deal reopening', async () => {
  const manager = await createTestUser('MANAGER', 'deal-reopen-activity-failure-manager@example.com')
  const owner = await createTestUser('SALES_REP', 'deal-reopen-activity-failure-owner@example.com')
  const company = await createTestCompany(owner._id.toString())
  const deal = await Deal.create({
    title: 'Reopen rollback Deal',
    value: mongoose.default.Types.Decimal128.fromString('10.00'),
    expectedCloseDate: new Date('2030-10-25T00:00:00.000Z'),
    ownerSalesRep: owner._id,
    company: company._id,
    stage: 'WON',
    stageBeforeClosure: 'NEGOTIATION',
  })
  let response: SupertestResponse
  await setCollectionValidator(DealActivity.collection.name, {
    type: { $in: ['REJECTED_BY_TEST_VALIDATOR'] },
  })
  try {
    response = await request(app)
      .post(`/api/deals/${deal._id}/reopen`)
      .set('Authorization', `Bearer ${bearerToken(manager)}`)
      .send({})
  } finally {
    await setCollectionValidator(DealActivity.collection.name, {})
  }

  assert.equal(response.status, 500)
  const stored = await Deal.findById(deal._id)
  assert.ok(stored)
  assert.equal(stored.stage, 'WON')
  assert.equal(stored.stageBeforeClosure, 'NEGOTIATION')
  assert.equal(await DealActivity.countDocuments({ deal: deal._id }), 0)
})

test('Failed Deal reopening update does not create an activity', async () => {
  const manager = await createTestUser('MANAGER', 'deal-reopen-update-failure-manager@example.com')
  const owner = await createTestUser('SALES_REP', 'deal-reopen-update-failure-owner@example.com')
  const company = await createTestCompany(owner._id.toString())
  const deal = await Deal.create({
    title: 'Reopen update failure Deal',
    value: mongoose.default.Types.Decimal128.fromString('10.00'),
    expectedCloseDate: new Date('2030-10-25T00:00:00.000Z'),
    ownerSalesRep: owner._id,
    company: company._id,
    stage: 'LOST',
    stageBeforeClosure: 'PROPOSAL',
  })
  let response: SupertestResponse
  await setCollectionValidator(Deal.collection.name, { stage: { $eq: 'LOST' } })
  try {
    response = await request(app)
      .post(`/api/deals/${deal._id}/reopen`)
      .set('Authorization', `Bearer ${bearerToken(manager)}`)
      .send({})
  } finally {
    await setCollectionValidator(Deal.collection.name, {})
  }

  assert.equal(response.status, 500)
  const stored = await Deal.findById(deal._id)
  assert.ok(stored)
  assert.equal(stored.stage, 'LOST')
  assert.equal(stored.stageBeforeClosure, 'PROPOSAL')
  assert.equal(await DealActivity.countDocuments({ deal: deal._id }), 0)
})

test('Concurrent Deal reopening attempts create only one correct activity', async () => {
  const manager = await createTestUser('MANAGER', 'deal-reopen-concurrency-manager@example.com')
  const owner = await createTestUser('SALES_REP', 'deal-reopen-concurrency-owner@example.com')
  const company = await createTestCompany(owner._id.toString())
  const deal = await Deal.create({
    title: 'Concurrent reopen Deal',
    value: mongoose.default.Types.Decimal128.fromString('10.00'),
    expectedCloseDate: new Date('2030-10-25T00:00:00.000Z'),
    ownerSalesRep: owner._id,
    company: company._id,
    stage: 'WON',
    stageBeforeClosure: 'PROPOSAL',
  })
  const authorization = `Bearer ${bearerToken(manager)}`

  const [first, second] = await Promise.all([
    request(app).post(`/api/deals/${deal._id}/reopen`).set('Authorization', authorization).send({}),
    request(app).post(`/api/deals/${deal._id}/reopen`).set('Authorization', authorization).send({}),
  ])

  const successful = [first, second].filter((response) => response.status === 200)
  const rejected = [first, second].filter((response) => response.status !== 200)
  assert.equal(successful.length, 1)
  assert.equal(rejected.length, 1)
  assert.ok([400, 409].includes(rejected[0].status))

  const stored = await Deal.findById(deal._id)
  assert.ok(stored)
  assert.equal(stored.stage, 'PROPOSAL')
  assert.equal(stored.stageBeforeClosure, null)
  const activities = await DealActivity.find({ deal: deal._id, type: 'DEAL_REOPENED' })
  assert.equal(activities.length, 1)
  assert.equal(activities[0].actor.toString(), manager._id.toString())
  assert.equal(activities[0].fromStage, 'WON')
  assert.equal(activities[0].toStage, 'PROPOSAL')
})

test('Deal stage transitions reject invalid moves and missing backward reasons', async () => {
  const owner = await createTestUser('SALES_REP', 'deal-stage-invalid@example.com')
  const company = await createTestCompany(owner._id.toString())
  const attempts: Array<{
    from: DealStage
    to: string
    reason?: string
  }> = [
    { from: 'QUALIFIED', to: 'NEW' },
    { from: 'QUALIFIED', to: 'NEW', reason: '' },
    { from: 'QUALIFIED', to: 'NEW', reason: ' \t ' },
    { from: 'NEW', to: 'PROPOSAL' },
    { from: 'PROPOSAL', to: 'NEW', reason: 'Non-adjacent move' },
    { from: 'NEW', to: 'NEW' },
    { from: 'WON', to: 'LOST' },
    { from: 'LOST', to: 'NEGOTIATION' },
    { from: 'NEW', to: 'UNSUPPORTED' },
  ]

  for (const attempt of attempts) {
    const deal = await createDealAtStage(owner._id.toString(), company._id.toString(), attempt.from)
    const body: { stage: string; reason?: string } = { stage: attempt.to }
    if ('reason' in attempt) {
      body.reason = attempt.reason
    }
    const response = await request(app)
      .patch(`/api/deals/${deal._id}/stage`)
      .set('Authorization', `Bearer ${bearerToken(owner)}`)
      .send(body)

    assert.equal(response.status, 400, `${attempt.from} -> ${attempt.to}`)
    const unchanged = await Deal.findById(deal._id)
    assert.ok(unchanged)
    assert.equal(unchanged.stage, attempt.from)
  }
})

test('Deal stage transition validation rejects unsupported source stages', () => {
  assert.deepEqual(validateDealStageTransition('UNSUPPORTED', 'NEW'), {
    valid: false,
    error: 'INVALID_STAGE',
  })
})

test('Deal stage transitions preserve edit authorization and ordinary terminal-stage edits', async () => {
  const manager = await createTestUser('MANAGER', 'deal-stage-access-manager@example.com')
  const owner = await createTestUser('SALES_REP', 'deal-stage-access-owner@example.com')
  const otherOwner = await createTestUser('SALES_REP', 'deal-stage-access-other@example.com')
  const viewer = await createTestUser('SALES_REP', 'deal-stage-access-viewer@example.com')
  const editor = await createTestUser('SALES_REP', 'deal-stage-access-editor@example.com')
  const company = await createTestCompany(owner._id.toString())
  const deal = await createDealAtStage(owner._id.toString(), company._id.toString(), 'NEW')
  await DealCollaborator.create([
    { deal: deal._id, salesRep: viewer._id, permission: 'VIEW' },
    { deal: deal._id, salesRep: editor._id, permission: 'EDIT' },
  ])

  const managerTransition = await request(app)
    .patch(`/api/deals/${deal._id}/stage`)
    .set('Authorization', `Bearer ${bearerToken(manager)}`)
    .send({ stage: 'QUALIFIED' })
  const ownerTransition = await request(app)
    .patch(`/api/deals/${deal._id}/stage`)
    .set('Authorization', `Bearer ${bearerToken(owner)}`)
    .send({ stage: 'PROPOSAL' })
  const editorTransition = await request(app)
    .patch(`/api/deals/${deal._id}/stage`)
    .set('Authorization', `Bearer ${bearerToken(editor)}`)
    .send({ stage: 'QUALIFIED', reason: 'Returning for qualification' })
  const viewerTransition = await request(app)
    .patch(`/api/deals/${deal._id}/stage`)
    .set('Authorization', `Bearer ${bearerToken(viewer)}`)
    .send({ stage: 'PROPOSAL' })
  const unrelatedTransition = await request(app)
    .patch(`/api/deals/${deal._id}/stage`)
    .set('Authorization', `Bearer ${bearerToken(otherOwner)}`)
    .send({ stage: 'PROPOSAL' })

  assert.equal(managerTransition.status, 200)
  assert.equal(ownerTransition.status, 200)
  assert.equal(editorTransition.status, 200)
  assert.equal(viewerTransition.status, 403)
  assert.equal(unrelatedTransition.status, 404)
  assert.equal((await Deal.findById(deal._id))?.stage, 'QUALIFIED')

  for (const stage of ['WON', 'LOST'] as const) {
    const terminalDeal = await createDealAtStage(owner._id.toString(), company._id.toString(), stage)
    const updated = await request(app)
      .patch(`/api/deals/${terminalDeal._id}`)
      .set('Authorization', `Bearer ${bearerToken(owner)}`)
      .send({ title: `Edited while ${stage}` })

    assert.equal(updated.status, 200)
    assert.equal(updated.body.deal.stage, stage)
    assert.equal(updated.body.deal.title, `Edited while ${stage}`)
  }
})

test('Concurrent Deal stage transitions cannot overwrite a newer stage', async () => {
  const owner = await createTestUser('SALES_REP', 'deal-stage-concurrency@example.com')
  const company = await createTestCompany(owner._id.toString())
  const deal = await createDealAtStage(owner._id.toString(), company._id.toString(), 'NEGOTIATION')
  const authorization = `Bearer ${bearerToken(owner)}`

  const [closeDeal, moveBackward] = await Promise.all([
    request(app)
      .patch(`/api/deals/${deal._id}/stage`)
      .set('Authorization', authorization)
      .send({ stage: 'WON' }),
    request(app)
      .patch(`/api/deals/${deal._id}/stage`)
      .set('Authorization', authorization)
      .send({ stage: 'PROPOSAL', reason: 'Reassessing the opportunity' }),
  ])

  const responses = [closeDeal, moveBackward]
  const successful = responses.filter((response) => response.status === 200)
  const rejected = responses.filter((response) => response.status !== 200)
  assert.equal(successful.length, 1)
  assert.equal(rejected.length, 1)
  assert.ok([400, 409].includes(rejected[0].status))

  const storedDeal = await Deal.findById(deal._id)
  assert.ok(storedDeal)
  assert.equal(storedDeal.stage, successful[0].body.deal.stage)
  assert.ok(['WON', 'PROPOSAL'].includes(storedDeal.stage))

  const activities = await DealActivity.find({ deal: deal._id })
  assert.equal(activities.length, 1)
  assert.equal(activities[0].fromStage, 'NEGOTIATION')
  assert.equal(activities[0].toStage, storedDeal.stage)
  assert.equal(
    activities[0].type,
    storedDeal.stage === 'PROPOSAL' ? 'STAGE_MOVED_BACK' : 'STAGE_CHANGED',
  )
  assert.equal(
    activities[0].reason,
    storedDeal.stage === 'PROPOSAL' ? 'Reassessing the opportunity' : null,
  )
})

test('Managers, Deal owners, and EDIT collaborators can add Deal notes', async () => {
  const manager = await createTestUser('MANAGER', 'deal-note-access-manager@example.com')
  const owner = await createTestUser('SALES_REP', 'deal-note-access-owner@example.com')
  const editor = await createTestUser('SALES_REP', 'deal-note-access-editor@example.com')
  const company = await createTestCompany(owner._id.toString())
  const deal = await createDealAtStage(owner._id.toString(), company._id.toString(), 'NEW')
  await DealCollaborator.create({
    deal: deal._id,
    salesRep: editor._id,
    permission: 'EDIT',
  })

  const cases = [
    { user: manager, note: 'Manager note' },
    { user: owner, note: 'Owner note' },
    { user: editor, note: 'Editor note' },
  ]
  for (const { user, note } of cases) {
    const response = await request(app)
      .post(`/api/deals/${deal._id}/notes`)
      .set('Authorization', `Bearer ${bearerToken(user)}`)
      .send({ note })

    assert.equal(response.status, 201)
    assert.equal(response.body.activity.dealId, deal._id.toString())
    assert.equal(response.body.activity.actor.id, user._id.toString())
    assert.equal(response.body.activity.type, 'NOTE_ADDED')
    assert.equal(response.body.activity.note, note)
    assert.deepEqual(response.body.activity.actor, {
      id: user._id.toString(),
      name: user.name,
    })

    const stored = await DealActivity.findById(response.body.activity.id)
    assert.ok(stored)
    assert.equal(stored.deal.toString(), deal._id.toString())
    assert.equal(stored.actor.toString(), user._id.toString())
    assert.equal(stored.type, 'NOTE_ADDED')
    assert.equal(stored.fromStage, null)
    assert.equal(stored.toStage, null)
    assert.equal(stored.reason, null)
    assert.equal(stored.previousOwner, null)
    assert.equal(stored.newOwner, null)
  }
  assert.equal(await DealActivity.countDocuments({ deal: deal._id, type: 'NOTE_ADDED' }), 3)
})

test('VIEW collaborators and unrelated users cannot add Deal notes', async () => {
  const owner = await createTestUser('SALES_REP', 'deal-note-denial-owner@example.com')
  const viewer = await createTestUser('SALES_REP', 'deal-note-denial-viewer@example.com')
  const unrelated = await createTestUser('SALES_REP', 'deal-note-denial-unrelated@example.com')
  const company = await createTestCompany(owner._id.toString())
  const deal = await createDealAtStage(owner._id.toString(), company._id.toString(), 'NEW')
  await DealCollaborator.create({
    deal: deal._id,
    salesRep: viewer._id,
    permission: 'VIEW',
  })

  const viewerResponse = await request(app)
    .post(`/api/deals/${deal._id}/notes`)
    .set('Authorization', `Bearer ${bearerToken(viewer)}`)
    .send({ note: 'Not allowed' })
  const unrelatedResponse = await request(app)
    .post(`/api/deals/${deal._id}/notes`)
    .set('Authorization', `Bearer ${bearerToken(unrelated)}`)
    .send({ note: 'Not allowed' })

  assert.equal(viewerResponse.status, 403)
  assert.equal(unrelatedResponse.status, 404)
  assert.equal(await DealActivity.countDocuments({ deal: deal._id }), 0)
})

test('Deal note API trims notes and rejects empty, non-string, and unexpected input', async () => {
  const owner = await createTestUser('SALES_REP', 'deal-note-validation@example.com')
  const company = await createTestCompany(owner._id.toString())
  const deal = await createDealAtStage(owner._id.toString(), company._id.toString(), 'NEW')
  const authorization = `Bearer ${bearerToken(owner)}`

  const invalidBodies = [
    { note: '' },
    { note: '   ' },
    { note: 123 },
    { note: 'Valid note', extra: 'unexpected' },
  ]
  for (const body of invalidBodies) {
    const response = await request(app)
      .post(`/api/deals/${deal._id}/notes`)
      .set('Authorization', authorization)
      .send(body)
    assert.equal(response.status, 400)
  }

  const valid = await request(app)
    .post(`/api/deals/${deal._id}/notes`)
    .set('Authorization', authorization)
    .send({ note: '  Trimmed note  ' })
  assert.equal(valid.status, 201)
  assert.equal(valid.body.activity.note, 'Trimmed note')
  assert.equal(await DealActivity.countDocuments({ deal: deal._id, type: 'NOTE_ADDED' }), 1)
})

test('Deal activity history preserves read access and serializes only safe actor fields', async () => {
  const manager = await createTestUser('MANAGER', 'deal-history-access-manager@example.com')
  const owner = await createTestUser('SALES_REP', 'deal-history-access-owner@example.com')
  const editor = await createTestUser('SALES_REP', 'deal-history-access-editor@example.com')
  const viewer = await createTestUser('SALES_REP', 'deal-history-access-viewer@example.com')
  const unrelated = await createTestUser('SALES_REP', 'deal-history-access-unrelated@example.com')
  const company = await createTestCompany(owner._id.toString())
  const deal = await createDealAtStage(owner._id.toString(), company._id.toString(), 'NEW')
  await DealCollaborator.create([
    { deal: deal._id, salesRep: editor._id, permission: 'EDIT' },
    { deal: deal._id, salesRep: viewer._id, permission: 'VIEW' },
  ])
  await DealActivity.create({
    deal: deal._id,
    actor: manager._id,
    type: 'NOTE_ADDED',
    note: 'History note',
  })

  for (const user of [manager, owner, editor, viewer]) {
    const response = await request(app)
      .get(`/api/deals/${deal._id}/activity`)
      .set('Authorization', `Bearer ${bearerToken(user)}`)

    assert.equal(response.status, 200)
    assert.equal(response.body.activities.length, 1)
    const [activity] = response.body.activities
    assert.deepEqual(Object.keys(activity).sort(), [
      'actor',
      'createdAt',
      'dealId',
      'fromStage',
      'id',
      'newOwnerId',
      'note',
      'previousOwnerId',
      'reason',
      'toStage',
      'type',
    ])
    assert.deepEqual(Object.keys(activity.actor).sort(), ['id', 'name'])
    assert.deepEqual(activity.actor, { id: manager._id.toString(), name: manager.name })
    assert.equal(activity.dealId, deal._id.toString())
    assert.equal(activity.note, 'History note')
    assert.equal(JSON.stringify(activity).includes('passwordHash'), false)
    assert.equal(JSON.stringify(activity).includes('email'), false)
    assert.equal(JSON.stringify(activity).includes('role'), false)
  }

  const denied = await request(app)
    .get(`/api/deals/${deal._id}/activity`)
    .set('Authorization', `Bearer ${bearerToken(unrelated)}`)
  assert.equal(denied.status, 404)
})

test('Deal activity history uses chronological order and _id tie-breaking', async () => {
  const owner = await createTestUser('SALES_REP', 'deal-history-ordering@example.com')
  const company = await createTestCompany(owner._id.toString())
  const deal = await createDealAtStage(owner._id.toString(), company._id.toString(), 'NEW')
  const timestamp = new Date('2030-10-25T00:00:00.000Z')
  const ids = [
    new mongoose.default.Types.ObjectId('00000000000000000000000c'),
    new mongoose.default.Types.ObjectId('00000000000000000000000a'),
    new mongoose.default.Types.ObjectId('00000000000000000000000b'),
  ]
  await DealActivity.insertMany(
    [
      {
        _id: ids[0],
        deal: deal._id,
        actor: owner._id,
        type: 'NOTE_ADDED',
        note: 'Later',
        createdAt: new Date(timestamp.getTime() + 1000),
      },
      {
        _id: ids[1],
        deal: deal._id,
        actor: owner._id,
        type: 'NOTE_ADDED',
        note: 'First by id',
        createdAt: timestamp,
      },
      {
        _id: ids[2],
        deal: deal._id,
        actor: owner._id,
        type: 'NOTE_ADDED',
        note: 'Second by id',
        createdAt: timestamp,
      },
    ],
    { timestamps: false },
  )

  const response = await request(app)
    .get(`/api/deals/${deal._id}/activity`)
    .set('Authorization', `Bearer ${bearerToken(owner)}`)

  assert.equal(response.status, 200)
  assert.deepEqual(
    response.body.activities.map((activity: { id: string }) => activity.id),
    [ids[1].toString(), ids[2].toString(), ids[0].toString()],
  )
})

test('Global Deal activity feed enforces visibility before filters and pagination', async () => {
  const manager = await createTestUser('MANAGER', 'global-activity-manager@example.com')
  const viewer = await createTestUser('SALES_REP', 'global-activity-viewer@example.com')
  const companyOnly = await createTestUser(
    'SALES_REP',
    'global-activity-company-only@example.com',
  )
  const unrelatedOwner = await createTestUser(
    'SALES_REP',
    'global-activity-unrelated-owner@example.com',
  )
  const unrelated = await createTestUser('SALES_REP', 'global-activity-unrelated@example.com')

  const ownedCompany = await createTestCompany(viewer._id.toString(), 'Owned Company')
  const viewerCompany = await createTestCompany(
    unrelatedOwner._id.toString(),
    'Viewer Company',
  )
  const companyOnlyCompany = await createTestCompany(
    unrelatedOwner._id.toString(),
    'Company Only Company',
  )
  const unrelatedCompany = await createTestCompany(
    unrelatedOwner._id.toString(),
    'Unrelated Company',
  )

  const ownedDeal = await createDiscoveryDeal(
    viewer._id.toString(),
    ownedCompany._id.toString(),
    { title: 'Owned Alpha Deal' },
  )
  const viewerDeal = await createDiscoveryDeal(
    unrelatedOwner._id.toString(),
    viewerCompany._id.toString(),
    { title: 'Shared Beta Deal' },
  )
  const companyOnlyDeal = await createDiscoveryDeal(
    unrelatedOwner._id.toString(),
    companyOnlyCompany._id.toString(),
    { title: 'Company-only Hidden Deal' },
  )
  const unrelatedDeal = await createDiscoveryDeal(
    unrelatedOwner._id.toString(),
    unrelatedCompany._id.toString(),
    { title: 'Unrelated Hidden Deal' },
  )

  await DealCollaborator.create({
    deal: viewerDeal._id,
    salesRep: viewer._id,
    permission: 'VIEW',
  })
  await CompanyCollaborator.create({
    company: companyOnlyCompany._id,
    salesRep: companyOnly._id,
    permission: 'EDIT',
  })
  await DealActivity.insertMany(
    [
      {
        deal: ownedDeal._id,
        actor: manager._id,
        type: 'NOTE_ADDED',
        note: 'Visible note',
        createdAt: new Date('2031-01-01T00:00:00.000Z'),
      },
      {
        deal: viewerDeal._id,
        actor: manager._id,
        type: 'STAGE_MOVED_BACK',
        fromStage: 'PROPOSAL',
        toStage: 'QUALIFIED',
        reason: 'Customer requested more time',
        createdAt: new Date('2031-01-02T00:00:00.000Z'),
      },
      {
        deal: companyOnlyDeal._id,
        actor: manager._id,
        type: 'STAGE_CHANGED',
        fromStage: 'NEW',
        toStage: 'QUALIFIED',
        createdAt: new Date('2031-01-03T00:00:00.000Z'),
      },
      {
        deal: unrelatedDeal._id,
        actor: manager._id,
        type: 'NOTE_ADDED',
        note: 'Not visible',
        createdAt: new Date('2031-01-04T00:00:00.000Z'),
      },
    ],
    { timestamps: false },
  )

  const firstPage = await request(app)
    .get('/api/deals/activity?page=1&pageSize=1')
    .set('Authorization', `Bearer ${bearerToken(viewer)}`)
  assert.equal(firstPage.status, 200)
  assert.equal(firstPage.body.pagination.total, 2)
  assert.equal(firstPage.body.pagination.totalPages, 2)
  assert.equal(firstPage.body.activities.length, 1)
  assert.equal(firstPage.body.activities[0].dealId, ownedDeal._id.toString())

  const secondPage = await request(app)
    .get('/api/deals/activity?page=2&pageSize=1')
    .set('Authorization', `Bearer ${bearerToken(viewer)}`)
  assert.equal(secondPage.status, 200)
  assert.equal(secondPage.body.pagination.page, 2)
  assert.equal(secondPage.body.pagination.total, 2)
  assert.equal(secondPage.body.activities[0].dealId, viewerDeal._id.toString())

  const filtered = await request(app)
    .get(
      `/api/deals/activity?type=STAGE_MOVED_BACK&dealId=${viewerDeal._id}&search=Shared`,
    )
    .set('Authorization', `Bearer ${bearerToken(viewer)}`)
  assert.equal(filtered.status, 200)
  assert.equal(filtered.body.activities.length, 1)
  const [activity] = filtered.body.activities
  assert.equal(activity.dealTitle, 'Shared Beta Deal')
  assert.equal(activity.companyName, 'Viewer Company')
  assert.equal(activity.ownerSalesRepId, unrelatedOwner._id.toString())
  assert.equal(activity.reason, 'Customer requested more time')
  assert.deepEqual(Object.keys(activity).sort(), [
    'actor',
    'companyName',
    'createdAt',
    'dealId',
    'dealTitle',
    'fromStage',
    'id',
    'newOwnerId',
    'note',
    'ownerSalesRepId',
    'previousOwnerId',
    'reason',
    'toStage',
    'type',
  ])
  assert.deepEqual(Object.keys(activity.actor).sort(), ['id', 'name'])
  assert.equal(activity.actor.name, manager.name)
  assert.equal(JSON.stringify(activity).includes('passwordHash'), false)
  assert.equal(JSON.stringify(activity).includes('email'), false)
  assert.equal(JSON.stringify(activity).includes('role'), false)

  for (const inaccessibleDeal of [companyOnlyDeal, unrelatedDeal]) {
    const inaccessible = await request(app)
      .get(`/api/deals/activity?dealId=${inaccessibleDeal._id}`)
      .set('Authorization', `Bearer ${bearerToken(viewer)}`)
    assert.equal(inaccessible.status, 200)
    assert.equal(inaccessible.body.pagination.total, 0)
    assert.deepEqual(inaccessible.body.activities, [])
  }

  const companyOnlyResponse = await request(app)
    .get('/api/deals/activity')
    .set('Authorization', `Bearer ${bearerToken(companyOnly)}`)
  assert.equal(companyOnlyResponse.status, 200)
  assert.equal(companyOnlyResponse.body.pagination.total, 0)

  const managerResponse = await request(app)
    .get('/api/deals/activity')
    .set('Authorization', `Bearer ${bearerToken(manager)}`)
  assert.equal(managerResponse.status, 200)
  assert.equal(managerResponse.body.pagination.total, 4)

  const invalidType = await request(app)
    .get('/api/deals/activity?type=PASSWORD_CHANGED')
    .set('Authorization', `Bearer ${bearerToken(manager)}`)
  assert.equal(invalidType.status, 400)
})

test('Deal note insertion failure leaves no NOTE_ADDED activity', async () => {
  const owner = await createTestUser('SALES_REP', 'deal-note-insertion-failure@example.com')
  const company = await createTestCompany(owner._id.toString())
  const deal = await createDealAtStage(owner._id.toString(), company._id.toString(), 'NEW')
  let response: SupertestResponse
  await setCollectionValidator(DealActivity.collection.name, {
    type: { $in: ['REJECTED_BY_TEST_VALIDATOR'] },
  })
  try {
    response = await request(app)
      .post(`/api/deals/${deal._id}/notes`)
      .set('Authorization', `Bearer ${bearerToken(owner)}`)
      .send({ note: 'Persistence should fail' })
  } finally {
    await setCollectionValidator(DealActivity.collection.name, {})
  }

  assert.equal(response.status, 500)
  assert.equal(
    await DealActivity.countDocuments({ deal: deal._id, type: 'NOTE_ADDED' }),
    0,
  )
})

test('Existing Deal documents without stage safely behave as NEW', async () => {
  const owner = await createTestUser('SALES_REP', 'deal-lifecycle-existing@example.com')
  const company = await createTestCompany(owner._id.toString())
  const inserted = await mongoose.default.connection.collection('deals').insertOne({
    title: 'Legacy deal',
    value: mongoose.default.Types.Decimal128.fromString('99.2500'),
    expectedCloseDate: new Date('2030-10-25T00:00:00.000Z'),
    ownerSalesRep: owner._id,
    company: company._id,
    createdAt: new Date(),
    updatedAt: new Date(),
  })

  const raw = await mongoose.default.connection.collection('deals').findOne({ _id: inserted.insertedId })
  assert.ok(raw)
  assert.equal('stage' in raw, false)

  const detail = await request(app)
    .get(`/api/deals/${inserted.insertedId.toString()}`)
    .set('Authorization', `Bearer ${bearerToken(owner)}`)

  assert.equal(detail.status, 200)
  assert.equal(detail.body.deal.stage, 'NEW')
  assert.equal(detail.body.deal.stageBeforeClosure, null)

  const stored = await Deal.findById(inserted.insertedId)
  assert.ok(stored)
  assert.equal(stored.stage, 'NEW')
  assert.equal(stored.stageBeforeClosure, null)
})

test('Invalid lifecycle model values are rejected', async () => {
  const owner = await createTestUser('SALES_REP', 'deal-lifecycle-invalid@example.com')
  const company = await createTestCompany(owner._id.toString())

  const invalidStage = new Deal({
    title: 'Invalid stage',
    value: mongoose.default.Types.Decimal128.fromString('10.00'),
    expectedCloseDate: new Date('2030-10-25T00:00:00.000Z'),
    ownerSalesRep: owner._id,
    company: company._id,
    stage: 'CLOSED' as never,
  })
  const invalidStageBeforeClosure = new Deal({
    title: 'Invalid pre-close stage',
    value: mongoose.default.Types.Decimal128.fromString('10.00'),
    expectedCloseDate: new Date('2030-10-25T00:00:00.000Z'),
    ownerSalesRep: owner._id,
    company: company._id,
    stage: 'NEW',
    stageBeforeClosure: 'CLOSED' as never,
  })

  await assert.rejects(() => invalidStage.validate())
  await assert.rejects(() => invalidStageBeforeClosure.validate())
})

test('DealActivity records can be created with nullable optional fields and no updatedAt', async () => {
  const actor = await createTestUser('SALES_REP', 'activity-create@example.com')
  const company = await createTestCompany(actor._id.toString())
  const deal = await Deal.create({
    title: 'Activity creation deal',
    value: mongoose.default.Types.Decimal128.fromString('10.00'),
    expectedCloseDate: new Date('2030-10-25T00:00:00.000Z'),
    ownerSalesRep: actor._id,
    company: company._id,
  })

  const activity = await DealActivity.create({
    deal: deal._id,
    actor: actor._id,
    type: 'DEAL_CREATED',
  })

  assert.equal(activity.deal.toString(), deal._id.toString())
  assert.equal(activity.actor.toString(), actor._id.toString())
  assert.equal(activity.type, 'DEAL_CREATED')
  assert.equal(activity.fromStage, null)
  assert.equal(activity.toStage, null)
  assert.equal(activity.reason, null)
  assert.equal(activity.note, null)
  assert.equal(activity.previousOwner, null)
  assert.equal(activity.newOwner, null)
  assert.ok(activity.createdAt instanceof Date)
  assert.equal('updatedAt' in activity.toObject(), false)
})

test('DealActivity requires Deal, actor, and a valid event type', async () => {
  const missingRequired = new DealActivity({}).validate()
  await assert.rejects(missingRequired, (error: unknown) => {
    assert.ok(error instanceof mongoose.default.Error.ValidationError)
    assert.ok(error.errors.deal)
    assert.ok(error.errors.actor)
    assert.ok(error.errors.type)
    return true
  })

  const invalidType = new DealActivity({
    deal: new mongoose.default.Types.ObjectId(),
    actor: new mongoose.default.Types.ObjectId(),
    type: 'INVALID_EVENT' as never,
  }).validate()
  await assert.rejects(invalidType)
})

test('DealActivity rejects invalid fromStage and toStage values', async () => {
  const invalidFromStage = new DealActivity({
    deal: new mongoose.default.Types.ObjectId(),
    actor: new mongoose.default.Types.ObjectId(),
    type: 'STAGE_CHANGED',
    fromStage: 'CLOSED' as never,
    toStage: 'QUALIFIED',
  }).validate()
  const invalidToStage = new DealActivity({
    deal: new mongoose.default.Types.ObjectId(),
    actor: new mongoose.default.Types.ObjectId(),
    type: 'STAGE_CHANGED',
    fromStage: 'NEW',
    toStage: 'CLOSED' as never,
  }).validate()

  await assert.rejects(invalidFromStage)
  await assert.rejects(invalidToStage)
})

test('DealActivity rejects update and delete operations', async () => {
  const actor = await createTestUser('SALES_REP', 'activity-update-delete@example.com')
  const company = await createTestCompany(actor._id.toString())
  const deal = await Deal.create({
    title: 'Activity immutable deal',
    value: mongoose.default.Types.Decimal128.fromString('10.00'),
    expectedCloseDate: new Date('2030-10-25T00:00:00.000Z'),
    ownerSalesRep: actor._id,
    company: company._id,
  })
  const activity = await DealActivity.create({
    deal: deal._id,
    actor: actor._id,
    type: 'NOTE_ADDED',
    note: 'Original note',
  })

  await assert.rejects(() =>
    DealActivity.updateOne({ _id: activity._id }, { $set: { note: 'Changed note' } }),
  )
  await assert.rejects(() => DealActivity.deleteOne({ _id: activity._id }))
  await assert.rejects(() => activity.deleteOne())
  await assert.rejects(() => activity.updateOne({ $set: { note: 'Changed note' } }))
  assert.equal(await DealActivity.countDocuments({ _id: activity._id }), 1)
})

test('DealActivity rejects saving changes to a persisted document', async () => {
  const actor = await createTestUser('SALES_REP', 'activity-save@example.com')
  const company = await createTestCompany(actor._id.toString())
  const deal = await Deal.create({
    title: 'Activity save protection deal',
    value: mongoose.default.Types.Decimal128.fromString('10.00'),
    expectedCloseDate: new Date('2030-10-25T00:00:00.000Z'),
    ownerSalesRep: actor._id,
    company: company._id,
  })
  const created = await DealActivity.create({
    deal: deal._id,
    actor: actor._id,
    type: 'NOTE_ADDED',
    note: 'Original note',
  })
  const persisted = await DealActivity.findById(created._id)
  assert.ok(persisted)

  persisted.note = 'Changed note'
  await assert.rejects(() => persisted.save())

  const stored = await DealActivity.findById(created._id)
  assert.ok(stored)
  assert.equal(stored.note, 'Original note')
})

test('DealActivity rejects replacement and bulk-write mutation paths', async () => {
  const actor = await createTestUser('SALES_REP', 'activity-replace-bulk@example.com')
  const company = await createTestCompany(actor._id.toString())
  const deal = await Deal.create({
    title: 'Activity replacement deal',
    value: mongoose.default.Types.Decimal128.fromString('10.00'),
    expectedCloseDate: new Date('2030-10-25T00:00:00.000Z'),
    ownerSalesRep: actor._id,
    company: company._id,
  })
  const activity = await DealActivity.create({
    deal: deal._id,
    actor: actor._id,
    type: 'NOTE_ADDED',
    note: 'Original note',
  })

  await assert.rejects(() =>
    DealActivity.replaceOne(
      { _id: activity._id },
      { deal: deal._id, actor: actor._id, type: 'NOTE_ADDED', note: 'Replacement' },
    ),
  )
  await assert.rejects(() =>
    DealActivity.bulkWrite([
      { updateOne: { filter: { _id: activity._id }, update: { $set: { note: 'Bulk update' } } } },
    ]),
  )
  assert.equal(await DealActivity.findById(activity._id).then((record) => record?.note), 'Original note')
})

test('DealActivity can be retrieved chronologically for a Deal', async () => {
  const actor = await createTestUser('SALES_REP', 'activity-chronology@example.com')
  const company = await createTestCompany(actor._id.toString())
  const deal = await Deal.create({
    title: 'Activity chronology deal',
    value: mongoose.default.Types.Decimal128.fromString('10.00'),
    expectedCloseDate: new Date('2030-10-25T00:00:00.000Z'),
    ownerSalesRep: actor._id,
    company: company._id,
  })

  const createdAt = new Date('2030-10-25T00:00:00.000Z')
  const lowerId = new mongoose.default.Types.ObjectId('000000000000000000000001')
  const higherId = new mongoose.default.Types.ObjectId('000000000000000000000002')
  const inserted = await DealActivity.insertMany(
    [
      {
        _id: higherId,
        deal: deal._id,
        actor: actor._id,
        type: 'NOTE_ADDED',
        note: 'Second by id',
        createdAt,
      },
      {
        _id: lowerId,
        deal: deal._id,
        actor: actor._id,
        type: 'DEAL_CREATED',
        createdAt,
      },
    ],
    { timestamps: false },
  )
  const activities = await DealActivity.find({ deal: deal._id }).sort({ createdAt: 1, _id: 1 })

  assert.equal(inserted[0].createdAt.getTime(), inserted[1].createdAt.getTime())
  assert.deepEqual(
    activities.map((activity) => activity._id.toString()),
    [lowerId.toString(), higherId.toString()],
  )
})

test('Bulk Deal reassignment validates Manager access and treats same-owner input as a no-op', async () => {
  const manager = await createTestUser('MANAGER', 'bulk-reassign-manager@example.com')
  const owner = await createTestUser('SALES_REP', 'bulk-reassign-owner@example.com')
  const otherOwner = await createTestUser('SALES_REP', 'bulk-reassign-other@example.com')
  const company = await createTestCompany(owner._id.toString())
  const deal = await createDealAtStage(owner._id.toString(), company._id.toString(), 'NEW')
  const originalUpdatedAt = deal.updatedAt.getTime()
  const body = {
    dealIds: [deal._id.toString()],
    ownerSalesRepId: owner._id.toString(),
  }

  const forbidden = await request(app)
    .post('/api/deals/bulk/reassign')
    .set('Authorization', `Bearer ${bearerToken(otherOwner)}`)
    .send(body)
  assert.equal(forbidden.status, 403)

  const malformedBatch = await request(app)
    .post('/api/deals/bulk/reassign')
    .set('Authorization', `Bearer ${bearerToken(manager)}`)
    .send({ ...body, dealIds: [body.dealIds[0], body.dealIds[0]] })
  const oversizedBatch = await request(app)
    .post('/api/deals/bulk/reassign')
    .set('Authorization', `Bearer ${bearerToken(manager)}`)
    .send({
      ...body,
      dealIds: Array.from({ length: 101 }, () => new mongoose.default.Types.ObjectId().toString()),
    })
  const unexpectedField = await request(app)
    .post('/api/deals/bulk/reassign')
    .set('Authorization', `Bearer ${bearerToken(manager)}`)
    .send({ ...body, unexpected: true })
  const invalidOwner = await request(app)
    .post('/api/deals/bulk/reassign')
    .set('Authorization', `Bearer ${bearerToken(manager)}`)
    .send({ ...body, ownerSalesRepId: new mongoose.default.Types.ObjectId().toString() })
  assert.equal(malformedBatch.status, 400)
  assert.equal(oversizedBatch.status, 400)
  assert.equal(unexpectedField.status, 400)
  assert.equal(invalidOwner.status, 400)

  const sameOwner = await request(app)
    .post('/api/deals/bulk/reassign')
    .set('Authorization', `Bearer ${bearerToken(manager)}`)
    .send(body)
  assert.equal(sameOwner.status, 200)
  assert.deepEqual(sameOwner.body.summary, { successCount: 1, rejectionCount: 0 })
  assert.equal(sameOwner.body.results[0].status, 'succeeded')
  assert.equal(sameOwner.body.results[0].changed, false)
  assert.equal(sameOwner.body.results[0].deal.ownerSalesRepId, owner._id.toString())

  const storedDeal = await Deal.findById(deal._id)
  assert.ok(storedDeal)
  assert.equal(storedDeal.updatedAt.getTime(), originalUpdatedAt)
  assert.equal(await DealActivity.countDocuments({ deal: deal._id, type: 'OWNER_REASSIGNED' }), 0)
})

test('Bulk reassignment preserves successes and rolls back an item whose activity insert fails', async () => {
  const manager = await createTestUser('MANAGER', 'bulk-reassign-rollback-manager@example.com')
  const owner = await createTestUser('SALES_REP', 'bulk-reassign-rollback-owner@example.com')
  const newOwner = await createTestUser('SALES_REP', 'bulk-reassign-rollback-new@example.com')
  const company = await createTestCompany(owner._id.toString())
  const successfulDeal = await createDealAtStage(owner._id.toString(), company._id.toString(), 'NEW')
  const rejectedDeal = await createDealAtStage(owner._id.toString(), company._id.toString(), 'NEW')
  await DealCollaborator.create([
    { deal: successfulDeal._id, salesRep: newOwner._id, permission: 'EDIT' },
    { deal: rejectedDeal._id, salesRep: newOwner._id, permission: 'VIEW' },
  ])

  let response: SupertestResponse
  await setCollectionValidator(DealActivity.collection.name, {
    deal: { $ne: rejectedDeal._id },
  })
  try {
    response = await request(app)
      .post('/api/deals/bulk/reassign')
      .set('Authorization', `Bearer ${bearerToken(manager)}`)
      .send({
        dealIds: [successfulDeal._id.toString(), rejectedDeal._id.toString()],
        ownerSalesRepId: newOwner._id.toString(),
      })
  } finally {
    await setCollectionValidator(DealActivity.collection.name, {})
  }

  assert.equal(response.status, 200)
  assert.deepEqual(response.body.summary, { successCount: 1, rejectionCount: 1 })
  assert.deepEqual(
    response.body.results.map((result: { status: string }) => result.status),
    ['succeeded', 'rejected'],
  )
  assert.equal(response.body.results[0].dealId, successfulDeal._id.toString())
  assert.equal(response.body.results[1].dealId, rejectedDeal._id.toString())
  assert.equal(response.body.results[1].error.statusCode, 500)

  assert.equal(
    (await Deal.findById(successfulDeal._id))?.ownerSalesRep.toString(),
    newOwner._id.toString(),
  )
  assert.equal(
    await DealCollaborator.countDocuments({ deal: successfulDeal._id, salesRep: newOwner._id }),
    0,
  )
  assert.equal(
    await DealActivity.countDocuments({
      deal: successfulDeal._id,
      type: 'OWNER_REASSIGNED',
      actor: manager._id,
      previousOwner: owner._id,
      newOwner: newOwner._id,
    }),
    1,
  )
  assert.equal(
    await DealCollaborator.countDocuments({ deal: successfulDeal._id, salesRep: owner._id }),
    0,
  )

  assert.equal(
    (await Deal.findById(rejectedDeal._id))?.ownerSalesRep.toString(),
    owner._id.toString(),
  )
  assert.equal(
    await DealCollaborator.countDocuments({ deal: rejectedDeal._id, salesRep: newOwner._id }),
    1,
  )
  assert.equal(
    await DealActivity.countDocuments({
      deal: rejectedDeal._id,
      type: 'OWNER_REASSIGNED',
    }),
    0,
  )
})

test('Bulk stage advancement preserves EDIT access, forward validation, and closure state', async () => {
  const manager = await createTestUser('MANAGER', 'bulk-stage-manager@example.com')
  const owner = await createTestUser('SALES_REP', 'bulk-stage-owner@example.com')
  const viewer = await createTestUser('SALES_REP', 'bulk-stage-viewer@example.com')
  const editor = await createTestUser('SALES_REP', 'bulk-stage-editor@example.com')
  const unrelated = await createTestUser('SALES_REP', 'bulk-stage-unrelated@example.com')
  const company = await createTestCompany(owner._id.toString())
  const managerDeal = await createDealAtStage(owner._id.toString(), company._id.toString(), 'NEW')
  const ownerDeal = await createDealAtStage(owner._id.toString(), company._id.toString(), 'NEW')
  const viewerDeal = await createDealAtStage(owner._id.toString(), company._id.toString(), 'NEW')
  const editorDeal = await createDealAtStage(owner._id.toString(), company._id.toString(), 'NEW')
  const unrelatedDeal = await createDealAtStage(owner._id.toString(), company._id.toString(), 'NEW')
  const invalidStageResponse = await request(app)
    .post('/api/deals/bulk/stage')
    .set('Authorization', `Bearer ${bearerToken(manager)}`)
    .send({ dealIds: [managerDeal._id.toString()], stage: 'CLOSED' })
  const duplicateIdsResponse = await request(app)
    .post('/api/deals/bulk/stage')
    .set('Authorization', `Bearer ${bearerToken(manager)}`)
    .send({
      dealIds: [managerDeal._id.toString(), managerDeal._id.toString()],
      stage: 'QUALIFIED',
    })
  assert.equal(invalidStageResponse.status, 400)
  assert.equal(duplicateIdsResponse.status, 400)
  await DealCollaborator.create([
    { deal: viewerDeal._id, salesRep: viewer._id, permission: 'VIEW' },
    { deal: editorDeal._id, salesRep: editor._id, permission: 'EDIT' },
  ])

  const cases = [
    { user: manager, deal: managerDeal, status: 'succeeded' },
    { user: owner, deal: ownerDeal, status: 'succeeded' },
    { user: viewer, deal: viewerDeal, status: 'rejected' },
    { user: editor, deal: editorDeal, status: 'succeeded' },
    { user: unrelated, deal: unrelatedDeal, status: 'rejected' },
  ]
  for (const { user, deal, status } of cases) {
    const response = await request(app)
      .post('/api/deals/bulk/stage')
      .set('Authorization', `Bearer ${bearerToken(user)}`)
      .send({ dealIds: [deal._id.toString()], stage: 'QUALIFIED' })
    assert.equal(response.status, 200)
    assert.equal(response.body.results[0].status, status)
  }

  const closedDeal = await createDealAtStage(owner._id.toString(), company._id.toString(), 'NEGOTIATION')
  const closeResponse = await request(app)
    .post('/api/deals/bulk/stage')
    .set('Authorization', `Bearer ${bearerToken(manager)}`)
    .send({ dealIds: [closedDeal._id.toString()], stage: 'WON' })
  assert.equal(closeResponse.body.results[0].status, 'succeeded')
  assert.equal(closeResponse.body.results[0].deal.stageBeforeClosure, 'NEGOTIATION')
  const backwardResponse = await request(app)
    .post('/api/deals/bulk/stage')
    .set('Authorization', `Bearer ${bearerToken(manager)}`)
    .send({ dealIds: [closedDeal._id.toString()], stage: 'PROPOSAL' })
  assert.equal(backwardResponse.body.results[0].status, 'rejected')
  assert.equal((await Deal.findById(closedDeal._id))?.stage, 'WON')
  const backwardDeal = await createDealAtStage(owner._id.toString(), company._id.toString(), 'QUALIFIED')
  const rejectedBackward = await request(app)
    .post('/api/deals/bulk/stage')
    .set('Authorization', `Bearer ${bearerToken(manager)}`)
    .send({ dealIds: [backwardDeal._id.toString()], stage: 'NEW' })
  assert.equal(rejectedBackward.body.results[0].status, 'rejected')
  assert.equal((await Deal.findById(backwardDeal._id))?.stage, 'QUALIFIED')

  for (const { user, deal, status } of cases) {
    const persisted = await Deal.findById(deal._id)
    assert.ok(persisted)
    assert.equal(persisted.stage, status === 'succeeded' ? 'QUALIFIED' : 'NEW')
  }
  assert.equal(
    await DealActivity.countDocuments({ deal: editorDeal._id, type: 'STAGE_CHANGED' }),
    1,
  )
  assert.equal(await DealActivity.countDocuments({ deal: viewerDeal._id }), 0)
})

test('Bulk stage activity failures roll back only the failing Deal', async () => {
  const manager = await createTestUser('MANAGER', 'bulk-stage-rollback-manager@example.com')
  const owner = await createTestUser('SALES_REP', 'bulk-stage-rollback-owner@example.com')
  const company = await createTestCompany(owner._id.toString())
  const successfulDeal = await createDealAtStage(owner._id.toString(), company._id.toString(), 'NEW')
  const rejectedDeal = await createDealAtStage(owner._id.toString(), company._id.toString(), 'NEW')

  let response: SupertestResponse
  await setCollectionValidator(DealActivity.collection.name, {
    deal: { $ne: rejectedDeal._id },
  })
  try {
    response = await request(app)
      .post('/api/deals/bulk/stage')
      .set('Authorization', `Bearer ${bearerToken(manager)}`)
      .send({
        dealIds: [successfulDeal._id.toString(), rejectedDeal._id.toString()],
        stage: 'QUALIFIED',
      })
  } finally {
    await setCollectionValidator(DealActivity.collection.name, {})
  }

  assert.equal(response.body.summary.successCount, 1)
  assert.equal(response.body.summary.rejectionCount, 1)
  assert.equal((await Deal.findById(successfulDeal._id))?.stage, 'QUALIFIED')
  assert.equal((await Deal.findById(rejectedDeal._id))?.stage, 'NEW')
  assert.equal(await DealActivity.countDocuments({ deal: successfulDeal._id }), 1)
  assert.equal(await DealActivity.countDocuments({ deal: rejectedDeal._id }), 0)
})

test('Concurrent bulk operations do not create duplicate activities', async () => {
  const manager = await createTestUser('MANAGER', 'bulk-concurrency-manager@example.com')
  const owner = await createTestUser('SALES_REP', 'bulk-concurrency-owner@example.com')
  const newOwner = await createTestUser('SALES_REP', 'bulk-concurrency-new@example.com')
  const company = await createTestCompany(owner._id.toString())
  const stageDeal = await createDealAtStage(owner._id.toString(), company._id.toString(), 'NEW')
  const ownerDeal = await createDealAtStage(owner._id.toString(), company._id.toString(), 'NEW')

  const stageResponses = await Promise.all([
    request(app)
      .post('/api/deals/bulk/stage')
      .set('Authorization', `Bearer ${bearerToken(owner)}`)
      .send({ dealIds: [stageDeal._id.toString()], stage: 'QUALIFIED' }),
    request(app)
      .post('/api/deals/bulk/stage')
      .set('Authorization', `Bearer ${bearerToken(owner)}`)
      .send({ dealIds: [stageDeal._id.toString()], stage: 'QUALIFIED' }),
  ])
  assert.ok(stageResponses.every((response) => response.status === 200))
  assert.equal(
    stageResponses.flatMap((response) => response.body.results)
      .filter((result) => result.status === 'succeeded').length,
    1,
  )
  assert.equal(await DealActivity.countDocuments({ deal: stageDeal._id, type: 'STAGE_CHANGED' }), 1)

  const reassignmentResponses = await Promise.all([
    request(app)
      .post('/api/deals/bulk/reassign')
      .set('Authorization', `Bearer ${bearerToken(manager)}`)
      .send({ dealIds: [ownerDeal._id.toString()], ownerSalesRepId: newOwner._id.toString() }),
    request(app)
      .post('/api/deals/bulk/reassign')
      .set('Authorization', `Bearer ${bearerToken(manager)}`)
      .send({ dealIds: [ownerDeal._id.toString()], ownerSalesRepId: newOwner._id.toString() }),
  ])
  assert.ok(reassignmentResponses.every((response) => response.status === 200))
  const ownerResults = reassignmentResponses.flatMap((response) => response.body.results)
  assert.equal(ownerResults.filter((result) => result.status === 'succeeded').length, 2)
  assert.equal(ownerResults.filter((result) => result.changed).length, 1)
  assert.equal(
    await DealActivity.countDocuments({ deal: ownerDeal._id, type: 'OWNER_REASSIGNED' }),
    1,
  )
})

test('CSV export streams only open visible Deals and escapes spreadsheet formulas', async () => {
  const manager = await createTestUser('MANAGER', 'deal-csv-manager@example.com')
  const owner = await createTestUser('SALES_REP', 'deal-csv-owner@example.com')
  const collaborator = await createTestUser('SALES_REP', 'deal-csv-collaborator@example.com')
  const companyOnly = await createTestUser('SALES_REP', 'deal-csv-company-only@example.com')
  const unrelated = await createTestUser('SALES_REP', 'deal-csv-unrelated@example.com')
  const outsider = await createTestUser('SALES_REP', 'deal-csv-outsider@example.com')
  const formulaCompany = await createTestCompany(owner._id.toString(), '=1+2,"Company"')
  const otherCompany = await createTestCompany(unrelated._id.toString(), 'Private Company')
  const ownedDeal = await createDiscoveryDeal(owner._id.toString(), formulaCompany._id.toString(), {
    title: '=1+1,"quoted"',
    value: '1234.5600',
    stage: 'NEW',
  })
  const collaboratorDeal = await createDealAtStage(
    unrelated._id.toString(),
    otherCompany._id.toString(),
    'PROPOSAL',
  )
  const hiddenDeal = await createDealAtStage(
    unrelated._id.toString(),
    otherCompany._id.toString(),
    'NEW',
  )
  const qualifiedDeal = await createDiscoveryDeal(
    owner._id.toString(),
    formulaCompany._id.toString(),
    { title: 'Qualified Deal', value: '1000.00', stage: 'QUALIFIED' },
  )
  const maximumPrecisionDeal = await createDiscoveryDeal(
    owner._id.toString(),
    formulaCompany._id.toString(),
    {
      title: 'Maximum precision Deal',
      value: '9999999999999999999999999999999999',
      stage: 'QUALIFIED',
    },
  )
  const negotiationDeal = await createDiscoveryDeal(
    owner._id.toString(),
    formulaCompany._id.toString(),
    { title: 'Negotiation Deal', value: '1000.00', stage: 'NEGOTIATION' },
  )
  const closedDeal = await createDealAtStage(
    owner._id.toString(),
    formulaCompany._id.toString(),
    'NEGOTIATION',
  )
  const lostDeal = await createDealAtStage(
    owner._id.toString(),
    formulaCompany._id.toString(),
    'LOST',
  )
  const legacyDealId = new mongoose.default.Types.ObjectId()
  await mongoose.default.connection.collection('deals').insertOne({
    _id: legacyDealId,
    title: 'Legacy open Deal',
    value: mongoose.default.Types.Decimal128.fromString('15.000'),
    expectedCloseDate: new Date('2030-10-25T00:00:00.000Z'),
    ownerSalesRep: owner._id,
    company: formulaCompany._id,
    createdAt: new Date(),
    updatedAt: new Date(),
  })
  await DealCollaborator.create({
    deal: collaboratorDeal._id,
    salesRep: collaborator._id,
    permission: 'VIEW',
  })
  await CompanyCollaborator.create({
    company: otherCompany._id,
    salesRep: collaborator._id,
    permission: 'VIEW',
  })
  await CompanyCollaborator.create({
    company: otherCompany._id,
    salesRep: companyOnly._id,
    permission: 'VIEW',
  })
  await Deal.updateOne({ _id: closedDeal._id }, { $set: { stage: 'WON' } })

  const managerExport = await request(app)
    .get('/api/deals/export.csv')
    .set('Authorization', `Bearer ${bearerToken(manager)}`)
  const collaboratorExport = await request(app)
    .get('/api/deals/export.csv')
    .set('Authorization', `Bearer ${bearerToken(collaborator)}`)
  const companyOnlyExport = await request(app)
    .get('/api/deals/export.csv')
    .set('Authorization', `Bearer ${bearerToken(companyOnly)}`)
  const unrelatedExport = await request(app)
    .get('/api/deals/export.csv')
    .set('Authorization', `Bearer ${bearerToken(outsider)}`)

  assert.equal(managerExport.status, 200)
  assert.match(managerExport.headers['content-type'], /text\/csv/)
  assert.match(managerExport.headers['content-disposition'], /attachment/)
  assert.match(
    managerExport.text,
    /^dealId,title,companyName,ownerSalesRepId,stage,value,stageWeightedValue,expectedCloseDate\r\n/,
  )
  assert.ok(managerExport.text.includes(ownedDeal._id.toString()))
  assert.ok(managerExport.text.includes(collaboratorDeal._id.toString()))
  assert.ok(managerExport.text.includes(hiddenDeal._id.toString()))
  assert.ok(managerExport.text.includes(qualifiedDeal._id.toString()))
  assert.ok(managerExport.text.includes(maximumPrecisionDeal._id.toString()))
  assert.ok(managerExport.text.includes(negotiationDeal._id.toString()))
  assert.ok(managerExport.text.includes(legacyDealId.toString()))
  const expectedWeightedRows = [
    {
      dealId: ownedDeal._id.toString(),
      stage: 'NEW',
      value: '1234.5600',
      weighted: '123.456000',
    },
    {
      dealId: qualifiedDeal._id.toString(),
      stage: 'QUALIFIED',
      value: '1000.00',
      weighted: '250.0000',
    },
    {
      dealId: maximumPrecisionDeal._id.toString(),
      stage: 'QUALIFIED',
      value: maximumPrecisionDeal.value.toString(),
      weighted: '2499999999999999999999999999999999.75',
    },
    {
      dealId: collaboratorDeal._id.toString(),
      stage: 'PROPOSAL',
      value: '10.00',
      weighted: '5.0000',
    },
    {
      dealId: negotiationDeal._id.toString(),
      stage: 'NEGOTIATION',
      value: '1000.00',
      weighted: '750.0000',
    },
  ]
  for (const expected of expectedWeightedRows) {
    const row = managerExport.text
      .split('\r\n')
      .find((csvRow: string) => csvRow.startsWith(`"${expected.dealId}",`))
    assert.ok(row)
    assert.ok(
      row.includes(
        `"${expected.stage}","${expected.value}","${expected.weighted}"`,
      ),
    )
  }
  const legacyRow = managerExport.text
    .split('\r\n')
    .find((row: string) => row.includes(legacyDealId.toString()))
  assert.ok(legacyRow)
  assert.ok(legacyRow.includes('"Legacy open Deal"'))
  assert.ok(legacyRow.includes('"NEW","15.000","1.50000","2030-10-25T00:00:00.000Z"'))
  assert.ok(!managerExport.text.includes(closedDeal._id.toString()))
  assert.ok(!managerExport.text.includes(lostDeal._id.toString()))
  assert.ok(managerExport.text.includes(`"'=1+1,""quoted"""`))
  assert.ok(managerExport.text.includes(`"'=1+2,""Company"""`))
  assert.ok(managerExport.text.includes('"1234.5600"'))

  assert.equal(collaboratorExport.status, 200)
  assert.ok(collaboratorExport.text.includes(collaboratorDeal._id.toString()))
  assert.ok(!collaboratorExport.text.includes(ownedDeal._id.toString()))
  assert.ok(!collaboratorExport.text.includes(hiddenDeal._id.toString()))
  assert.equal(companyOnlyExport.status, 200)
  assert.ok(!companyOnlyExport.text.includes(collaboratorDeal._id.toString()))
  assert.ok(!companyOnlyExport.text.includes(hiddenDeal._id.toString()))
  assert.equal(unrelatedExport.status, 200)
  assert.ok(!unrelatedExport.text.includes(collaboratorDeal._id.toString()))
  assert.ok(!unrelatedExport.text.includes(hiddenDeal._id.toString()))
})
