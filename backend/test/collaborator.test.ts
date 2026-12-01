import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { after, before, beforeEach, test } from 'node:test'
import jwt from 'jsonwebtoken'
import { MongoMemoryReplSet } from 'mongodb-memory-server'
import mongoose from 'mongoose'
import request from 'supertest'

type SupertestResponse = Awaited<ReturnType<ReturnType<typeof request>['get']>>

const testJwtSecret = randomBytes(32).toString('hex')
const testPassword = randomBytes(32).toString('base64url')

let mongoServer: MongoMemoryReplSet
let app: typeof import('../src/app.ts').app
let User: typeof import('../src/models/User.ts').User
let Company: typeof import('../src/models/Company.ts').Company
let Deal: typeof import('../src/models/Deal.ts').Deal
let CompanyCollaborator: typeof import('../src/models/CompanyCollaborator.ts').CompanyCollaborator
let DealCollaborator: typeof import('../src/models/DealCollaborator.ts').DealCollaborator
let connectToDatabase: typeof import('../src/database.ts').connectToDatabase
let bcrypt: typeof import('bcryptjs')

before(async () => {
  mongoServer = await MongoMemoryReplSet.create({ replSet: { count: 1 } })
  process.env.MONGODB_URI = mongoServer.getUri()
  process.env.JWT_SECRET = testJwtSecret
  process.env.JWT_EXPIRY = '3600'

  const [appModule, databaseModule, userModule, companyModule, dealModule,
    companyCollaboratorModule, dealCollaboratorModule] = await Promise.all([
    import('../src/app.ts'),
    import('../src/database.ts'),
    import('../src/models/User.ts'),
    import('../src/models/Company.ts'),
    import('../src/models/Deal.ts'),
    import('../src/models/CompanyCollaborator.ts'),
    import('../src/models/DealCollaborator.ts'),
  ])
  app = appModule.app
  connectToDatabase = databaseModule.connectToDatabase
  User = userModule.User
  Company = companyModule.Company
  Deal = dealModule.Deal
  CompanyCollaborator = companyCollaboratorModule.CompanyCollaborator
  DealCollaborator = dealCollaboratorModule.DealCollaborator
  bcrypt = await import('bcryptjs')
  await connectToDatabase()
  await Company.init()
  await Deal.init()
})

beforeEach(async () => {
  await DealCollaborator.deleteMany({})
  await CompanyCollaborator.deleteMany({})
  await Deal.deleteMany({})
  await Company.deleteMany({})
  await User.deleteMany({})
})

after(async () => {
  await mongoose.disconnect()
  await mongoServer.stop()
})

async function createUser(role: 'MANAGER' | 'SALES_REP', email: string) {
  return User.create({
    name: role === 'MANAGER' ? 'Test Manager' : 'Test Sales Rep',
    email,
    passwordHash: await bcrypt.hash(testPassword, 4),
    role,
  })
}

function auth(user: { _id: { toString(): string }; role: 'MANAGER' | 'SALES_REP' }) {
  return `Bearer ${jwt.sign({ role: user.role }, testJwtSecret, { subject: user._id.toString() })}`
}

async function createCompany(ownerId: string, name = 'Northwind') {
  return Company.create({
    name,
    industry: 'Software',
    website: `https://${name.toLowerCase()}.example`,
    ownerSalesRep: ownerId,
    archivedAt: null,
  })
}

async function createDeal(ownerId: string, companyId: string, title = 'Annual renewal') {
  return Deal.create({
    title,
    value: mongoose.Types.Decimal128.fromString('1250.00'),
    expectedCloseDate: new Date('2030-10-25T00:00:00.000Z'),
    ownerSalesRep: ownerId,
    company: companyId,
  })
}

async function addCompanyCollaborator(
  companyId: string,
  ownerAuthorization: string,
  salesRepId: string,
  permission: 'VIEW' | 'EDIT' = 'VIEW',
) {
  return request(app)
    .post(`/api/companies/${companyId}/collaborators`)
    .set('Authorization', ownerAuthorization)
    .send({ salesRepId, permission })
}

async function addDealCollaborator(
  dealId: string,
  ownerAuthorization: string,
  salesRepId: string,
  permission: 'VIEW' | 'EDIT' = 'VIEW',
) {
  return request(app)
    .post(`/api/deals/${dealId}/collaborators`)
    .set('Authorization', ownerAuthorization)
    .send({ salesRepId, permission })
}

