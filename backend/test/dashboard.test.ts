import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { after, before, beforeEach, test } from 'node:test'
import jwt from 'jsonwebtoken'
import { MongoMemoryReplSet } from 'mongodb-memory-server'
import type { Types } from 'mongoose'
import request from 'supertest'
import type { DealStage } from '../src/types/dealLifecycle.ts'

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
let getDashboard: typeof import('../src/services/dashboardService.ts').getDashboard
let STAGE_PROBABILITIES: typeof import('../src/services/weightedPipeline.ts').STAGE_PROBABILITIES
let calculateWeightedDealValue:
  typeof import('../src/services/weightedPipeline.ts').calculateWeightedDealValue
let ExactWeightedTotal: typeof import('../src/services/weightedPipeline.ts').ExactWeightedTotal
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
    dashboardModule,
    weightedPipelineModule,
  ] = await Promise.all([
    import('../src/app.ts'),
    import('../src/database.ts'),
    import('../src/models/User.ts'),
    import('../src/models/Company.ts'),
    import('../src/models/Deal.ts'),
    import('../src/models/DealActivity.ts'),
    import('../src/models/DealCollaborator.ts'),
    import('../src/models/CompanyCollaborator.ts'),
    import('../src/services/dashboardService.ts'),
    import('../src/services/weightedPipeline.ts'),
  ])
  app = appModule.app
  connectToDatabase = databaseModule.connectToDatabase
  User = userModule.User
  Company = companyModule.Company
  Deal = dealModule.Deal
  DealActivity = dealActivityModule.DealActivity
  DealCollaborator = dealCollaboratorModule.DealCollaborator
  CompanyCollaborator = companyCollaboratorModule.CompanyCollaborator
  getDashboard = dashboardModule.getDashboard
  STAGE_PROBABILITIES = weightedPipelineModule.STAGE_PROBABILITIES
  calculateWeightedDealValue = weightedPipelineModule.calculateWeightedDealValue
  ExactWeightedTotal = weightedPipelineModule.ExactWeightedTotal
  mongoose = await import('mongoose')
  bcrypt = await import('bcryptjs')
  await connectToDatabase()
  await Company.init()
  await Deal.init()
})

