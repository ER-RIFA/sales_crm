import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import bcrypt from 'bcryptjs'
import mongoose, { Types } from 'mongoose'
import type { UserRole } from './models/User.ts'
import type { DealActivityType } from './types/dealActivity.ts'
import type { CollaboratorPermission } from './types/collaboration.ts'
import { DEAL_STAGES, type DealStage } from './types/dealLifecycle.ts'
import { hashPassword } from './services/password.ts'

let Company: typeof import('./models/Company.ts').Company
let CompanyCollaborator: typeof import('./models/CompanyCollaborator.ts').CompanyCollaborator
let Deal: typeof import('./models/Deal.ts').Deal
let DealActivity: typeof import('./models/DealActivity.ts').DealActivity
let DealCollaborator: typeof import('./models/DealCollaborator.ts').DealCollaborator
let User: typeof import('./models/User.ts').User

const DEMO_DATABASE_NAME = 'sales_crm_demo_v2'
const DAY_MILLISECONDS = 24 * 60 * 60 * 1000
const CURRENT_DEMO_OWNER_KEYS = ['rep1', 'rep2', 'rep3'] as const
type DemoRepKey = (typeof CURRENT_DEMO_OWNER_KEYS)[number]
type DemoUserKey = 'manager' | DemoRepKey

interface DemoUserSpec {
  key: DemoUserKey
  name: string
  email: string
  password: string
  role: UserRole
}

interface DemoCompanySpec {
  key: string
  name: string
  industry: string
  website: string
  ownerKey: DemoRepKey
}

interface DemoCollaboratorSpec {
  repKey: DemoRepKey
  permission: CollaboratorPermission
}

interface DemoDealSpec {
  key: string
  title: string
  companyKey: string
  ownerKey: DemoRepKey
  stage: DealStage
  value: string
  expectedCloseOffsetDays: number
  closedDaysAgo?: number
  reassignedFromKey?: DemoRepKey
  collaborators?: readonly DemoCollaboratorSpec[]
  note?: string
  stagePath?: readonly DealStage[]
}

interface DemoCompanyCollaboratorSpec {
  companyKey: string
  repKey: DemoRepKey
  permission: CollaboratorPermission
}

interface SeedCounts {
  users: { created: number; existing: number }
  companies: { created: number; existing: number }
  deals: { created: number; existing: number }
  companyCollaborators: { created: number; existing: number }
  dealCollaborators: { created: number; existing: number }
  activities: { created: number; existing: number }
}

interface EnsuredDeal {
  id: Types.ObjectId
  ownerId: Types.ObjectId
  created: boolean
}

interface ActivitySpec {
  key: string
  dealId: Types.ObjectId
  actorId: Types.ObjectId
  type: DealActivityType
  fromStage: DealStage | null
  toStage: DealStage | null
  reason: string | null
  note: string | null
  previousOwnerId: Types.ObjectId | null
  newOwnerId: Types.ObjectId | null
  createdAt: Date
}

class DemoSeedError extends Error {}

const DEMO_USERS: readonly DemoUserSpec[] = [
  {
    key: 'manager',
    name: 'BUSY Infotech Demo Manager',
    email: 'manager@crm-demo.com',
    password: 'BusyCRM-Review-Manager-2026!',
    role: 'MANAGER',
  },
  {
    key: 'rep1',
    name: 'Aarav Mehta',
    email: 'rep1@crm-demo.com',
    password: 'BusyCRM-Review-Rep1-2026!',
    role: 'SALES_REP',
  },
  {
    key: 'rep2',
    name: 'Diya Kapoor',
    email: 'rep2@crm-demo.com',
    password: 'BusyCRM-Review-Rep2-2026!',
    role: 'SALES_REP',
  },
  {
    key: 'rep3',
    name: 'Kabir Shah',
    email: 'rep3@crm-demo.com',
    password: 'BusyCRM-Review-Rep3-2026!',
    role: 'SALES_REP',
  },
]