test('Company VIEW and EDIT collaborators have the intended access', async () => {
  const owner = await createUser('SALES_REP', 'company-permission-owner@example.com')
  const viewer = await createUser('SALES_REP', 'company-permission-viewer@example.com')
  const editor = await createUser('SALES_REP', 'company-permission-editor@example.com')
  const company = await createCompany(owner._id.toString())
  const ownerAuthorization = auth(owner)

  assert.equal((await addCompanyCollaborator(company.id, ownerAuthorization, viewer.id)).status, 201)
  const viewRead = await request(app)
    .get(`/api/companies/${company.id}`)
    .set('Authorization', auth(viewer))
  const viewList = await request(app).get('/api/companies').set('Authorization', auth(viewer))
  const viewUpdate = await request(app)
    .patch(`/api/companies/${company.id}`)
    .set('Authorization', auth(viewer))
    .send({ name: 'Viewer edit' })

  assert.equal(viewRead.status, 200)
  assert.equal(viewList.body.companies.length, 1)
  assert.equal(viewUpdate.status, 403)

  assert.equal((await addCompanyCollaborator(company.id, ownerAuthorization, editor.id, 'EDIT')).status, 201)
  const editRead = await request(app)
    .get(`/api/companies/${company.id}`)
    .set('Authorization', auth(editor))
  const editUpdate = await request(app)
    .patch(`/api/companies/${company.id}`)
    .set('Authorization', auth(editor))
    .send({ name: 'Editor update' })
  const ownershipChange = await request(app)
    .patch(`/api/companies/${company.id}`)
    .set('Authorization', auth(editor))
    .send({ ownerSalesRepId: viewer.id })

  assert.equal(editRead.status, 200)
  assert.equal(editUpdate.status, 200)
  assert.equal(editUpdate.body.company.name, 'Editor update')
  assert.equal(ownershipChange.status, 403)
})

test('Deal VIEW and EDIT collaborators have the intended access', async () => {
  const owner = await createUser('SALES_REP', 'deal-permission-owner@example.com')
  const viewer = await createUser('SALES_REP', 'deal-permission-viewer@example.com')
  const editor = await createUser('SALES_REP', 'deal-permission-editor@example.com')
  const company = await createCompany(owner.id)
  const deal = await createDeal(owner.id, company.id)
  const ownerAuthorization = auth(owner)

  const viewerMembership = await addDealCollaborator(
    deal.id,
    ownerAuthorization,
    viewer.id,
  )
  assert.equal(viewerMembership.status, 201)
  assert.deepEqual(viewerMembership.body.collaborator, {
    salesRepId: viewer.id,
    permission: 'VIEW',
  })
  const viewRead = await request(app)
    .get(`/api/deals/${deal.id}`)
    .set('Authorization', auth(viewer))
  const viewList = await request(app).get('/api/deals').set('Authorization', auth(viewer))
  const viewUpdate = await request(app)
    .patch(`/api/deals/${deal.id}`)
    .set('Authorization', auth(viewer))
    .send({ title: 'Viewer edit' })

  assert.equal(viewRead.status, 200)
  assert.equal(viewList.body.deals.length, 1)
  assert.equal(viewUpdate.status, 403)

  const editorMembership = await addDealCollaborator(
    deal.id,
    ownerAuthorization,
    editor.id,
    'EDIT',
  )
  assert.equal(editorMembership.status, 201)
  assert.deepEqual(editorMembership.body.collaborator, {
    salesRepId: editor.id,
    permission: 'EDIT',
  })
  const collaboratorList = await request(app)
    .get(`/api/deals/${deal.id}/collaborators`)
    .set('Authorization', ownerAuthorization)
  assert.equal(collaboratorList.status, 200)
  assert.equal(collaboratorList.body.collaborators.length, 2)
  assert.equal(
    collaboratorList.body.collaborators.find(
      (collaborator: { salesRepId: string; permission: 'VIEW' | 'EDIT' }) =>
        collaborator.salesRepId === viewer.id,
    )?.permission,
    'VIEW',
  )
  assert.equal(
    collaboratorList.body.collaborators.find(
      (collaborator: { salesRepId: string; permission: 'VIEW' | 'EDIT' }) =>
        collaborator.salesRepId === editor.id,
    )?.permission,
    'EDIT',
  )
  const editRead = await request(app)
    .get(`/api/deals/${deal.id}`)
    .set('Authorization', auth(editor))
  const editCollaboratorList = await request(app)
    .get(`/api/deals/${deal.id}/collaborators`)
    .set('Authorization', auth(editor))
  const editUpdate = await request(app)
    .patch(`/api/deals/${deal.id}`)
    .set('Authorization', auth(editor))
    .send({ title: 'Editor update' })
  const ownershipChange = await request(app)
    .patch(`/api/deals/${deal.id}`)
    .set('Authorization', auth(editor))
    .send({ ownerSalesRepId: viewer.id })
  const deleteAttempt = await request(app)
    .delete(`/api/deals/${deal.id}`)
    .set('Authorization', auth(editor))

  assert.equal(editRead.status, 200)
  assert.equal(editCollaboratorList.status, 200)
  assert.equal(editUpdate.status, 200)
  assert.equal(editUpdate.body.deal.title, 'Editor update')
  assert.equal(ownershipChange.status, 403)
  assert.equal(deleteAttempt.status, 404)
})

