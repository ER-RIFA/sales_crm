import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { after, before, beforeEach, test } from 'node:test'
import jwt from 'jsonwebtoken'
import { MongoMemoryReplSet } from 'mongodb-memory-server'
import request from 'supertest'
import type { DealStage } from '../src/types/dealLifecycle.ts'

const testJwtSecret = randomBytes(32).toString('hex')
const testPassword = randomBytes(32).toString('base64url')
const dayMilliseconds = 24 * 60 * 60 * 1000

let mongoServer: MongoMemoryReplSet
let app: typeof import('../src/app.ts').app
let User: typeof import('../src/models/User.ts').User
let Company: typeof import('../src/models/Company.ts').Company
let Deal: typeof import('../src/models/Deal.ts').Deal
let DealCollaborator: typeof import('../src/models/DealCollaborator.ts').DealCollaborator
let CompanyCollaborator: typeof import('../src/models/CompanyCollaborator.ts').CompanyCollaborator
let connectToDatabase: typeof import('../src/database.ts').connectToDatabase
let listPastDueAlerts: typeof import('../src/services/pastDueAlertService.ts').listPastDueAlerts
let compareAndSetPastDueDismissal: typeof import('../src/services/pastDueAlertService.ts').compareAndSetPastDueDismissal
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
    dealCollaboratorModule,
    companyCollaboratorModule,
    alertServiceModule,
  ] = await Promise.all([
    import('../src/app.ts'),
    import('../src/database.ts'),
    import('../src/models/User.ts'),
    import('../src/models/Company.ts'),
    import('../src/models/Deal.ts'),
    import('../src/models/DealCollaborator.ts'),
    import('../src/models/CompanyCollaborator.ts'),
    import('../src/services/pastDueAlertService.ts'),
  ])
  app = appModule.app
  connectToDatabase = databaseModule.connectToDatabase
  User = userModule.User
  Company = companyModule.Company
  Deal = dealModule.Deal
  DealCollaborator = dealCollaboratorModule.DealCollaborator
  CompanyCollaborator = companyCollaboratorModule.CompanyCollaborator
  listPastDueAlerts = alertServiceModule.listPastDueAlerts
  compareAndSetPastDueDismissal = alertServiceModule.compareAndSetPastDueDismissal
  mongoose = await import('mongoose')
  bcrypt = await import('bcryptjs')
  await connectToDatabase()
  await Company.init()
  await Deal.init()
  await DealCollaborator.init()
  await CompanyCollaborator.init()
})