const DEMO_COMPANIES: readonly DemoCompanySpec[] = [
  { key: 'aster-cloud', name: 'Aster Cloud Systems', industry: 'Technology', website: 'https://astercloud.example', ownerKey: 'rep1' },
  { key: 'harborview-diagnostics', name: 'Harborview Diagnostics', industry: 'Healthcare', website: 'https://harborviewdiagnostics.example', ownerKey: 'rep1' },
  { key: 'verdant-precision', name: 'Verdant Precision Manufacturing', industry: 'Manufacturing', website: 'https://verdantprecision.example', ownerKey: 'rep1' },
  { key: 'summit-learning', name: 'Summit Learning Group', industry: 'Education', website: 'https://summitlearning.example', ownerKey: 'rep1' },
  { key: 'meridian-industrial', name: 'Meridian Industrial Works', industry: 'Manufacturing', website: 'https://meridianindustrial.example', ownerKey: 'rep2' },
  { key: 'cobalt-retail', name: 'Cobalt Retail Collective', industry: 'Retail', website: 'https://cobaltretail.example', ownerKey: 'rep2' },
  { key: 'silverline-financial', name: 'Silverline Financial Partners', industry: 'Financial Services', website: 'https://silverlinefinancial.example', ownerKey: 'rep2' },
  { key: 'northstar-freight', name: 'Northstar Freight', industry: 'Logistics', website: 'https://northstarfreight.example', ownerKey: 'rep2' },
  { key: 'sunward-renewables', name: 'Sunward Renewables', industry: 'Renewable Energy', website: 'https://sunwardrenewables.example', ownerKey: 'rep3' },
  { key: 'vireo-mobility', name: 'Vireo Mobility', industry: 'Logistics', website: 'https://vireomobility.example', ownerKey: 'rep3' },
  { key: 'clearspring-payments', name: 'ClearSpring Payments', industry: 'Financial Services', website: 'https://clearspringpayments.example', ownerKey: 'rep3' },
  { key: 'juniper-education', name: 'Juniper Education Services', industry: 'Education', website: 'https://junipereducation.example', ownerKey: 'rep3' },
]