test('Company collaboration does not grant access to related Deals', async () => {
  const companyOwner = await createUser('SALES_REP', 'company-isolation-owner@example.com')
  const dealOwner = await createUser('SALES_REP', 'company-isolation-deal-owner@example.com')
  const collaborator = await createUser('SALES_REP', 'company-isolation-collaborator@example.com')
  const company = await createCompany(companyOwner.id)
  const deal = await createDeal(dealOwner.id, company.id)

  assert.equal((await addCompanyCollaborator(company.id, auth(companyOwner), collaborator.id, 'EDIT')).status, 201)
  const companyRead = await request(app)
    .get(`/api/companies/${company.id}`)
    .set('Authorization', auth(collaborator))
  const dealRead = await request(app)
    .get(`/api/deals/${deal.id}`)
    .set('Authorization', auth(collaborator))
  const dealCollaboratorList = await request(app)
    .get(`/api/deals/${deal.id}/collaborators`)
    .set('Authorization', auth(collaborator))
  const dealList = await request(app).get('/api/deals').set('Authorization', auth(collaborator))

  assert.equal(companyRead.status, 200)
  assert.equal(dealRead.status, 404)
  assert.equal(dealCollaboratorList.status, 404)
  assert.deepEqual(dealList.body.deals, [])
})

test('Deal collaboration does not grant access to its associated Company', async () => {
  const companyOwner = await createUser('SALES_REP', 'deal-isolation-company-owner@example.com')
  const dealOwner = await createUser('SALES_REP', 'deal-isolation-deal-owner@example.com')
  const collaborator = await createUser('SALES_REP', 'deal-isolation-collaborator@example.com')
  const company = await createCompany(companyOwner.id)
  const deal = await createDeal(dealOwner.id, company.id)

  assert.equal((await addDealCollaborator(deal.id, auth(dealOwner), collaborator.id, 'EDIT')).status, 201)
  const dealRead = await request(app)
    .get(`/api/deals/${deal.id}`)
    .set('Authorization', auth(collaborator))
  const companyRead = await request(app)
    .get(`/api/companies/${company.id}`)
    .set('Authorization', auth(collaborator))
  const companyList = await request(app)
    .get('/api/companies')
    .set('Authorization', auth(collaborator))

  assert.equal(dealRead.status, 200)
  assert.equal(companyRead.status, 404)
  assert.deepEqual(companyList.body.companies, [])
})

test('Company owners and Managers manage membership; collaborators cannot', async () => {
  const manager = await createUser('MANAGER', 'company-members-manager@example.com')
  const owner = await createUser('SALES_REP', 'company-members-owner@example.com')
  const editor = await createUser('SALES_REP', 'company-members-editor@example.com')
  const target = await createUser('SALES_REP', 'company-members-target@example.com')
  const company = await createCompany(owner.id)
  const ownerAuthorization = auth(owner)
  const managerAuthorization = auth(manager)

  assert.equal((await addCompanyCollaborator(company.id, ownerAuthorization, editor.id, 'EDIT')).status, 201)
  const editorAdd = await addCompanyCollaborator(company.id, auth(editor), target.id)
  const editorRemove = await request(app)
    .delete(`/api/companies/${company.id}/collaborators/${editor.id}`)
    .set('Authorization', auth(editor))
  const managerAdd = await addCompanyCollaborator(company.id, managerAuthorization, target.id)
  const managerRemove = await request(app)
    .delete(`/api/companies/${company.id}/collaborators/${target.id}`)
    .set('Authorization', managerAuthorization)
  const ownerRemove = await request(app)
    .delete(`/api/companies/${company.id}/collaborators/${editor.id}`)
    .set('Authorization', ownerAuthorization)

  assert.equal(editorAdd.status, 403)
  assert.equal(editorRemove.status, 403)
  assert.equal(managerAdd.status, 201)
  assert.equal(managerRemove.status, 204)
  assert.equal(ownerRemove.status, 204)
})