beforeEach(async () => {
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

async function createUser(role: 'MANAGER' | 'SALES_REP', email: string) {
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

function utcDayStart(reference: Date = new Date()): Date {
  return new Date(
    Date.UTC(reference.getUTCFullYear(), reference.getUTCMonth(), reference.getUTCDate()),
  )
}

function dateAtUtcDayOffset(offset: number, reference: Date = new Date()): Date {
  return new Date(utcDayStart(reference).getTime() + offset * dayMilliseconds + 12 * 60 * 60 * 1000)
}

async function createCompany(ownerId: string, archivedAt: Date | null = null) {
  return Company.create({
    name: 'Alerts Company',
    industry: 'Software',
    website: `https://alerts-${new mongoose.default.Types.ObjectId().toString()}.example`,
    ownerSalesRep: ownerId,
    archivedAt,
  })
}

async function createDeal(
  ownerId: string,
  companyId: string,
  options: { expectedCloseDate?: Date; stage?: DealStage; title?: string } = {},
) {
  return Deal.create({
    title: options.title ?? 'Past-due Deal',
    value: mongoose.default.Types.Decimal128.fromString('10.00'),
    expectedCloseDate: options.expectedCloseDate ?? dateAtUtcDayOffset(-1),
    ownerSalesRep: ownerId,
    company: companyId,
    stage: options.stage ?? 'NEW',
  })
}

async function insertLegacyDeal(ownerId: string, companyId: string, expectedCloseDate: Date) {
  const _id = new mongoose.default.Types.ObjectId()
  await mongoose.default.connection.collection('deals').insertOne({
    _id,
    title: 'Legacy Past-due Deal',
    value: mongoose.default.Types.Decimal128.fromString('10.00'),
    expectedCloseDate,
    ownerSalesRep: new mongoose.default.Types.ObjectId(ownerId),
    company: new mongoose.default.Types.ObjectId(companyId),
    createdAt: new Date('2020-01-01T00:00:00.000Z'),
    updatedAt: new Date('2020-01-01T00:00:00.000Z'),
  })
  return _id
}

function alertsFor(user: { _id: { toString(): string }; role: 'MANAGER' | 'SALES_REP' }) {
  return request(app)
    .get('/api/alerts/past-due')
    .set('Authorization', `Bearer ${bearerToken(user)}`)
}

function dismissFor(
  user: { _id: { toString(): string }; role: 'MANAGER' | 'SALES_REP' },
  dealId: string,
) {
  return request(app)
    .post(`/api/alerts/past-due/${dealId}/dismiss`)
    .set('Authorization', `Bearer ${bearerToken(user)}`)
}

test('past-due alert endpoints require authentication and validate Deal IDs', async () => {
  const listResponse = await request(app).get('/api/alerts/past-due')
  const dismissalResponse = await request(app)
    .post('/api/alerts/past-due/not-an-id/dismiss')

  assert.equal(listResponse.status, 401)
  assert.equal(dismissalResponse.status, 401)

  const owner = await createUser('SALES_REP', 'alerts-validation-owner@example.com')
  const invalidIdResponse = await dismissFor(owner, 'not-an-id')
  assert.equal(invalidIdResponse.status, 400)

  const company = await createCompany(owner._id.toString())
  const createWithInternalField = await request(app)
    .post('/api/deals')
    .set('Authorization', `Bearer ${bearerToken(owner)}`)
    .send({
      title: 'Client dismissal field',
      value: '10.00',
      expectedCloseDate: dateAtUtcDayOffset(1).toISOString(),
      companyId: company._id.toString(),
      pastDueDismissedBy: owner._id.toString(),
    })
  assert.equal(createWithInternalField.status, 400)
  const createWithVersionField = await request(app)
    .post('/api/deals')
    .set('Authorization', `Bearer ${bearerToken(owner)}`)
    .send({
      title: 'Client context version',
      value: '10.00',
      expectedCloseDate: dateAtUtcDayOffset(1).toISOString(),
      companyId: company._id.toString(),
      pastDueContextVersion: 999,
    })
  assert.equal(createWithVersionField.status, 400)

  const deal = await createDeal(owner._id.toString(), company._id.toString())
  const updateWithInternalField = await request(app)
    .patch(`/api/deals/${deal._id}`)
    .set('Authorization', `Bearer ${bearerToken(owner)}`)
    .send({ pastDueDismissedBy: owner._id.toString() })
  assert.equal(updateWithInternalField.status, 400)
  const updateWithVersionField = await request(app)
    .patch(`/api/deals/${deal._id}`)
    .set('Authorization', `Bearer ${bearerToken(owner)}`)
    .send({ pastDueContextVersion: 999 })
  assert.equal(updateWithVersionField.status, 400)
})

test('Managers, owners, and VIEW/EDIT Deal collaborators see alerts but Company-only collaborators do not', async () => {
  const manager = await createUser('MANAGER', 'alerts-visibility-manager@example.com')
  const companyOwner = await createUser('SALES_REP', 'alerts-visibility-company-owner@example.com')
  const dealOwner = await createUser('SALES_REP', 'alerts-visibility-deal-owner@example.com')
  const viewer = await createUser('SALES_REP', 'alerts-visibility-viewer@example.com')
  const editor = await createUser('SALES_REP', 'alerts-visibility-editor@example.com')
  const companyOnly = await createUser('SALES_REP', 'alerts-visibility-company-only@example.com')
  const unrelated = await createUser('SALES_REP', 'alerts-visibility-unrelated@example.com')
  const company = await createCompany(companyOwner._id.toString())
  const owned = await createDeal(companyOwner._id.toString(), company._id.toString())
  const viewDeal = await createDeal(dealOwner._id.toString(), company._id.toString())
  const editDeal = await createDeal(dealOwner._id.toString(), company._id.toString())
  const companyOnlyDeal = await createDeal(dealOwner._id.toString(), company._id.toString())

  await DealCollaborator.create([
    { deal: viewDeal._id, salesRep: viewer._id, permission: 'VIEW' },
    { deal: editDeal._id, salesRep: editor._id, permission: 'EDIT' },
  ])
  await CompanyCollaborator.create({
    company: company._id,
    salesRep: companyOnly._id,
    permission: 'VIEW',
  })

  const [managerAlerts, ownerAlerts, viewerAlerts, editorAlerts, companyOnlyAlerts, unrelatedAlerts] =
    await Promise.all([
      alertsFor(manager),
      alertsFor(companyOwner),
      alertsFor(viewer),
      alertsFor(editor),
      alertsFor(companyOnly),
      alertsFor(unrelated),
    ])

  assert.equal(managerAlerts.status, 200)
  assert.equal(managerAlerts.body.count, 4)
  assert.equal(managerAlerts.body.alerts.length, managerAlerts.body.count)
  assert.equal(ownerAlerts.body.count, 1)
  assert.deepEqual(ownerAlerts.body.alerts.map((alert: { dealId: string }) => alert.dealId), [
    owned._id.toString(),
  ])
  assert.deepEqual(viewerAlerts.body.alerts.map((alert: { dealId: string }) => alert.dealId), [
    viewDeal._id.toString(),
  ])
  assert.deepEqual(editorAlerts.body.alerts.map((alert: { dealId: string }) => alert.dealId), [
    editDeal._id.toString(),
  ])
  assert.equal(companyOnlyAlerts.body.count, 0)
  assert.equal(unrelatedAlerts.body.count, 0)
  assert.ok(
    !JSON.stringify(companyOnlyAlerts.body).includes(companyOnlyDeal._id.toString()),
  )
})

test('UTC calendar boundary excludes today and future dates but includes yesterday', async () => {
  const manager = await createUser('MANAGER', 'alerts-date-boundary-manager@example.com')
  const owner = await createUser('SALES_REP', 'alerts-date-boundary-owner@example.com')
  const company = await createCompany(owner._id.toString())
  const now = new Date('2026-06-15T12:00:00.000Z')
  const yesterday = await createDeal(owner._id.toString(), company._id.toString(), {
    expectedCloseDate: new Date('2026-06-14T23:59:59.999Z'),
  })
  await createDeal(owner._id.toString(), company._id.toString(), {
    expectedCloseDate: new Date('2026-06-15T00:00:00.000Z'),
  })
  await createDeal(owner._id.toString(), company._id.toString(), {
    expectedCloseDate: new Date('2026-06-16T00:00:00.000Z'),
  })

  const response = await listPastDueAlerts(
    { userId: manager._id.toString(), role: 'MANAGER' },
    now,
  )

  assert.equal(response.count, 1)
  assert.deepEqual(response.alerts.map((alert) => alert.dealId), [yesterday._id.toString()])
  assert.equal(response.generatedAt, now.toISOString())
})

test('an offset-form due date becomes overdue at exactly the next UTC midnight', async () => {
  const owner = await createUser('SALES_REP', 'alerts-exact-boundary-owner@example.com')
  const company = await createCompany(owner._id.toString())
  const deal = await createDeal(owner._id.toString(), company._id.toString(), {
    expectedCloseDate: new Date('2026-06-15T00:00:00.000Z'),
  })

  const updateResponse = await request(app)
    .patch(`/api/deals/${deal._id}`)
    .set('Authorization', `Bearer ${bearerToken(owner)}`)
    .send({ expectedCloseDate: '2026-06-15T19:00:00-04:00' })
  assert.equal(updateResponse.status, 200)

  const storedDeal = await Deal.findById(deal._id)
  assert.ok(storedDeal)
  assert.equal(storedDeal.expectedCloseDate.toISOString(), '2026-06-15T23:00:00.000Z')

  const dueDayStart = await listPastDueAlerts(
    { userId: owner._id.toString(), role: 'SALES_REP' },
    new Date('2026-06-15T00:00:00.000Z'),
  )
  const nextUtcMidnight = await listPastDueAlerts(
    { userId: owner._id.toString(), role: 'SALES_REP' },
    new Date('2026-06-16T00:00:00.000Z'),
  )

  assert.equal(dueDayStart.count, 0)
  assert.equal(nextUtcMidnight.count, 1)
  assert.equal(nextUtcMidnight.alerts[0].dealId, deal._id.toString())
})

test('closed Deals are excluded and a legacy Deal without a stage is treated as NEW', async () => {
  const manager = await createUser('MANAGER', 'alerts-stage-manager@example.com')
  const owner = await createUser('SALES_REP', 'alerts-stage-owner@example.com')
  const company = await createCompany(owner._id.toString())
  const legacyCloseDate = dateAtUtcDayOffset(-1)
  const legacyId = await insertLegacyDeal(
    owner._id.toString(),
    company._id.toString(),
    legacyCloseDate,
  )
  await createDeal(owner._id.toString(), company._id.toString(), { stage: 'WON' })
  await createDeal(owner._id.toString(), company._id.toString(), { stage: 'LOST' })

  const response = await alertsFor(manager)

  assert.equal(response.body.count, 1)
  assert.deepEqual(response.body.alerts[0], {
    dealId: legacyId.toString(),
    title: 'Legacy Past-due Deal',
    expectedCloseDate: legacyCloseDate.toISOString(),
    stage: 'NEW',
    ownerSalesRepId: owner._id.toString(),
  })

  assert.equal((await dismissFor(owner, legacyId.toString())).status, 204)
  const dismissedLegacyDeal = await mongoose.default.connection
    .collection('deals')
    .findOne({ _id: legacyId })
  assert.equal(dismissedLegacyDeal?.pastDueContextVersion, 0)
})

test('archived Company Deals remain eligible and deleted Deals disappear', async () => {
  const manager = await createUser('MANAGER', 'alerts-archive-manager@example.com')
  const owner = await createUser('SALES_REP', 'alerts-archive-owner@example.com')
  const archivedCompany = await createCompany(owner._id.toString(), new Date())
  const archivedDeal = await createDeal(owner._id.toString(), archivedCompany._id.toString())
  const deletedDeal = await createDeal(owner._id.toString(), archivedCompany._id.toString())
  await Deal.deleteOne({ _id: deletedDeal._id })

  const response = await alertsFor(manager)

  assert.equal(response.body.count, 1)
  assert.equal(response.body.alerts[0].dealId, archivedDeal._id.toString())
})

test('only the current Deal owner can dismiss an alert; repeated dismissal is idempotent', async () => {
  const manager = await createUser('MANAGER', 'alerts-dismiss-manager@example.com')
  const owner = await createUser('SALES_REP', 'alerts-dismiss-owner@example.com')
  const viewer = await createUser('SALES_REP', 'alerts-dismiss-viewer@example.com')
  const unrelated = await createUser('SALES_REP', 'alerts-dismiss-unrelated@example.com')
  const company = await createCompany(owner._id.toString())
  const deal = await createDeal(owner._id.toString(), company._id.toString())
  await DealCollaborator.create({
    deal: deal._id,
    salesRep: viewer._id,
    permission: 'VIEW',
  })
  const originalUpdatedAt = deal.updatedAt

  assert.equal((await dismissFor(manager, deal._id.toString())).status, 403)
  assert.equal((await dismissFor(viewer, deal._id.toString())).status, 403)
  assert.equal((await dismissFor(unrelated, deal._id.toString())).status, 404)
  assert.equal((await dismissFor(owner, deal._id.toString())).status, 204)
  assert.equal((await dismissFor(owner, deal._id.toString())).status, 204)

  const storedDeal = await Deal.findById(deal._id)
  assert.ok(storedDeal)
  assert.equal(storedDeal.updatedAt.getTime(), originalUpdatedAt.getTime())
  assert.equal(storedDeal.pastDueContextVersion, 0)
  assert.equal(storedDeal.pastDueDismissedBy?.toString(), owner._id.toString())
  assert.equal(
    storedDeal.pastDueDismissedForExpectedCloseDate?.getTime(),
    deal.expectedCloseDate.getTime(),
  )
  const ordinaryDealResponse = await request(app)
    .get(`/api/deals/${deal._id}`)
    .set('Authorization', `Bearer ${bearerToken(owner)}`)
  assert.equal(ordinaryDealResponse.status, 200)
  const ordinaryDealJson = JSON.stringify(ordinaryDealResponse.body)
  assert.ok(!ordinaryDealJson.includes('pastDueDismissed'))
  assert.ok(!ordinaryDealJson.includes('pastDueContextVersion'))
  assert.equal((await alertsFor(owner)).body.count, 0)
})

test('dismissal is rejected when a Deal is closed or not overdue', async () => {
  const owner = await createUser('SALES_REP', 'alerts-ineligible-owner@example.com')
  const company = await createCompany(owner._id.toString())
  const todayDeal = await createDeal(owner._id.toString(), company._id.toString(), {
    expectedCloseDate: new Date(`${utcDayStart().toISOString().slice(0, 10)}T00:00:00.000Z`),
  })
  const closedDeal = await createDeal(owner._id.toString(), company._id.toString(), {
    stage: 'WON',
  })

  assert.equal((await dismissFor(owner, todayDeal._id.toString())).status, 409)
  assert.equal((await dismissFor(owner, closedDeal._id.toString())).status, 409)
})

test('changing the expected close date resets dismissal; updating it to the same value does not', async () => {
  const manager = await createUser('MANAGER', 'alerts-date-reset-manager@example.com')
  const owner = await createUser('SALES_REP', 'alerts-date-reset-owner@example.com')
  const company = await createCompany(owner._id.toString())
  const deal = await createDeal(owner._id.toString(), company._id.toString())
  assert.equal(deal.pastDueContextVersion, 0)
  const authorization = `Bearer ${bearerToken(manager)}`

  assert.equal((await dismissFor(owner, deal._id.toString())).status, 204)
  const unchangedDateResponse = await request(app)
    .patch(`/api/deals/${deal._id}/`)
    .set('Authorization', authorization)
    .send({ expectedCloseDate: deal.expectedCloseDate.toISOString() })
  assert.equal(unchangedDateResponse.status, 200)
  const unchangedDateDeal = await Deal.findById(deal._id)
  assert.ok(unchangedDateDeal)
  assert.equal(unchangedDateDeal.pastDueDismissedBy?.toString(), owner._id.toString())
  assert.equal(unchangedDateDeal.pastDueContextVersion, 0)
  assert.equal(
    unchangedDateDeal.pastDueDismissedForExpectedCloseDate?.getTime(),
    deal.expectedCloseDate.getTime(),
  )
  assert.equal((await alertsFor(owner)).body.count, 0)

  const futureDate = dateAtUtcDayOffset(1)
  const changedDateResponse = await request(app)
    .patch(`/api/deals/${deal._id}/`)
    .set('Authorization', authorization)
    .send({ expectedCloseDate: futureDate.toISOString() })
  assert.equal(changedDateResponse.status, 200)
  const changedDateDeal = await Deal.findById(deal._id)
  assert.ok(changedDateDeal)
  assert.equal(changedDateDeal.pastDueDismissedBy, null)
  assert.equal(changedDateDeal.pastDueDismissedForExpectedCloseDate, null)
  assert.equal(changedDateDeal.pastDueContextVersion, 1)

  const futureAlerts = await listPastDueAlerts(
    { userId: owner._id.toString(), role: 'SALES_REP' },
    new Date(),
  )
  const overdueAfterNewDate = await listPastDueAlerts(
    { userId: owner._id.toString(), role: 'SALES_REP' },
    new Date(utcDayStart().getTime() + 3 * dayMilliseconds),
  )
  assert.equal(futureAlerts.count, 0)
  assert.equal(overdueAfterNewDate.count, 1)
})

test('a stale dismissal snapshot fails after the close date changes away and back', async () => {
  const owner = await createUser('SALES_REP', 'alerts-stale-version-owner@example.com')
  const company = await createCompany(owner._id.toString())
  const deal = await createDeal(owner._id.toString(), company._id.toString())
  const originalContext = {
    dealId: deal._id,
    ownerSalesRep: deal.ownerSalesRep,
    expectedCloseDate: deal.expectedCloseDate,
    contextVersion: deal.pastDueContextVersion,
  }
  const authorization = `Bearer ${bearerToken(owner)}`

  const movedAway = await request(app)
    .patch(`/api/deals/${deal._id}`)
    .set('Authorization', authorization)
    .send({ expectedCloseDate: dateAtUtcDayOffset(1).toISOString() })
  assert.equal(movedAway.status, 200)

  const movedBack = await request(app)
    .patch(`/api/deals/${deal._id}`)
    .set('Authorization', authorization)
    .send({ expectedCloseDate: originalContext.expectedCloseDate.toISOString() })
  assert.equal(movedBack.status, 200)

  const afterChanges = await Deal.findById(deal._id)
  assert.ok(afterChanges)
  assert.equal(afterChanges.expectedCloseDate.getTime(), originalContext.expectedCloseDate.getTime())
  assert.equal(afterChanges.pastDueContextVersion, originalContext.contextVersion + 2)
  assert.equal(afterChanges.pastDueDismissedBy, null)
  assert.equal(afterChanges.pastDueDismissedForExpectedCloseDate, null)

  await assert.rejects(
    compareAndSetPastDueDismissal(originalContext, utcDayStart()),
    /Deal changed before its alert could be dismissed/,
  )

  const afterStaleAttempt = await Deal.findById(deal._id)
  assert.ok(afterStaleAttempt)
  assert.equal(afterStaleAttempt.pastDueContextVersion, originalContext.contextVersion + 2)
  assert.equal(afterStaleAttempt.pastDueDismissedBy, null)
  assert.equal(afterStaleAttempt.pastDueDismissedForExpectedCloseDate, null)
})

test('changing Deal owner resets dismissal; same-owner reassignment preserves it', async () => {
  const manager = await createUser('MANAGER', 'alerts-owner-reset-manager@example.com')
  const previousOwner = await createUser('SALES_REP', 'alerts-owner-reset-previous@example.com')
  const currentOwner = await createUser('SALES_REP', 'alerts-owner-reset-current@example.com')
  const company = await createCompany(previousOwner._id.toString())
  const deal = await createDeal(previousOwner._id.toString(), company._id.toString())
  const managerAuthorization = `Bearer ${bearerToken(manager)}`

  assert.equal((await dismissFor(previousOwner, deal._id.toString())).status, 204)
  const reassigned = await request(app)
    .patch(`/api/deals/${deal._id}`)
    .set('Authorization', managerAuthorization)
    .send({ ownerSalesRepId: currentOwner._id.toString() })
  assert.equal(reassigned.status, 200)
  const reassignedDeal = await Deal.findById(deal._id)
  assert.ok(reassignedDeal)
  assert.equal(reassignedDeal.pastDueDismissedBy, null)
  assert.equal(reassignedDeal.pastDueDismissedForExpectedCloseDate, null)
  assert.equal(reassignedDeal.pastDueContextVersion, 1)
  assert.equal((await alertsFor(currentOwner)).body.count, 1)
  assert.equal((await alertsFor(previousOwner)).body.count, 0)

  assert.equal((await dismissFor(currentOwner, deal._id.toString())).status, 204)
  const sameOwner = await request(app)
    .patch(`/api/deals/${deal._id}`)
    .set('Authorization', managerAuthorization)
    .send({ ownerSalesRepId: currentOwner._id.toString() })
  assert.equal(sameOwner.status, 200)
  const sameOwnerDeal = await Deal.findById(deal._id)
  assert.ok(sameOwnerDeal)
  assert.equal(sameOwnerDeal.pastDueDismissedBy?.toString(), currentOwner._id.toString())
  assert.equal(sameOwnerDeal.pastDueContextVersion, 1)
  assert.equal((await alertsFor(currentOwner)).body.count, 0)
})

test('bulk Deal reassignment resets a dismissal for the new owner', async () => {
  const manager = await createUser('MANAGER', 'alerts-bulk-manager@example.com')
  const owner = await createUser('SALES_REP', 'alerts-bulk-owner@example.com')
  const newOwner = await createUser('SALES_REP', 'alerts-bulk-new-owner@example.com')
  const company = await createCompany(owner._id.toString())
  const deal = await createDeal(owner._id.toString(), company._id.toString())
  const authorization = `Bearer ${bearerToken(manager)}`

  assert.equal((await dismissFor(owner, deal._id.toString())).status, 204)
  const response = await request(app)
    .post('/api/deals/bulk/reassign')
    .set('Authorization', authorization)
    .send({ dealIds: [deal._id.toString()], ownerSalesRepId: newOwner._id.toString() })

  assert.equal(response.status, 200)
  const reassignedDeal = await Deal.findById(deal._id)
  assert.ok(reassignedDeal)
  assert.equal(reassignedDeal.pastDueDismissedBy, null)
  assert.equal(reassignedDeal.pastDueDismissedForExpectedCloseDate, null)
  assert.equal(reassignedDeal.pastDueContextVersion, 1)
  assert.equal((await alertsFor(newOwner)).body.count, 1)

  assert.equal((await dismissFor(newOwner, deal._id.toString())).status, 204)
  const sameOwnerResponse = await request(app)
    .post('/api/deals/bulk/reassign')
    .set('Authorization', authorization)
    .send({ dealIds: [deal._id.toString()], ownerSalesRepId: newOwner._id.toString() })
  assert.equal(sameOwnerResponse.status, 200)
  const sameOwnerDeal = await Deal.findById(deal._id)
  assert.ok(sameOwnerDeal)
  assert.equal(sameOwnerDeal.pastDueContextVersion, 1)
  assert.equal(sameOwnerDeal.pastDueDismissedBy?.toString(), newOwner._id.toString())
  assert.equal((await alertsFor(newOwner)).body.count, 0)
})

test('reopening a dismissed Deal preserves dismissal for the same owner and close date', async () => {
  const manager = await createUser('MANAGER', 'alerts-reopen-manager@example.com')
  const owner = await createUser('SALES_REP', 'alerts-reopen-owner@example.com')
  const company = await createCompany(owner._id.toString())
  const deal = await createDeal(owner._id.toString(), company._id.toString(), {
    stage: 'NEGOTIATION',
  })
  const managerAuthorization = `Bearer ${bearerToken(manager)}`

  assert.equal((await dismissFor(owner, deal._id.toString())).status, 204)
  const closed = await request(app)
    .patch(`/api/deals/${deal._id}/stage`)
    .set('Authorization', managerAuthorization)
    .send({ stage: 'WON' })
  assert.equal(closed.status, 200)
  assert.equal((await alertsFor(owner)).body.count, 0)

  const reopened = await request(app)
    .post(`/api/deals/${deal._id}/reopen`)
    .set('Authorization', managerAuthorization)
    .send({})
  assert.equal(reopened.status, 200)
  const reopenedDeal = await Deal.findById(deal._id)
  assert.ok(reopenedDeal)
  assert.equal(reopenedDeal.pastDueDismissedBy?.toString(), owner._id.toString())
  assert.equal(reopenedDeal.pastDueContextVersion, 0)
  assert.equal(
    reopenedDeal.pastDueDismissedForExpectedCloseDate?.getTime(),
    deal.expectedCloseDate.getTime(),
  )
  assert.equal((await alertsFor(owner)).body.count, 0)
})

test('concurrent dismissal requests safely leave one persistent dismissal context', async () => {
  const owner = await createUser('SALES_REP', 'alerts-concurrent-owner@example.com')
  const company = await createCompany(owner._id.toString())
  const deal = await createDeal(owner._id.toString(), company._id.toString())
  const originalUpdatedAt = deal.updatedAt

  const responses = await Promise.all([
    dismissFor(owner, deal._id.toString()),
    dismissFor(owner, deal._id.toString()),
  ])

  assert.deepEqual(responses.map((response) => response.status), [204, 204])
  const storedDeal = await Deal.findById(deal._id)
  assert.ok(storedDeal)
  assert.equal(storedDeal.updatedAt.getTime(), originalUpdatedAt.getTime())
  assert.equal(storedDeal.pastDueContextVersion, 0)
  assert.equal(storedDeal.pastDueDismissedBy?.toString(), owner._id.toString())
  assert.equal((await alertsFor(owner)).body.count, 0)
})