const DEMO_DEALS: readonly DemoDealSpec[] = [
  { key: 'deal-01', title: 'Aster cloud data platform rollout', companyKey: 'aster-cloud', ownerKey: 'rep1', stage: 'NEW', value: '125000.00', expectedCloseOffsetDays: -2, collaborators: [{ repKey: 'rep2', permission: 'EDIT' }] },
  { key: 'deal-02', title: 'Harborview diagnostics integration', companyKey: 'harborview-diagnostics', ownerKey: 'rep1', stage: 'NEW', value: '78000.00', expectedCloseOffsetDays: 24, collaborators: [{ repKey: 'rep3', permission: 'VIEW' }] },
  { key: 'deal-03', title: 'Verdant sensor deployment', companyKey: 'verdant-precision', ownerKey: 'rep1', stage: 'NEW', value: '54000.00', expectedCloseOffsetDays: 36 },
  { key: 'deal-04', title: 'Meridian factory analytics pilot', companyKey: 'meridian-industrial', ownerKey: 'rep2', stage: 'NEW', value: '96000.00', expectedCloseOffsetDays: -8, collaborators: [{ repKey: 'rep1', permission: 'VIEW' }] },
  { key: 'deal-05', title: 'Cobalt retail forecasting rollout', companyKey: 'cobalt-retail', ownerKey: 'rep2', stage: 'NEW', value: '67500.00', expectedCloseOffsetDays: 52 },
  { key: 'deal-06', title: 'Sunward solar monitoring suite', companyKey: 'sunward-renewables', ownerKey: 'rep3', stage: 'NEW', value: '142000.00', expectedCloseOffsetDays: -16, collaborators: [{ repKey: 'rep1', permission: 'EDIT' }] },
  { key: 'deal-07', title: 'Summit student success CRM', companyKey: 'summit-learning', ownerKey: 'rep1', stage: 'QUALIFIED', value: '41500.00', expectedCloseOffsetDays: 29, collaborators: [{ repKey: 'rep2', permission: 'VIEW' }] },
  { key: 'deal-08', title: 'Meridian robotics maintenance', companyKey: 'meridian-industrial', ownerKey: 'rep2', stage: 'QUALIFIED', value: '117000.00', expectedCloseOffsetDays: 46, collaborators: [{ repKey: 'rep3', permission: 'EDIT' }] },
  { key: 'deal-09', title: 'Silverline client onboarding', companyKey: 'silverline-financial', ownerKey: 'rep2', stage: 'QUALIFIED', value: '83000.00', expectedCloseOffsetDays: 19 },
  { key: 'deal-10', title: 'Vireo fleet visibility upgrade', companyKey: 'vireo-mobility', ownerKey: 'rep3', stage: 'QUALIFIED', value: '90500.00', expectedCloseOffsetDays: 33, collaborators: [{ repKey: 'rep1', permission: 'VIEW' }] },
  { key: 'deal-11', title: 'ClearSpring reconciliation workflow', companyKey: 'clearspring-payments', ownerKey: 'rep3', stage: 'QUALIFIED', value: '61000.00', expectedCloseOffsetDays: 62 },
  { key: 'deal-12', title: 'Harborview telehealth expansion', companyKey: 'harborview-diagnostics', ownerKey: 'rep1', stage: 'PROPOSAL', value: '132000.00', expectedCloseOffsetDays: 21, note: 'Clinical operations requested a phased rollout and a security review.' },
  { key: 'deal-13', title: 'Cobalt inventory optimization', companyKey: 'cobalt-retail', ownerKey: 'rep2', stage: 'PROPOSAL', value: '88500.00', expectedCloseOffsetDays: 42, collaborators: [{ repKey: 'rep1', permission: 'EDIT' }, { repKey: 'rep3', permission: 'VIEW' }] },
  { key: 'deal-14', title: 'Silverline portfolio reporting', companyKey: 'silverline-financial', ownerKey: 'rep2', stage: 'PROPOSAL', value: '154000.00', expectedCloseOffsetDays: 26 },
  { key: 'deal-15', title: 'Sunward battery asset analytics', companyKey: 'sunward-renewables', ownerKey: 'rep3', stage: 'PROPOSAL', value: '176000.00', expectedCloseOffsetDays: 73 },
  { key: 'deal-16', title: 'Juniper learning portal refresh', companyKey: 'juniper-education', ownerKey: 'rep3', stage: 'PROPOSAL', value: '72000.00', expectedCloseOffsetDays: 35, collaborators: [{ repKey: 'rep2', permission: 'EDIT' }] },
  { key: 'deal-17', title: 'Summit district analytics contract', companyKey: 'summit-learning', ownerKey: 'rep1', stage: 'NEGOTIATION', value: '210000.00', expectedCloseOffsetDays: 20, collaborators: [{ repKey: 'rep2', permission: 'VIEW' }, { repKey: 'rep3', permission: 'EDIT' }], note: 'The district requested a final implementation schedule.' , stagePath: ['NEW', 'QUALIFIED', 'PROPOSAL', 'NEGOTIATION', 'PROPOSAL', 'NEGOTIATION'] },
  { key: 'deal-18', title: 'Northstar regional freight visibility', companyKey: 'northstar-freight', ownerKey: 'rep2', stage: 'NEGOTIATION', value: '189000.00', expectedCloseOffsetDays: 25, collaborators: [{ repKey: 'rep1', permission: 'VIEW' }] },
  { key: 'deal-19', title: 'Vireo electric fleet conversion', companyKey: 'vireo-mobility', ownerKey: 'rep3', stage: 'NEGOTIATION', value: '244000.00', expectedCloseOffsetDays: 30, note: 'Operations confirmed the first depot for the proposed pilot.' },
  { key: 'deal-20', title: 'Verdant production line modernization', companyKey: 'verdant-precision', ownerKey: 'rep1', stage: 'NEGOTIATION', value: '198000.00', expectedCloseOffsetDays: 39 },
  { key: 'deal-21', title: 'Juniper district services agreement', companyKey: 'juniper-education', ownerKey: 'rep3', reassignedFromKey: 'rep2', stage: 'NEGOTIATION', value: '116000.00', expectedCloseOffsetDays: 44, collaborators: [{ repKey: 'rep1', permission: 'EDIT' }] },
  { key: 'deal-22', title: 'Aster annual cloud subscription', companyKey: 'aster-cloud', ownerKey: 'rep1', stage: 'WON', value: '98000.00', expectedCloseOffsetDays: -2, closedDaysAgo: 0 },
  { key: 'deal-23', title: 'Meridian robotics expansion', companyKey: 'meridian-industrial', ownerKey: 'rep2', stage: 'WON', value: '165000.00', expectedCloseOffsetDays: -2, closedDaysAgo: 0, collaborators: [{ repKey: 'rep3', permission: 'VIEW' }] },
  { key: 'deal-24', title: 'Sunward community storage portfolio', companyKey: 'sunward-renewables', ownerKey: 'rep3', stage: 'WON', value: '320000.00', expectedCloseOffsetDays: -10, closedDaysAgo: 8, collaborators: [{ repKey: 'rep1', permission: 'EDIT' }, { repKey: 'rep2', permission: 'VIEW' }] },
  { key: 'deal-25', title: 'Cobalt omnichannel inventory program', companyKey: 'cobalt-retail', ownerKey: 'rep2', stage: 'WON', value: '143000.00', expectedCloseOffsetDays: -17, closedDaysAgo: 15 },
  { key: 'deal-26', title: 'ClearSpring settlement modernization', companyKey: 'clearspring-payments', ownerKey: 'rep3', stage: 'WON', value: '207500.00', expectedCloseOffsetDays: -24, closedDaysAgo: 22 },
  { key: 'deal-27', title: 'Harborview claims workflow pilot', companyKey: 'harborview-diagnostics', ownerKey: 'rep1', stage: 'LOST', value: '59000.00', expectedCloseOffsetDays: -2, closedDaysAgo: 0 },
  { key: 'deal-28', title: 'Northstar cross-border pilot', companyKey: 'northstar-freight', ownerKey: 'rep2', stage: 'LOST', value: '112000.00', expectedCloseOffsetDays: -16, closedDaysAgo: 14, collaborators: [{ repKey: 'rep3', permission: 'VIEW' }] },
  { key: 'deal-29', title: 'Vireo last-mile delivery trial', companyKey: 'vireo-mobility', ownerKey: 'rep3', stage: 'LOST', value: '73500.00', expectedCloseOffsetDays: -37, closedDaysAgo: 35 },
]