test('Deal owners and Managers manage membership; collaborators cannot', async () => {
  const manager = await createUser('MANAGER', 'deal-members-manager@example.com')
  const owner = await createUser('SALES_REP', 'deal-members-owner@example.com')
  const editor = await createUser('SALES_REP', 'deal-members-editor@example.com')
  const target = await createUser('SALES_REP', 'deal-members-target@example.com')
  const company = await createCompany(owner.id)
  const deal = await createDeal(owner.id, company.id)
  const ownerAuthorization = auth(owner)
  const managerAuthorization = auth(manager)

  assert.equal((await addDealCollaborator(deal.id, ownerAuthorization, editor.id, 'EDIT')).status, 201)
  const editorAdd = await addDealCollaborator(deal.id, auth(editor), target.id)
  const editorRemove = await request(app)
    .delete(`/api/deals/${deal.id}/collaborators/${editor.id}`)
    .set('Authorization', auth(editor))
  const managerAdd = await addDealCollaborator(deal.id, managerAuthorization, target.id)
  const managerRemove = await request(app)
    .delete(`/api/deals/${deal.id}/collaborators/${target.id}`)
    .set('Authorization', managerAuthorization)
  const ownerRemove = await request(app)
    .delete(`/api/deals/${deal.id}/collaborators/${editor.id}`)
    .set('Authorization', ownerAuthorization)

  assert.equal(editorAdd.status, 403)
  assert.equal(editorRemove.status, 403)
  assert.equal(managerAdd.status, 201)
  assert.equal(managerRemove.status, 204)
  assert.equal(ownerRemove.status, 204)
})

test('Collaborator additions reject invalid IDs, unknown users, Manager accounts and invalid permission', async () => {
  const manager = await createUser('MANAGER', 'collaborator-validation-manager@example.com')
  const owner = await createUser('SALES_REP', 'collaborator-validation-owner@example.com')
  const target = await createUser('SALES_REP', 'collaborator-validation-target@example.com')
  const company = await createCompany(owner.id)
  const deal = await createDeal(owner.id, company.id)
  const missingUserId = '507f1f77bcf86cd799439011'

  const companyResponses = await Promise.all([
    addCompanyCollaborator(company.id, auth(owner), 'bad-id'),
    addCompanyCollaborator(company.id, auth(owner), missingUserId),
    addCompanyCollaborator(company.id, auth(owner), manager.id),
    request(app)
      .post(`/api/companies/${company.id}/collaborators`)
      .set('Authorization', auth(owner))
      .send({ salesRepId: target.id, permission: 'ADMIN' }),
  ])
  const dealResponses = await Promise.all([
    addDealCollaborator(deal.id, auth(owner), 'bad-id'),
    addDealCollaborator(deal.id, auth(owner), missingUserId),
    addDealCollaborator(deal.id, auth(owner), manager.id),
    request(app)
      .post(`/api/deals/${deal.id}/collaborators`)
      .set('Authorization', auth(owner))
      .send({ salesRepId: target.id, permission: 'ADMIN' }),
  ])

  assert.deepEqual(companyResponses.map((response) => response.status), [400, 400, 400, 400])
  assert.deepEqual(dealResponses.map((response) => response.status), [400, 400, 400, 400])
})

test('Resource owners cannot be added as collaborators and duplicates are rejected', async () => {
  const owner = await createUser('SALES_REP', 'collaborator-duplicate-owner@example.com')
  const target = await createUser('SALES_REP', 'collaborator-duplicate-target@example.com')
  const company = await createCompany(owner.id)
  const deal = await createDeal(owner.id, company.id)

  const companyOwner = await addCompanyCollaborator(company.id, auth(owner), owner.id)
  const companyFirst = await addCompanyCollaborator(company.id, auth(owner), target.id)
  const companyDuplicate = await addCompanyCollaborator(company.id, auth(owner), target.id, 'EDIT')
  const dealOwner = await addDealCollaborator(deal.id, auth(owner), owner.id)
  const dealFirst = await addDealCollaborator(deal.id, auth(owner), target.id)
  const dealDuplicate = await addDealCollaborator(deal.id, auth(owner), target.id, 'EDIT')

  assert.equal(companyOwner.status, 409)
  assert.equal(companyFirst.status, 201)
  assert.equal(companyDuplicate.status, 409)
  assert.equal(dealOwner.status, 409)
  assert.equal(dealFirst.status, 201)
  assert.equal(dealDuplicate.status, 409)
  assert.equal(await CompanyCollaborator.countDocuments({ company: company.id }), 1)
  assert.equal(await DealCollaborator.countDocuments({ deal: deal.id }), 1)
})

test('Concurrent duplicate additions are protected by unique indexes', async () => {
  const owner = await createUser('SALES_REP', 'collaborator-race-owner@example.com')
  const target = await createUser('SALES_REP', 'collaborator-race-target@example.com')
  const company = await createCompany(owner.id)
  const deal = await createDeal(owner.id, company.id)

  const companyResults = await Promise.all([
    addCompanyCollaborator(company.id, auth(owner), target.id),
    addCompanyCollaborator(company.id, auth(owner), target.id, 'EDIT'),
  ])
  const dealResults = await Promise.all([
    addDealCollaborator(deal.id, auth(owner), target.id),
    addDealCollaborator(deal.id, auth(owner), target.id, 'EDIT'),
  ])

  assert.deepEqual(companyResults.map((response) => response.status).sort(), [201, 409])
  assert.deepEqual(dealResults.map((response) => response.status).sort(), [201, 409])
  assert.equal(await CompanyCollaborator.countDocuments({ company: company.id }), 1)
  assert.equal(await DealCollaborator.countDocuments({ deal: deal.id }), 1)
})