beforeEach(async () => {
  await DealActivity.collection.deleteMany({})
  await DealCollaborator.deleteMany({})
  await CompanyCollaborator.deleteMany({})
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

async function createTestUser(
  role: 'MANAGER' | 'SALES_REP',
  email: string,
  name = role === 'MANAGER' ? 'Test Manager' : 'Test Sales Rep',
) {
  return User.create({
    name,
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

async function createCompany(ownerId: string, archivedAt: Date | null = null) {
  return Company.create({
    name: 'Dashboard Company',
    industry: 'Software',
    website: `https://dashboard-${new mongoose.default.Types.ObjectId().toString()}.example`,
    ownerSalesRep: ownerId,
    archivedAt,
  })
}

async function createDeal(ownerId: string, companyId: string, stage: DealStage = 'NEW') {
  return Deal.create({
    title: 'Dashboard Deal',
    value: mongoose.default.Types.Decimal128.fromString('10.00'),
    expectedCloseDate: new Date('2030-10-25T00:00:00.000Z'),
    ownerSalesRep: ownerId,
    company: companyId,
    stage,
  })
}

async function insertLegacyDeal(options: {
  ownerId?: string
  companyId: string
  stage?: DealStage
}) {
  const _id = new mongoose.default.Types.ObjectId()
  await Deal.collection.insertOne({
    _id,
    title: 'Legacy Dashboard Deal',
    value: mongoose.default.Types.Decimal128.fromString('10.00'),
    expectedCloseDate: new Date('2030-10-25T00:00:00.000Z'),
    ...(options.ownerId
      ? { ownerSalesRep: new mongoose.default.Types.ObjectId(options.ownerId) }
      : {}),
    company: new mongoose.default.Types.ObjectId(options.companyId),
    ...(options.stage ? { stage: options.stage } : {}),
    createdAt: new Date('2020-01-01T00:00:00.000Z'),
    updatedAt: new Date('2020-01-01T00:00:00.000Z'),
  })
  return _id
}

async function addActivity(
  dealId: Types.ObjectId,
  actorId: Types.ObjectId,
  type: 'STAGE_CHANGED' | 'STAGE_MOVED_BACK' | 'DEAL_REOPENED' | 'NOTE_ADDED',
  toStage: 'WON' | 'LOST' | 'NEGOTIATION',
  createdAt: Date,
) {
  return DealActivity.collection.insertOne({
    _id: new mongoose.default.Types.ObjectId(),
    deal: dealId,
    actor: actorId,
    type,
    fromStage: type === 'DEAL_REOPENED' ? 'WON' : 'NEGOTIATION',
    toStage,
    reason: null,
    note: null,
    previousOwner: null,
    newOwner: null,
    createdAt,
  })
}

function dashboardFor(user: { _id: { toString(): string }; role: 'MANAGER' | 'SALES_REP' }) {
  return request(app)
    .get('/api/dashboard')
    .set('Authorization', `Bearer ${bearerToken(user)}`)
}

test('dashboard requires authentication', async () => {
  const response = await request(app).get('/api/dashboard')
  assert.equal(response.status, 401)
})

test('stage probabilities and exact weighted calculations cover all stages and precision cases', () => {
  const expectedProbabilities = {
    NEW: '0.10',
    QUALIFIED: '0.25',
    PROPOSAL: '0.50',
    NEGOTIATION: '0.75',
    WON: '1.00',
    LOST: '0.00',
  }
  assert.deepEqual(STAGE_PROBABILITIES, expectedProbabilities)

  const stageCases = [
    { stage: 'NEW' as const, value: '1000.00', weighted: '100.0000' },
    { stage: 'QUALIFIED' as const, value: '1000.00', weighted: '250.0000' },
    { stage: 'PROPOSAL' as const, value: '1000.00', weighted: '500.0000' },
    { stage: 'NEGOTIATION' as const, value: '1000.00', weighted: '750.0000' },
    { stage: 'WON' as const, value: '1000.00', weighted: '1000.0000' },
    { stage: 'LOST' as const, value: '1000.00', weighted: '0.0000' },
  ]
  assert.deepEqual(
    Object.fromEntries(
      stageCases.map(({ stage, value }) => [
        stage,
        calculateWeightedDealValue(value, stage),
      ]),
    ),
    Object.fromEntries(stageCases.map(({ stage, weighted }) => [stage, weighted])),
  )

  assert.equal(calculateWeightedDealValue('0.0001', 'QUALIFIED'), '0.000025')
  assert.equal(
    calculateWeightedDealValue('900719925474099312345.00', 'QUALIFIED'),
    '225179981368524828086.2500',
  )
  assert.equal(
    calculateWeightedDealValue('9999999999999999999999999999999999', 'QUALIFIED'),
    '2499999999999999999999999999999999.75',
  )
  assert.equal(
    calculateWeightedDealValue('1E+30', 'PROPOSAL'),
    '500000000000000000000000000000',
  )
  assert.equal(calculateWeightedDealValue('1E-7', 'QUALIFIED'), '0.000000025')
  assert.equal(calculateWeightedDealValue('0', 'PROPOSAL'), '0.00')
  assert.equal(calculateWeightedDealValue('10.00', undefined), '1.0000')

  const total = new ExactWeightedTotal()
  total.add('9999999999999999999999999999999999', 'QUALIFIED')
  total.add('0.01', 'NEGOTIATION')
  assert.equal(total.toString(), '2499999999999999999999999999999999.7575')
  assert.equal(new ExactWeightedTotal().toString(), '0')
})

test('dashboard visibility includes Managers, owners, and VIEW/EDIT Deal collaborators only', async () => {
  const manager = await createTestUser('MANAGER', 'dashboard-access-manager@example.com')
  const owner = await createTestUser('SALES_REP', 'dashboard-access-owner@example.com')
  const dealOwner = await createTestUser('SALES_REP', 'dashboard-access-deal-owner@example.com')
  const viewer = await createTestUser('SALES_REP', 'dashboard-access-viewer@example.com')
  const editor = await createTestUser('SALES_REP', 'dashboard-access-editor@example.com')
  const companyOnly = await createTestUser('SALES_REP', 'dashboard-access-company-only@example.com')
  const unrelated = await createTestUser('SALES_REP', 'dashboard-access-unrelated@example.com')
  const ownerCompany = await createCompany(owner._id.toString())
  const otherCompany = await createCompany(dealOwner._id.toString())

  const ownedDeal = await createDeal(owner._id.toString(), ownerCompany._id.toString())
  const viewDeal = await createDeal(dealOwner._id.toString(), otherCompany._id.toString())
  const editDeal = await createDeal(dealOwner._id.toString(), otherCompany._id.toString())
  const companyOnlyDeal = await createDeal(dealOwner._id.toString(), otherCompany._id.toString())
  await DealCollaborator.create([
    { deal: viewDeal._id, salesRep: viewer._id, permission: 'VIEW' },
    { deal: editDeal._id, salesRep: editor._id, permission: 'EDIT' },
  ])
  await CompanyCollaborator.create({
    company: otherCompany._id,
    salesRep: companyOnly._id,
    permission: 'VIEW',
  })
  const activityAt = new Date()
  await Promise.all([
    addActivity(ownedDeal._id, manager._id, 'STAGE_CHANGED', 'WON', activityAt),
    addActivity(viewDeal._id, manager._id, 'STAGE_CHANGED', 'WON', activityAt),
    addActivity(editDeal._id, manager._id, 'STAGE_CHANGED', 'WON', activityAt),
    addActivity(companyOnlyDeal._id, manager._id, 'STAGE_CHANGED', 'WON', activityAt),
  ])

  const managerDashboard = await dashboardFor(manager)
  const ownerDashboard = await dashboardFor(owner)
  const viewDashboard = await dashboardFor(viewer)
  const editDashboard = await dashboardFor(editor)
  const companyOnlyDashboard = await dashboardFor(companyOnly)
  const unrelatedDashboard = await dashboardFor(unrelated)

  assert.equal(managerDashboard.status, 200)
  assert.equal(managerDashboard.body.openDeals.count, 4)
  assert.equal(managerDashboard.body.totalPipelineValue.value, '40.0000')
  assert.equal(managerDashboard.body.weightedPipelineValue.value, '4.0000')
  assert.equal(managerDashboard.body.dealsWonThisMonth, 4)
  assert.deepEqual(
    managerDashboard.body.openDeals.byOwner.map(
      (row: { ownerSalesRepId: string }) => row.ownerSalesRepId,
    ).sort(),
    [owner._id.toString(), dealOwner._id.toString()].sort(),
  )
  assert.equal(ownerDashboard.body.openDeals.count, 1)
  assert.equal(ownerDashboard.body.totalPipelineValue.value, '10.0000')
  assert.equal(ownerDashboard.body.weightedPipelineValue.value, '1.0000')
  assert.equal(ownerDashboard.body.dealsWonThisMonth, 1)
  assert.deepEqual(ownerDashboard.body.openDeals.byOwner.map((row: { ownerSalesRepId: string }) => row.ownerSalesRepId), [
    owner._id.toString(),
  ])
  assert.equal(viewDashboard.body.openDeals.count, 1)
  assert.equal(viewDashboard.body.weightedPipelineValue.value, '1.0000')
  assert.equal(viewDashboard.body.dealsWonThisMonth, 1)
  assert.equal(editDashboard.body.openDeals.count, 1)
  assert.equal(editDashboard.body.weightedPipelineValue.value, '1.0000')
  assert.equal(editDashboard.body.dealsWonThisMonth, 1)
  assert.equal(companyOnlyDashboard.body.openDeals.count, 0)
  assert.equal(companyOnlyDashboard.body.totalPipelineValue.value, '0')
  assert.equal(companyOnlyDashboard.body.weightedPipelineValue.value, '0')
  assert.equal(companyOnlyDashboard.body.dealsWonThisMonth, 0)
  assert.equal(unrelatedDashboard.body.openDeals.count, 0)
  assert.equal(unrelatedDashboard.body.weightedPipelineValue.value, '0')
  assert.equal(unrelatedDashboard.body.dealsWonThisMonth, 0)
  assert.deepEqual(unrelatedDashboard.body.openDeals.byStage, [
    { stage: 'NEW', count: 0 },
    { stage: 'QUALIFIED', count: 0 },
    { stage: 'PROPOSAL', count: 0 },
    { stage: 'NEGOTIATION', count: 0 },
  ])
  assert.ok(
    !JSON.stringify(viewDashboard.body).includes(companyOnlyDeal._id.toString()),
  )
  assert.ok(!JSON.stringify(unrelatedDashboard.body).includes(ownedDeal._id.toString()))
})

test('dashboard weighted pipeline is zero when there are no open Deals', async () => {
  const manager = await createTestUser('MANAGER', 'dashboard-weight-empty-manager@example.com')
  const owner = await createTestUser('SALES_REP', 'dashboard-weight-empty-owner@example.com')
  const company = await createCompany(owner._id.toString())
  await createDeal(owner._id.toString(), company._id.toString(), 'WON')
  await createDeal(owner._id.toString(), company._id.toString(), 'LOST')

  const response = await dashboardFor(manager)

  assert.equal(response.status, 200)
  assert.equal(response.body.openDeals.count, 0)
  assert.deepEqual(response.body.weightedPipelineValue, { value: '0' })
})

test('dashboard sums full-precision weighted values without Decimal128 rounding', async () => {
  const manager = await createTestUser('MANAGER', 'dashboard-weight-precision-manager@example.com')
  const owner = await createTestUser('SALES_REP', 'dashboard-weight-precision-owner@example.com')
  const company = await createCompany(owner._id.toString())
  const maximumDecimal = '9999999999999999999999999999999999'

  await Deal.create([
    {
      title: 'Full precision qualified Deal',
      value: mongoose.default.Types.Decimal128.fromString(maximumDecimal),
      expectedCloseDate: new Date('2030-10-25T00:00:00.000Z'),
      ownerSalesRep: owner._id,
      company: company._id,
      stage: 'QUALIFIED',
    },
    {
      title: 'Fractional negotiation Deal',
      value: mongoose.default.Types.Decimal128.fromString('0.01'),
      expectedCloseDate: new Date('2030-10-25T00:00:00.000Z'),
      ownerSalesRep: owner._id,
      company: company._id,
      stage: 'NEGOTIATION',
    },
    {
      title: 'Exponent-form Decimal128 Deal',
      value: mongoose.default.Types.Decimal128.fromString('1E-7'),
      expectedCloseDate: new Date('2030-10-25T00:00:00.000Z'),
      ownerSalesRep: owner._id,
      company: company._id,
      stage: 'QUALIFIED',
    },
    {
      title: 'Closed Deal does not contribute',
      value: mongoose.default.Types.Decimal128.fromString(maximumDecimal),
      expectedCloseDate: new Date('2030-10-25T00:00:00.000Z'),
      ownerSalesRep: owner._id,
      company: company._id,
      stage: 'WON',
    },
  ])

  const response = await dashboardFor(manager)

  assert.equal(response.status, 200)
  assert.equal(response.body.openDeals.count, 3)
  assert.equal(
    response.body.weightedPipelineValue.value,
    '2499999999999999999999999999999999.757500025',
  )
})

test('archived Company Deals remain visible and deleted Deals contribute no metrics', async () => {
  const manager = await createTestUser('MANAGER', 'dashboard-deleted-manager@example.com')
  const owner = await createTestUser('SALES_REP', 'dashboard-deleted-owner@example.com')
  const actor = manager
  const archivedCompany = await createCompany(owner._id.toString(), new Date())
  const activeCompany = await createCompany(owner._id.toString())
  const archivedDeal = await createDeal(owner._id.toString(), archivedCompany._id.toString())
  const deletedOpenDeal = await createDeal(owner._id.toString(), activeCompany._id.toString())
  const deletedClosedDeal = await createDeal(
    owner._id.toString(),
    activeCompany._id.toString(),
    'WON',
  )
  const now = new Date('2025-06-15T12:00:00.000Z')
  await addActivity(
    deletedClosedDeal._id,
    actor._id,
    'STAGE_CHANGED',
    'WON',
    new Date('2025-06-10T12:00:00.000Z'),
  )
  await Deal.deleteOne({ _id: deletedOpenDeal._id })
  await Deal.deleteOne({ _id: deletedClosedDeal._id })

  const dashboard = await getDashboard(
    { userId: manager._id.toString(), role: 'MANAGER' },
    now,
  )

  assert.equal(dashboard.openDeals.count, 1)
  assert.equal(dashboard.openDeals.byStage.find((row) => row.stage === 'NEW')?.count, 1)
  assert.equal(dashboard.dealsWonThisMonth, 0)
  assert.equal(dashboard.dealsWonPerWeek.reduce((sum, row) => sum + row.count, 0), 0)
  assert.equal(archivedDeal.stage, 'NEW')
})

test('open metrics include all stages, legacy NEW defaults, and safe owner summaries', async () => {
  const manager = await createTestUser('MANAGER', 'dashboard-owner-manager@example.com')
  const owner = await createTestUser('SALES_REP', 'dashboard-owner-existing@example.com', 'A Owner')
  const deletedOwner = await createTestUser(
    'SALES_REP',
    'dashboard-owner-deleted@example.com',
    'Deleted Owner',
  )
  const company = await createCompany(owner._id.toString())

  await createDeal(owner._id.toString(), company._id.toString(), 'NEW')
  await createDeal(owner._id.toString(), company._id.toString(), 'QUALIFIED')
  await createDeal(owner._id.toString(), company._id.toString(), 'PROPOSAL')
  await createDeal(owner._id.toString(), company._id.toString(), 'NEGOTIATION')
  await createDeal(owner._id.toString(), company._id.toString(), 'WON')
  await createDeal(owner._id.toString(), company._id.toString(), 'LOST')
  await insertLegacyDeal({ ownerId: owner._id.toString(), companyId: company._id.toString() })
  await createDeal(deletedOwner._id.toString(), company._id.toString(), 'PROPOSAL')
  await insertLegacyDeal({ companyId: company._id.toString() })
  await User.deleteOne({ _id: deletedOwner._id })

  const dashboard = await dashboardFor(manager)
  assert.equal(dashboard.status, 200)
  assert.equal(dashboard.body.openDeals.count, 7)
  assert.equal(dashboard.body.weightedPipelineValue.value, '23.0000')
  assert.deepEqual(dashboard.body.openDeals.byStage, [
    { stage: 'NEW', count: 3 },
    { stage: 'QUALIFIED', count: 1 },
    { stage: 'PROPOSAL', count: 2 },
    { stage: 'NEGOTIATION', count: 1 },
  ])
  assert.deepEqual(
    dashboard.body.openDeals.byOwner.map(
      (row: { ownerSalesRepId: string | null; ownerName: string | null; count: number }) => ({
        ownerSalesRepId: row.ownerSalesRepId,
        ownerName: row.ownerName,
        count: row.count,
      }),
    ),
    [
      { ownerSalesRepId: null, ownerName: null, count: 1 },
      { ownerSalesRepId: deletedOwner._id.toString(), ownerName: null, count: 1 },
      { ownerSalesRepId: owner._id.toString(), ownerName: owner.name, count: 5 },
    ],
  )
  for (const ownerRow of dashboard.body.openDeals.byOwner) {
    assert.deepEqual(
      Object.keys(ownerRow).sort(),
      ['count', 'ownerName', 'ownerSalesRepId'].sort(),
    )
  }
  assert.ok(!JSON.stringify(dashboard.body).includes('passwordHash'))
  assert.ok(!JSON.stringify(dashboard.body).includes('email'))
  assert.ok(!JSON.stringify(dashboard.body).includes('"role"'))
})

test('monthly closures use UTC half-open month boundaries and distinct Deals per outcome', async () => {
  const manager = await createTestUser('MANAGER', 'dashboard-month-manager@example.com')
  const owner = await createTestUser('SALES_REP', 'dashboard-month-owner@example.com')
  const company = await createCompany(owner._id.toString())
  const beforeMonth = await createDeal(owner._id.toString(), company._id.toString(), 'WON')
  const atMonthStart = await createDeal(owner._id.toString(), company._id.toString(), 'WON')
  const atRequestTime = await createDeal(owner._id.toString(), company._id.toString(), 'LOST')
  const atNextMonth = await createDeal(owner._id.toString(), company._id.toString(), 'WON')
  const now = new Date('2025-06-15T12:00:00.000Z')

  await addActivity(
    beforeMonth._id,
    manager._id,
    'STAGE_CHANGED',
    'WON',
    new Date('2025-05-31T23:59:59.999Z'),
  )
  await addActivity(
    atMonthStart._id,
    manager._id,
    'STAGE_CHANGED',
    'WON',
    new Date('2025-06-01T00:00:00.000Z'),
  )
  await addActivity(atRequestTime._id, manager._id, 'STAGE_CHANGED', 'LOST', now)
  await addActivity(
    atNextMonth._id,
    manager._id,
    'STAGE_CHANGED',
    'WON',
    new Date('2025-07-01T00:00:00.000Z'),
  )

  const dashboard = await getDashboard(
    { userId: manager._id.toString(), role: 'MANAGER' },
    now,
  )
  assert.equal(dashboard.dealsWonThisMonth, 1)
  assert.equal(dashboard.dealsLostThisMonth, 1)
})

test('weekly chart uses Monday UTC boundaries, eight buckets, and zero-fills', async () => {
  const manager = await createTestUser('MANAGER', 'dashboard-week-manager@example.com')
  const owner = await createTestUser('SALES_REP', 'dashboard-week-owner@example.com')
  const company = await createCompany(owner._id.toString())
  const firstWeekDeal = await createDeal(owner._id.toString(), company._id.toString(), 'WON')
  const secondWeekDeal = await createDeal(owner._id.toString(), company._id.toString(), 'WON')
  const currentWeekDeal = await createDeal(owner._id.toString(), company._id.toString(), 'WON')
  const beforeWindowDeal = await createDeal(owner._id.toString(), company._id.toString(), 'WON')
  const futureDeal = await createDeal(owner._id.toString(), company._id.toString(), 'WON')
  const now = new Date('2025-06-18T12:00:00.000Z')

  await addActivity(firstWeekDeal._id, manager._id, 'STAGE_CHANGED', 'WON', new Date('2025-04-28T00:00:00.000Z'))
  await addActivity(secondWeekDeal._id, manager._id, 'STAGE_CHANGED', 'WON', new Date('2025-05-05T00:00:00.000Z'))
  await addActivity(secondWeekDeal._id, manager._id, 'STAGE_CHANGED', 'WON', new Date('2025-05-10T12:00:00.000Z'))
  await addActivity(currentWeekDeal._id, manager._id, 'STAGE_CHANGED', 'WON', new Date('2025-06-16T00:00:00.000Z'))
  await addActivity(beforeWindowDeal._id, manager._id, 'STAGE_CHANGED', 'WON', new Date('2025-04-27T23:59:59.999Z'))
  await addActivity(futureDeal._id, manager._id, 'STAGE_CHANGED', 'WON', new Date('2025-06-18T12:00:00.001Z'))

  const dashboard = await getDashboard(
    { userId: manager._id.toString(), role: 'MANAGER' },
    now,
  )
  assert.deepEqual(
    dashboard.dealsWonPerWeek,
    [
      { weekStart: '2025-04-28', count: 1 },
      { weekStart: '2025-05-05', count: 1 },
      { weekStart: '2025-05-12', count: 0 },
      { weekStart: '2025-05-19', count: 0 },
      { weekStart: '2025-05-26', count: 0 },
      { weekStart: '2025-06-02', count: 0 },
      { weekStart: '2025-06-09', count: 0 },
      { weekStart: '2025-06-16', count: 1 },
    ],
  )
})

test('reopen events do not count and later closures count once in each reporting period', async () => {
  const manager = await createTestUser('MANAGER', 'dashboard-reopen-manager@example.com')
  const owner = await createTestUser('SALES_REP', 'dashboard-reopen-owner@example.com')
  const company = await createCompany(owner._id.toString())
  const deal = await createDeal(owner._id.toString(), company._id.toString(), 'WON')
  const reopenedOnlyDeal = await createDeal(owner._id.toString(), company._id.toString(), 'WON')
  const updatedOnlyDeal = await createDeal(owner._id.toString(), company._id.toString(), 'NEW')
  const now = new Date('2025-04-10T12:00:00.000Z')

  await addActivity(deal._id, manager._id, 'STAGE_CHANGED', 'WON', new Date('2025-03-31T23:00:00.000Z'))
  await addActivity(
    reopenedOnlyDeal._id,
    manager._id,
    'STAGE_CHANGED',
    'WON',
    new Date('2025-01-30T09:00:00.000Z'),
  )
  await addActivity(
    reopenedOnlyDeal._id,
    manager._id,
    'DEAL_REOPENED',
    'NEGOTIATION',
    new Date('2025-04-02T09:00:00.000Z'),
  )
  await Deal.updateOne({ _id: reopenedOnlyDeal._id }, { $set: { stage: 'NEGOTIATION' } })
  await addActivity(
    deal._id,
    manager._id,
    'DEAL_REOPENED',
    'NEGOTIATION',
    new Date('2025-04-01T09:00:00.000Z'),
  )
  await addActivity(deal._id, manager._id, 'STAGE_CHANGED', 'WON', new Date('2025-04-07T10:00:00.000Z'))
  await addActivity(deal._id, manager._id, 'STAGE_CHANGED', 'WON', new Date('2025-04-08T10:00:00.000Z'))
  await addActivity(deal._id, manager._id, 'STAGE_CHANGED', 'LOST', new Date('2025-04-09T10:00:00.000Z'))
  await addActivity(
    deal._id,
    manager._id,
    'STAGE_MOVED_BACK',
    'WON',
    new Date('2025-04-09T11:00:00.000Z'),
  )
  await addActivity(
    deal._id,
    manager._id,
    'NOTE_ADDED',
    'WON',
    new Date('2025-04-09T12:00:00.000Z'),
  )
  await Deal.updateOne({ _id: updatedOnlyDeal._id }, { $set: { updatedAt: now } })

  const dashboard = await getDashboard(
    { userId: manager._id.toString(), role: 'MANAGER' },
    now,
  )
  assert.equal(dashboard.dealsWonThisMonth, 1)
  assert.equal(dashboard.dealsLostThisMonth, 1)
  assert.deepEqual(dashboard.dealsWonPerWeek.slice(-2), [
    { weekStart: '2025-03-31', count: 1 },
    { weekStart: '2025-04-07', count: 1 },
  ])
})

test('weighted pipeline is a decimal string and owner response fields are allowlisted', async () => {
  const manager = await createTestUser('MANAGER', 'dashboard-contract-manager@example.com')
  const owner = await createTestUser('SALES_REP', 'dashboard-contract-owner@example.com')
  const company = await createCompany(owner._id.toString())
  await createDeal(owner._id.toString(), company._id.toString())

  const response = await dashboardFor(manager)
  assert.equal(response.status, 200)
  assert.equal(response.body.timezone, 'UTC')
  assert.equal(typeof response.body.generatedAt, 'string')
  assert.deepEqual(response.body.totalPipelineValue, { value: '10.0000' })
  assert.deepEqual(response.body.weightedPipelineValue, { value: '1.0000' })
  assert.ok(!JSON.stringify(response.body).includes('passwordHash'))
  assert.ok(!JSON.stringify(response.body).includes('email'))
  assert.ok(!JSON.stringify(response.body).includes('"role"'))
  assert.deepEqual(
    Object.keys(response.body.openDeals.byOwner[0]).sort(),
    ['count', 'ownerName', 'ownerSalesRepId'].sort(),
  )
})