const DEMO_COMPANY_COLLABORATORS: readonly DemoCompanyCollaboratorSpec[] = [
  { companyKey: 'aster-cloud', repKey: 'rep2', permission: 'VIEW' },
  { companyKey: 'meridian-industrial', repKey: 'rep3', permission: 'EDIT' },
  { companyKey: 'sunward-renewables', repKey: 'rep1', permission: 'VIEW' },
]

const STANDARD_STAGE_PATHS: Record<DealStage, readonly DealStage[]> = {
  NEW: ['NEW'],
  QUALIFIED: ['NEW', 'QUALIFIED'],
  PROPOSAL: ['NEW', 'QUALIFIED', 'PROPOSAL'],
  NEGOTIATION: ['NEW', 'QUALIFIED', 'PROPOSAL', 'NEGOTIATION'],
  WON: ['NEW', 'QUALIFIED', 'PROPOSAL', 'NEGOTIATION', 'WON'],
  LOST: ['NEW', 'QUALIFIED', 'PROPOSAL', 'NEGOTIATION', 'LOST'],
}

function createCounts(): SeedCounts {
  return {
    users: { created: 0, existing: 0 },
    companies: { created: 0, existing: 0 },
    deals: { created: 0, existing: 0 },
    companyCollaborators: { created: 0, existing: 0 },
    dealCollaborators: { created: 0, existing: 0 },
    activities: { created: 0, existing: 0 },
  }
}

function stableObjectId(kind: string, key: string): Types.ObjectId {
  const digest = createHash('sha256')
    .update(`busy-infotech-sales-crm-demo-v2:${kind}:${key}`)
    .digest('hex')
  return new Types.ObjectId(digest.slice(0, 24))
}

function utcDayOffset(offsetDays: number, now: Date): Date {
  const day = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 12),
  )
  day.setUTCDate(day.getUTCDate() + offsetDays)
  return day
}

function assertDemoDatabaseUri(uri: string): void {
  const schemeMatch = /^mongodb(?:\+srv)?:\/\/([^?]+)/.exec(uri)
  const authorityAndPath = schemeMatch?.[1] ?? ''
  const slashIndex = authorityAndPath.indexOf('/')
  const databaseName =
    slashIndex === -1 ? '' : authorityAndPath.slice(slashIndex + 1).replace(/\/+$/, '')

  if (databaseName !== DEMO_DATABASE_NAME) {
    throw new DemoSeedError(
      'Refusing to seed: MONGODB_URI must explicitly select the sales_crm_demo_v2 database.',
    )
  }
}

function getMongoUri(): string {
  const uri = process.env.MONGODB_URI
  if (!uri || !/^mongodb(?:\+srv)?:\/\//.test(uri)) {
    throw new DemoSeedError('MONGODB_URI must be set to a MongoDB URI for sales_crm_demo_v2.')
  }
  assertDemoDatabaseUri(uri)
  return uri
}