test('Collaborator lists are readable by resource readers but hidden from unrelated reps', async () => {
  const owner = await createUser('SALES_REP', 'collaborator-list-owner@example.com')
  const viewer = await createUser('SALES_REP', 'collaborator-list-viewer@example.com')
  const unrelated = await createUser('SALES_REP', 'collaborator-list-unrelated@example.com')
  const manager = await createUser('MANAGER', 'collaborator-list-manager@example.com')
  const company = await createCompany(owner.id)
  const deal = await createDeal(owner.id, company.id)
  await addCompanyCollaborator(company.id, auth(owner), viewer.id, 'VIEW')
  await addDealCollaborator(deal.id, auth(owner), viewer.id, 'VIEW')

  const companyResponses = await Promise.all([
    request(app).get(`/api/companies/${company.id}/collaborators`).set('Authorization', auth(owner)),
    request(app).get(`/api/companies/${company.id}/collaborators`).set('Authorization', auth(viewer)),
    request(app).get(`/api/companies/${company.id}/collaborators`).set('Authorization', auth(manager)),
    request(app).get(`/api/companies/${company.id}/collaborators`).set('Authorization', auth(unrelated)),
  ])
  const dealResponses = await Promise.all([
    request(app).get(`/api/deals/${deal.id}/collaborators`).set('Authorization', auth(owner)),
    request(app).get(`/api/deals/${deal.id}/collaborators`).set('Authorization', auth(viewer)),
    request(app).get(`/api/deals/${deal.id}/collaborators`).set('Authorization', auth(manager)),
    request(app).get(`/api/deals/${deal.id}/collaborators`).set('Authorization', auth(unrelated)),
  ])

  assert.deepEqual(companyResponses.map((response) => response.status), [200, 200, 200, 404])
  assert.deepEqual(dealResponses.map((response) => response.status), [200, 200, 200, 404])
  assert.deepEqual(companyResponses[1].body.collaborators, [
    { salesRepId: viewer.id, permission: 'VIEW' },
  ])
  assert.deepEqual(dealResponses[1].body.collaborators, [
    { salesRepId: viewer.id, permission: 'VIEW' },
  ])
  assert.equal('email' in companyResponses[1].body.collaborators[0], false)
})

test('Company collaborator options are scoped to Managers and Company owners', async () => {
  const manager = await createUser('MANAGER', 'company-options-manager@example.com')
  const owner = await createUser('SALES_REP', 'company-options-owner@example.com')
  const collaborator = await createUser('SALES_REP', 'company-options-collaborator@example.com')
  const target = await createUser('SALES_REP', 'company-options-target@example.com')
  const unrelated = await createUser('SALES_REP', 'company-options-unrelated@example.com')
  const company = await createCompany(owner.id)
  await addCompanyCollaborator(company.id, auth(owner), collaborator.id, 'VIEW')

  const [ownerOptions, managerOptions, collaboratorOptions, unrelatedOptions] =
    await Promise.all([
      request(app)
        .get(`/api/companies/${company.id}/collaborator-options`)
        .set('Authorization', auth(owner)),
      request(app)
        .get(`/api/companies/${company.id}/collaborator-options`)
        .set('Authorization', auth(manager)),
      request(app)
        .get(`/api/companies/${company.id}/collaborator-options`)
        .set('Authorization', auth(collaborator)),
      request(app)
        .get(`/api/companies/${company.id}/collaborator-options`)
        .set('Authorization', auth(unrelated)),
    ])

  for (const response of [ownerOptions, managerOptions]) {
    assert.equal(response.status, 200)
    assert.deepEqual(Object.keys(response.body).sort(), ['users'])
    assert.deepEqual(
      response.body.users.map((user: { id: string }) => user.id).sort(),
      [target.id, unrelated.id].sort(),
    )
    for (const user of response.body.users) {
      assert.deepEqual(Object.keys(user).sort(), ['email', 'id', 'name'])
    }
  }
  assert.equal(collaboratorOptions.status, 403)
  assert.equal(unrelatedOptions.status, 404)

  await Company.updateOne(
    { _id: company.id },
    { $set: { archivedAt: new Date('2030-01-01T00:00:00.000Z') } },
  )
  const [archivedOwnerOptions, archivedManagerOptions, missingCompany] =
    await Promise.all([
      request(app)
        .get(`/api/companies/${company.id}/collaborator-options`)
        .set('Authorization', auth(owner)),
      request(app)
        .get(`/api/companies/${company.id}/collaborator-options`)
        .set('Authorization', auth(manager)),
      request(app)
        .get('/api/companies/507f1f77bcf86cd799439011/collaborator-options')
        .set('Authorization', auth(manager)),
    ])
  assert.equal(archivedOwnerOptions.status, 404)
  assert.equal(archivedManagerOptions.status, 200)
  assert.equal(missingCompany.status, 404)
})

test('Deal collaborator options are scoped to Managers and Deal owners', async () => {
  const manager = await createUser('MANAGER', 'deal-options-manager@example.com')
  const owner = await createUser('SALES_REP', 'deal-options-owner@example.com')
  const viewer = await createUser('SALES_REP', 'deal-options-viewer@example.com')
  const target = await createUser('SALES_REP', 'deal-options-target@example.com')
  const unrelated = await createUser('SALES_REP', 'deal-options-unrelated@example.com')
  const companyOnly = await createUser('SALES_REP', 'deal-options-company-only@example.com')
  const company = await createCompany(owner.id)
  const deal = await createDeal(owner.id, company.id)
  await addDealCollaborator(deal.id, auth(owner), viewer.id, 'VIEW')
  await addCompanyCollaborator(company.id, auth(owner), companyOnly.id, 'EDIT')

  const [ownerOptions, managerOptions, viewerOptions, unrelatedOptions, companyOnlyOptions] =
    await Promise.all([
      request(app)
        .get(`/api/deals/${deal.id}/collaborator-options`)
        .set('Authorization', auth(owner)),
      request(app)
        .get(`/api/deals/${deal.id}/collaborator-options`)
        .set('Authorization', auth(manager)),
      request(app)
        .get(`/api/deals/${deal.id}/collaborator-options`)
        .set('Authorization', auth(viewer)),
      request(app)
        .get(`/api/deals/${deal.id}/collaborator-options`)
        .set('Authorization', auth(unrelated)),
      request(app)
        .get(`/api/deals/${deal.id}/collaborator-options`)
        .set('Authorization', auth(companyOnly)),
    ])

  for (const response of [ownerOptions, managerOptions]) {
    assert.equal(response.status, 200)
    assert.deepEqual(
      response.body.users.map((user: { id: string }) => user.id).sort(),
      [target.id, unrelated.id, companyOnly.id].sort(),
    )
    assert.equal(
      response.body.users.some((user: { id: string }) => user.id === owner.id),
      false,
    )
    assert.equal(
      response.body.users.some((user: { id: string }) => user.id === viewer.id),
      false,
    )
    for (const user of response.body.users) {
      assert.deepEqual(Object.keys(user).sort(), ['email', 'id', 'name'])
      assert.equal(typeof user.name, 'string')
      assert.equal(typeof user.email, 'string')
    }
  }
  assert.equal(viewerOptions.status, 403)
  assert.equal(unrelatedOptions.status, 404)
  assert.equal(companyOnlyOptions.status, 404)

  const missingDeal = await request(app)
    .get('/api/deals/507f1f77bcf86cd799439011/collaborator-options')
    .set('Authorization', auth(manager))
  assert.equal(missingDeal.status, 404)
})

test('Membership removal is idempotent and invalid resource access is concealed', async () => {
  const owner = await createUser('SALES_REP', 'collaborator-remove-owner@example.com')
  const unrelated = await createUser('SALES_REP', 'collaborator-remove-unrelated@example.com')
  const target = await createUser('SALES_REP', 'collaborator-remove-target@example.com')
  const company = await createCompany(owner.id)
  const deal = await createDeal(owner.id, company.id)
  const unknownId = '507f1f77bcf86cd799439011'

  const missingCompanyMember = await request(app)
    .delete(`/api/companies/${company.id}/collaborators/${unknownId}`)
    .set('Authorization', auth(owner))
  const missingDealMember = await request(app)
    .delete(`/api/deals/${deal.id}/collaborators/${unknownId}`)
    .set('Authorization', auth(owner))
  const inaccessibleCompany = await request(app)
    .delete(`/api/companies/${company.id}/collaborators/${target.id}`)
    .set('Authorization', auth(unrelated))
  const inaccessibleDeal = await request(app)
    .delete(`/api/deals/${deal.id}/collaborators/${target.id}`)
    .set('Authorization', auth(unrelated))
  const malformedMemberId = await request(app)
    .delete(`/api/companies/${company.id}/collaborators/not-an-id`)
    .set('Authorization', auth(owner))
  const missingResource = await request(app)
    .delete(`/api/deals/${unknownId}/collaborators/${target.id}`)
    .set('Authorization', auth(owner))

  assert.equal(missingCompanyMember.status, 204)
  assert.equal(missingDealMember.status, 204)
  assert.equal(inaccessibleCompany.status, 404)
  assert.equal(inaccessibleDeal.status, 404)
  assert.equal(malformedMemberId.status, 400)
  assert.equal(missingResource.status, 404)
})