function getUserId(userKey: DemoUserKey): Types.ObjectId {
  return stableObjectId('user', userKey)
}

function getCompanyId(companyKey: string): Types.ObjectId {
  return stableObjectId('company', companyKey)
}

function getDealId(dealKey: string): Types.ObjectId {
  return stableObjectId('deal', dealKey)
}

function sameOptionalId(
  actual: Types.ObjectId | null | undefined,
  expected: Types.ObjectId | null,
): boolean {
  if (expected === null) return actual === null || actual === undefined
  return actual instanceof Types.ObjectId && actual.equals(expected)
}

async function ensureUser(
  spec: DemoUserSpec,
  session: mongoose.ClientSession,
  counts: SeedCounts,
): Promise<Types.ObjectId> {
  const id = getUserId(spec.key)
  const existingByEmail = await User.findOne({ email: spec.email })
    .select('+passwordHash')
    .session(session)

  if (existingByEmail) {
    const passwordMatches = await bcrypt.compare(spec.password, existingByEmail.passwordHash)
    if (
      !existingByEmail._id.equals(id) ||
      existingByEmail.name !== spec.name ||
      existingByEmail.role !== spec.role ||
      !passwordMatches
    ) {
      throw new DemoSeedError(
        `Existing account ${spec.email} conflicts with the dedicated demo account. No account was changed.`,
      )
    }
    counts.users.existing += 1
    return existingByEmail._id
  }

  if (await User.exists({ _id: id }).session(session)) {
    throw new DemoSeedError('A deterministic demo user ID is already in use. No account was changed.')
  }

  const [user] = await User.create(
    [
      {
        _id: id,
        name: spec.name,
        email: spec.email,
        passwordHash: await hashPassword(spec.password),
        role: spec.role,
      },
    ],
    { session },
  )
  counts.users.created += 1
  return user._id
}

async function ensureCompany(
  spec: DemoCompanySpec,
  ownerId: Types.ObjectId,
  session: mongoose.ClientSession,
  counts: SeedCounts,
): Promise<Types.ObjectId> {
  const id = getCompanyId(spec.key)
  const existing = await Company.findById(id).session(session)
  if (existing) {
    if (
      existing.name !== spec.name ||
      existing.industry !== spec.industry ||
      existing.website !== spec.website
    ) {
      throw new DemoSeedError(
        `Existing demo company ${spec.name} conflicts with the seed definition. No company was changed.`,
      )
    }
    counts.companies.existing += 1
    return existing._id
  }

  const referenced = await Deal.exists({ company: id }).session(session)
  if (referenced) {
    throw new DemoSeedError('A demo company is missing while related deals still exist. No records were changed.')
  }

  const [company] = await Company.create(
    [
      {
        _id: id,
        name: spec.name,
        industry: spec.industry,
        website: spec.website,
        ownerSalesRep: ownerId,
      },
    ],
    { session },
  )
  counts.companies.created += 1
  return company._id
}