test('All collaborator endpoints require authentication', async () => {
  const companyId = '507f1f77bcf86cd799439011'
  const dealId = '507f1f77bcf86cd799439012'
  const salesRepId = '507f1f77bcf86cd799439013'
  const responses = await Promise.all([
    request(app).get(`/api/companies/${companyId}/collaborators`),
    request(app).post(`/api/companies/${companyId}/collaborators`).send({}),
    request(app).delete(`/api/companies/${companyId}/collaborators/${salesRepId}`),
    request(app).get(`/api/deals/${dealId}/collaborators`),
    request(app).get(`/api/deals/${dealId}/collaborator-options`),
    request(app).post(`/api/deals/${dealId}/collaborators`).send({}),
    request(app).delete(`/api/deals/${dealId}/collaborators/${salesRepId}`),
  ])

  assert.deepEqual(responses.map((response) => response.status), [
    401,
    401,
    401,
    401,
    401,
    401,
    401,
  ])
})

test('Non-Managers cannot access archived Companies as owner or collaborator', async () => {
  const manager = await createUser('MANAGER', 'collaborator-archive-manager@example.com')
  const owner = await createUser('SALES_REP', 'collaborator-archive-owner@example.com')
  const viewer = await createUser('SALES_REP', 'collaborator-archive-viewer@example.com')
  const company = await createCompany(owner.id)
  await addCompanyCollaborator(company.id, auth(owner), viewer.id)

  const archived = await request(app)
    .post(`/api/companies/${company.id}/archive`)
    .set('Authorization', auth(manager))
  const ownerRead = await request(app)
    .get(`/api/companies/${company.id}`)
    .set('Authorization', auth(owner))
  const collaboratorRead = await request(app)
    .get(`/api/companies/${company.id}`)
    .set('Authorization', auth(viewer))
  const rosterRead = await request(app)
    .get(`/api/companies/${company.id}/collaborators`)
    .set('Authorization', auth(viewer))
  const managerRead = await request(app)
    .get(`/api/companies/${company.id}`)
    .set('Authorization', auth(manager))

  assert.equal(archived.status, 200)
  assert.equal(ownerRead.status, 404)
  assert.equal(collaboratorRead.status, 404)
  assert.equal(rosterRead.status, 404)
  assert.equal(managerRead.status, 200)
})

test('Ownership transfers remove the new owner collaborator without adding former owner access', async () => {
  const manager = await createUser('MANAGER', 'collaborator-transfer-manager@example.com')
  const formerOwner = await createUser('SALES_REP', 'collaborator-transfer-former@example.com')
  const newOwner = await createUser('SALES_REP', 'collaborator-transfer-new@example.com')
  const company = await createCompany(formerOwner.id)
  const deal = await createDeal(formerOwner.id, company.id)
  await addCompanyCollaborator(company.id, auth(formerOwner), newOwner.id, 'EDIT')
  await addDealCollaborator(deal.id, auth(formerOwner), newOwner.id, 'EDIT')

  const companyTransfer = await request(app)
    .patch(`/api/companies/${company.id}`)
    .set('Authorization', auth(manager))
    .send({ ownerSalesRepId: newOwner.id })
  const dealTransfer = await request(app)
    .patch(`/api/deals/${deal.id}`)
    .set('Authorization', auth(manager))
    .send({ ownerSalesRepId: newOwner.id })

  assert.equal(companyTransfer.status, 200)
  assert.equal(dealTransfer.status, 200)
  assert.equal(
    await CompanyCollaborator.countDocuments({ company: company.id, salesRep: newOwner.id }),
    0,
  )
  assert.equal(
    await DealCollaborator.countDocuments({ deal: deal.id, salesRep: newOwner.id }),
    0,
  )
  assert.equal(
    await CompanyCollaborator.countDocuments({ company: company.id, salesRep: formerOwner.id }),
    0,
  )
  assert.equal(
    await DealCollaborator.countDocuments({ deal: deal.id, salesRep: formerOwner.id }),
    0,
  )
  assert.equal(
    (await request(app).get(`/api/companies/${company.id}`).set('Authorization', auth(formerOwner))).status,
    404,
  )
  assert.equal(
    (await request(app).get(`/api/deals/${deal.id}`).set('Authorization', auth(formerOwner))).status,
    404,
  )
})

test('Deal deletion removes all collaborator records transactionally for owner and Manager', async () => {
  const manager = await createUser('MANAGER', 'collaborator-delete-manager@example.com')
  const owner = await createUser('SALES_REP', 'collaborator-delete-owner@example.com')
  const firstRep = await createUser('SALES_REP', 'collaborator-delete-first@example.com')
  const secondRep = await createUser('SALES_REP', 'collaborator-delete-second@example.com')
  const company = await createCompany(owner.id)
  const ownerDeletedDeal = await createDeal(owner.id, company.id, 'Owner deletion')
  const managerDeletedDeal = await createDeal(owner.id, company.id, 'Manager deletion')
  await addDealCollaborator(ownerDeletedDeal.id, auth(owner), firstRep.id)
  await addDealCollaborator(ownerDeletedDeal.id, auth(owner), secondRep.id, 'EDIT')
  await addDealCollaborator(managerDeletedDeal.id, auth(owner), firstRep.id)

  const ownerDelete = await request(app)
    .delete(`/api/deals/${ownerDeletedDeal.id}`)
    .set('Authorization', auth(owner))
  const managerDelete = await request(app)
    .delete(`/api/deals/${managerDeletedDeal.id}`)
    .set('Authorization', auth(manager))

  assert.equal(ownerDelete.status, 204)
  assert.equal(managerDelete.status, 204)
  assert.equal(await DealCollaborator.countDocuments({}), 0)
  assert.equal(await Deal.countDocuments({}), 0)
})

test('Ownership transfer rolls back when collaborator cleanup fails', async () => {
  const manager = await createUser('MANAGER', 'collaborator-transfer-rollback-manager@example.com')
  const originalOwner = await createUser('SALES_REP', 'collaborator-transfer-rollback-original@example.com')
  const newOwner = await createUser('SALES_REP', 'collaborator-transfer-rollback-new@example.com')
  const company = await createCompany(originalOwner.id)
  await addCompanyCollaborator(company.id, auth(originalOwner), newOwner.id, 'EDIT')

  const companyPrototype = Company.prototype as unknown as {
    save: (options?: mongoose.SaveOptions) => Promise<unknown>
  }
  const originalSave = companyPrototype.save
  companyPrototype.save = async function (options?: mongoose.SaveOptions) {
    await originalSave.call(this, options)
    throw new Error('test-only ownership save failure')
  }

  let transferResponse: SupertestResponse
  try {
    transferResponse = await request(app)
      .patch(`/api/companies/${company.id}`)
      .set('Authorization', auth(manager))
      .send({ ownerSalesRepId: newOwner.id })
  } finally {
    companyPrototype.save = originalSave
  }

  const unchangedCompany = await Company.findById(company.id)
  const collaborator = await CompanyCollaborator.findOne({
    company: company.id,
    salesRep: newOwner.id,
  })

  assert.equal(transferResponse.status, 500)
  assert.ok(unchangedCompany)
  assert.equal(unchangedCompany.ownerSalesRep.toString(), originalOwner.id)
  assert.ok(collaborator)
  assert.equal(collaborator.permission, 'EDIT')
})

test('Deal deletion rolls back when collaborator cleanup fails', async () => {
  const manager = await createUser('MANAGER', 'deal-delete-rollback-manager@example.com')
  const owner = await createUser('SALES_REP', 'deal-delete-rollback-owner@example.com')
  const firstRep = await createUser('SALES_REP', 'deal-delete-rollback-first@example.com')
  const secondRep = await createUser('SALES_REP', 'deal-delete-rollback-second@example.com')
  const company = await createCompany(owner.id)
  const deal = await createDeal(owner.id, company.id, 'Rollback deletion')
  await addDealCollaborator(deal.id, auth(owner), firstRep.id, 'VIEW')
  await addDealCollaborator(deal.id, auth(owner), secondRep.id, 'EDIT')

  const collaboratorModel = DealCollaborator as unknown as {
    deleteMany: (filter: unknown) => { session: (session: unknown) => never }
  }
  const originalDeleteMany = collaboratorModel.deleteMany
  collaboratorModel.deleteMany = () => ({
    session: () => {
      throw new Error('test-only collaborator cleanup failure')
    },
  })

  let deletionResponse: SupertestResponse
  try {
    deletionResponse = await request(app)
      .delete(`/api/deals/${deal.id}`)
      .set('Authorization', auth(manager))
  } finally {
    collaboratorModel.deleteMany = originalDeleteMany
  }

  const unchangedDeal = await Deal.findById(deal.id)
  const collaborators = await DealCollaborator.find({ deal: deal.id }).sort({ createdAt: 1 })

  assert.equal(deletionResponse.status, 500)
  assert.ok(unchangedDeal)
  assert.equal(collaborators.length, 2)
  assert.equal(
    collaborators.some((collaborator) =>
      collaborator.salesRep.toString() === firstRep.id &&
      collaborator.permission === 'VIEW'),
    true,
  )
  assert.equal(
    collaborators.some((collaborator) =>
      collaborator.salesRep.toString() === secondRep.id &&
      collaborator.permission === 'EDIT'),
    true,
  )
})