function buildActivitySpecs(
  spec: DemoDealSpec,
  dealId: Types.ObjectId,
  ownerId: Types.ObjectId,
  users: ReadonlyMap<DemoUserKey, Types.ObjectId>,
  now: Date,
  dealIndex: number,
): ActivitySpec[] {
  const stagePath = spec.stagePath ?? STANDARD_STAGE_PATHS[spec.stage]
  if (stagePath[stagePath.length - 1] !== spec.stage) {
    throw new DemoSeedError(`The configured stage history for ${spec.key} does not match its current stage.`)
  }
  if (spec.stage === 'WON' || spec.stage === 'LOST') {
    if (stagePath[stagePath.length - 2] !== 'NEGOTIATION') {
      throw new DemoSeedError(`The configured closed stage history for ${spec.key} is invalid.`)
    }
  }

  const transitionCount = stagePath.length - 1
  const finalEventAt =
    spec.closedDaysAgo === undefined
      ? new Date(now.getTime() - 2 * DAY_MILLISECONDS)
      : new Date(now.getTime() - spec.closedDaysAgo * DAY_MILLISECONDS)
  const dealCreatedAt = new Date(
    finalEventAt.getTime() -
      (transitionCount > 0 ? transitionCount * 5 + 2 : 35 + dealIndex) *
        DAY_MILLISECONDS,
  )
  const initialOwnerId = spec.reassignedFromKey
    ? users.get(spec.reassignedFromKey)
    : ownerId
  if (!initialOwnerId) {
    throw new DemoSeedError(`Missing initial owner for ${spec.key}.`)
  }

  const activities: ActivitySpec[] = [
    {
      key: 'created',
      dealId,
      actorId: spec.reassignedFromKey ? users.get('manager')! : initialOwnerId,
      type: 'DEAL_CREATED',
      fromStage: null,
      toStage: 'NEW',
      reason: null,
      note: null,
      previousOwnerId: null,
      newOwnerId: initialOwnerId,
      createdAt: dealCreatedAt,
    },
  ]

  if (spec.reassignedFromKey) {
    activities.push({
      key: 'owner-reassigned',
      dealId,
      actorId: users.get('manager')!,
      type: 'OWNER_REASSIGNED',
      fromStage: null,
      toStage: null,
      reason: null,
      note: null,
      previousOwnerId: initialOwnerId,
      newOwnerId: ownerId,
      createdAt: new Date(dealCreatedAt.getTime() + DAY_MILLISECONDS),
    })
  }

  for (let index = 1; index < stagePath.length; index += 1) {
    const fromStage = stagePath[index - 1]
    const toStage = stagePath[index]
    const backward = DEAL_STAGES.indexOf(toStage) < DEAL_STAGES.indexOf(fromStage)
    activities.push({
      key: `stage-${index}`,
      dealId,
      actorId: ownerId,
      type: backward ? 'STAGE_MOVED_BACK' : 'STAGE_CHANGED',
      fromStage,
      toStage,
      reason: backward ? 'Revised the proposal scope after client feedback.' : null,
      note: null,
      previousOwnerId: null,
      newOwnerId: null,
      createdAt: new Date(
        finalEventAt.getTime() - (transitionCount - index) * 5 * DAY_MILLISECONDS,
      ),
    })
  }

  if (spec.note) {
    activities.push({
      key: 'note',
      dealId,
      actorId: ownerId,
      type: 'NOTE_ADDED',
      fromStage: null,
      toStage: null,
      reason: null,
      note: spec.note,
      previousOwnerId: null,
      newOwnerId: null,
      createdAt: new Date(finalEventAt.getTime() + 60 * 60 * 1000),
    })
  }

  return activities
}

async function ensureDeal(
  spec: DemoDealSpec,
  ownerId: Types.ObjectId,
  companyId: Types.ObjectId,
  session: mongoose.ClientSession,
  counts: SeedCounts,
  now: Date,
  dealIndex: number,
): Promise<EnsuredDeal> {
  const id = getDealId(spec.key)
  const existing = await Deal.findById(id).session(session)
  if (existing) {
    if (existing.title !== spec.title || !existing.company.equals(companyId)) {
      throw new DemoSeedError(
        `Existing demo deal ${spec.title} conflicts with the seed definition. No deal was changed.`,
      )
    }
    counts.deals.existing += 1
    return { id: existing._id, ownerId: existing.ownerSalesRep, created: false }
  }

  if (await DealActivity.exists({ deal: id }).session(session)) {
    throw new DemoSeedError('A demo deal is missing while its immutable history still exists. No records were changed.')
  }

  const closed = spec.stage === 'WON' || spec.stage === 'LOST'
  const expectedCloseOffset = closed
    ? -(Math.max(1, (spec.closedDaysAgo ?? 0) + 2))
    : spec.expectedCloseOffsetDays
  const expectedCloseDate = utcDayOffset(expectedCloseOffset, now)
  const stagePath = spec.stagePath ?? STANDARD_STAGE_PATHS[spec.stage]
  const transitionCount = stagePath.length - 1
  const finalEventAt =
    spec.closedDaysAgo === undefined
      ? new Date(now.getTime() - 2 * DAY_MILLISECONDS)
      : new Date(now.getTime() - spec.closedDaysAgo * DAY_MILLISECONDS)
  const createdAt = new Date(
    finalEventAt.getTime() -
      (transitionCount > 0 ? transitionCount * 5 + 2 : 35 + dealIndex) *
        DAY_MILLISECONDS,
  )

  const [deal] = await Deal.create(
    [
      {
        _id: id,
        title: spec.title,
        value: Types.Decimal128.fromString(spec.value),
        expectedCloseDate,
        ownerSalesRep: ownerId,
        company: companyId,
        stage: spec.stage,
        stageBeforeClosure: closed ? 'NEGOTIATION' : null,
        createdAt,
        updatedAt: transitionCount > 0 ? finalEventAt : createdAt,
      },
    ],
    { session },
  )
  counts.deals.created += 1
  return { id: deal._id, ownerId: deal.ownerSalesRep, created: true }
}

function activityMatches(
  existing: {
    deal: Types.ObjectId
    actor: Types.ObjectId
    type: DealActivityType
    fromStage: DealStage | null
    toStage: DealStage | null
    reason: string | null
    note: string | null
    previousOwner: Types.ObjectId | null
    newOwner: Types.ObjectId | null
  },
  expected: ActivitySpec,
): boolean {
  return (
    existing.deal.equals(expected.dealId) &&
    existing.actor.equals(expected.actorId) &&
    existing.type === expected.type &&
    existing.fromStage === expected.fromStage &&
    existing.toStage === expected.toStage &&
    existing.reason === expected.reason &&
    existing.note === expected.note &&
    sameOptionalId(existing.previousOwner, expected.previousOwnerId) &&
    sameOptionalId(existing.newOwner, expected.newOwnerId)
  )
}

async function ensureActivity(
  spec: ActivitySpec,
  allowCreate: boolean,
  session: mongoose.ClientSession,
  counts: SeedCounts,
): Promise<void> {
  const id = stableObjectId('activity', `${spec.dealId.toString()}:${spec.key}`)
  const existing = await DealActivity.findById(id).session(session)
  if (existing) {
    if (!activityMatches(existing, spec)) {
      throw new DemoSeedError('An existing immutable demo activity conflicts with the seed definition.')
    }
    counts.activities.existing += 1
    return
  }

  if (!allowCreate) {
    throw new DemoSeedError(
      'An existing demo Deal is missing expected immutable history. No records were changed.',
    )
  }

  await DealActivity.create(
    [
      {
        _id: id,
        deal: spec.dealId,
        actor: spec.actorId,
        type: spec.type,
        fromStage: spec.fromStage,
        toStage: spec.toStage,
        reason: spec.reason,
        note: spec.note,
        previousOwner: spec.previousOwnerId,
        newOwner: spec.newOwnerId,
        createdAt: spec.createdAt,
      },
    ],
    { session },
  )
  counts.activities.created += 1
}

async function ensureCompanyCollaborator(
  spec: DemoCompanyCollaboratorSpec,
  companyId: Types.ObjectId,
  repId: Types.ObjectId,
  session: mongoose.ClientSession,
  counts: SeedCounts,
): Promise<void> {
  const existing = await CompanyCollaborator.findOne({
    company: companyId,
    salesRep: repId,
  }).session(session)
  if (existing) {
    if (existing.permission !== spec.permission) {
      throw new DemoSeedError(
        'An existing demo Company collaborator conflicts with the seed definition.',
      )
    }
    counts.companyCollaborators.existing += 1
    return
  }

  await CompanyCollaborator.create(
    [{ company: companyId, salesRep: repId, permission: spec.permission }],
    { session },
  )
  counts.companyCollaborators.created += 1
}

async function ensureDealCollaborator(
  spec: DemoCollaboratorSpec,
  dealId: Types.ObjectId,
  ownerId: Types.ObjectId,
  repId: Types.ObjectId,
  session: mongoose.ClientSession,
  counts: SeedCounts,
): Promise<void> {
  if (ownerId.equals(repId)) {
    throw new DemoSeedError('A demo Deal cannot list its owner as a collaborator.')
  }

  const existing = await DealCollaborator.findOne({
    deal: dealId,
    salesRep: repId,
  }).session(session)
  if (existing) {
    if (existing.permission !== spec.permission) {
      throw new DemoSeedError(
        'An existing demo Deal collaborator conflicts with the seed definition.',
      )
    }
    counts.dealCollaborators.existing += 1
    return
  }

  await DealCollaborator.create(
    [{ deal: dealId, salesRep: repId, permission: spec.permission }],
    { session },
  )
  counts.dealCollaborators.created += 1
}

export async function runDemoSeed(): Promise<SeedCounts> {
  const mongoUri = getMongoUri()
  await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 10_000 })

  if (mongoose.connection.db?.databaseName !== DEMO_DATABASE_NAME) {
    await mongoose.disconnect()
    throw new DemoSeedError(
      'Refusing to seed: the connected MongoDB database is not exactly sales_crm_demo_v2.',
    )
  }

  const [
    companyModel,
    companyCollaboratorModel,
    dealModel,
    dealActivityModel,
    dealCollaboratorModel,
    userModel,
  ] = await Promise.all([
    import('./models/Company.ts'),
    import('./models/CompanyCollaborator.ts'),
    import('./models/Deal.ts'),
    import('./models/DealActivity.ts'),
    import('./models/DealCollaborator.ts'),
    import('./models/User.ts'),
  ])
  Company = companyModel.Company
  CompanyCollaborator = companyCollaboratorModel.CompanyCollaborator
  Deal = dealModel.Deal
  DealActivity = dealActivityModel.DealActivity
  DealCollaborator = dealCollaboratorModel.DealCollaborator
  User = userModel.User

  await Promise.all([
    User.init(),
    Company.init(),
    Deal.init(),
    DealActivity.init(),
    CompanyCollaborator.init(),
    DealCollaborator.init(),
  ])

  const session = await mongoose.startSession()
  let counts = createCounts()
  try {
    const seedNow = new Date()
    await session.withTransaction(async () => {
      counts = createCounts()
      const users = new Map<DemoUserKey, Types.ObjectId>()
      for (const spec of DEMO_USERS) {
        users.set(spec.key, await ensureUser(spec, session, counts))
      }

      const companies = new Map<string, Types.ObjectId>()
      for (const spec of DEMO_COMPANIES) {
        const ownerId = users.get(spec.ownerKey)
        if (!ownerId) throw new DemoSeedError(`Missing owner for ${spec.name}.`)
        companies.set(
          spec.key,
          await ensureCompany(spec, ownerId, session, counts),
        )
      }

      const deals = new Map<string, Types.ObjectId>()
      const dealOwners = new Map<string, Types.ObjectId>()
      for (const [index, spec] of DEMO_DEALS.entries()) {
        const ownerId = users.get(spec.ownerKey)
        const companyId = companies.get(spec.companyKey)
        if (!ownerId || !companyId) {
          throw new DemoSeedError(`Missing owner or company for ${spec.title}.`)
        }
        const ensuredDeal = await ensureDeal(
          spec,
          ownerId,
          companyId,
          session,
          counts,
          seedNow,
          index,
        )
        deals.set(spec.key, ensuredDeal.id)
        dealOwners.set(spec.key, ensuredDeal.ownerId)

        const activitySpecs = buildActivitySpecs(
          spec,
          ensuredDeal.id,
          ownerId,
          users,
          seedNow,
          index,
        )
        for (const activity of activitySpecs) {
          await ensureActivity(activity, ensuredDeal.created, session, counts)
        }
      }

      for (const spec of DEMO_COMPANY_COLLABORATORS) {
        const companyId = companies.get(spec.companyKey)
        const repId = users.get(spec.repKey)
        if (!companyId || !repId) {
          throw new DemoSeedError('A company collaborator references a missing demo record.')
        }
        await ensureCompanyCollaborator(spec, companyId, repId, session, counts)
      }

      for (const spec of DEMO_DEALS) {
        const dealId = deals.get(spec.key)
        const ownerId = dealOwners.get(spec.key)
        if (!dealId || !ownerId) {
          throw new DemoSeedError('A Deal collaborator references a missing demo record.')
        }
        for (const collaborator of spec.collaborators ?? []) {
          const repId = users.get(collaborator.repKey)
          if (!repId) {
            throw new DemoSeedError('A Deal collaborator references a missing Sales Representative.')
          }
          await ensureDealCollaborator(
            collaborator,
            dealId,
            ownerId,
            repId,
            session,
            counts,
          )
        }
      }
    })
  } finally {
    await session.endSession()
  }

  return counts
}

async function main(): Promise<void> {
  try {
    const counts = await runDemoSeed()
    console.log(`Demo seed complete in ${DEMO_DATABASE_NAME}.`)
    for (const [collection, result] of Object.entries(counts)) {
      console.log(
        `${collection}: ${result.created} created, ${result.existing} already present.`,
      )
    }
  } catch (error) {
    if (error instanceof DemoSeedError) {
      console.error(error.message)
    } else {
      console.error(
        'Demo seed failed because of a database or validation error. Connection details were not logged.',
      )
    }
    process.exitCode = 1
  } finally {
    await mongoose.disconnect().catch(() => {
      console.error('Unable to close the MongoDB demo-seed connection.')
    })
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  void main()
}
