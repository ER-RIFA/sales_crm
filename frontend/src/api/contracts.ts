export const apiBaseUrl = import.meta.env.DEV
  ? '/api'
  : (import.meta.env.VITE_API_BASE_URL || '/api')
export const SESSION_TOKEN_KEY = 'sales-crm-token'
export const OPEN_STAGES = ['NEW', 'QUALIFIED', 'PROPOSAL', 'NEGOTIATION'] as const

export type UserRole = 'MANAGER' | 'SALES_REP'
export type DealStage = (typeof OPEN_STAGES)[number]

export interface SafeUser {
  id: string
  name: string
  email: string
  role: UserRole
  createdAt: string
  updatedAt: string
}

export interface LoginResponse {
  token: string
  user: SafeUser
}

export interface RegistrationResponse {
  user: SafeUser
}

export interface CompanyRecord {
  id: string
  name: string
  industry: string
  website: string
  ownerSalesRepId: string
  archivedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface CompaniesResponse {
  companies: CompanyRecord[]
}

export interface CompanyResponse {
  company: CompanyRecord
}

export type DealRecordStage = DealStage | 'WON' | 'LOST'
export const PIPELINE_STAGES: DealRecordStage[] = [
  'NEW',
  'QUALIFIED',
  'PROPOSAL',
  'NEGOTIATION',
  'WON',
  'LOST',
]

export interface SafeDeal {
  id: string
  title: string
  value: string
  expectedCloseDate: string
  ownerSalesRepId: string
  companyId: string
  stage: DealRecordStage
  stageBeforeClosure: DealRecordStage | null
  createdAt: string
  updatedAt: string
}

export interface SafeDealListItem extends SafeDeal {
  companyName: string | null
}

export type DealSelection = Pick<SafeDealListItem, 'id' | 'ownerSalesRepId' | 'companyName'>

export const DEAL_ACTIVITY_TYPES = [
  'DEAL_CREATED',
  'STAGE_CHANGED',
  'STAGE_MOVED_BACK',
  'DEAL_REOPENED',
  'OWNER_REASSIGNED',
  'NOTE_ADDED',
] as const

export type DealActivityType = (typeof DEAL_ACTIVITY_TYPES)[number]

export interface SafeDealActivityListItem {
  id: string
  dealId: string
  actor: { id: string; name: string | null }
  type: DealActivityType
  fromStage: DealRecordStage | null
  toStage: DealRecordStage | null
  reason: string | null
  note: string | null
  previousOwnerId: string | null
  newOwnerId: string | null
  createdAt: string
  dealTitle: string
  ownerSalesRepId: string
  companyName: string | null
}

export interface DealActivityResponse {
  activities: SafeDealActivityListItem[]
  pagination: DealsPagination
}

export interface DealsPagination {
  page: number
  pageSize: number
  total: number
  totalPages: number
}

export interface PipelineColumnState {
  queryKey: string
  deals: SafeDealListItem[]
  pagination: DealsPagination | null
  loading: boolean
  error: string
}

export function createPipelineColumns(
  queryKey: string,
  loading: boolean,
  error = '',
): Record<DealRecordStage, PipelineColumnState> {
  const createColumn = (): PipelineColumnState => ({
    queryKey,
    deals: [],
    pagination: null,
    loading,
    error,
  })

  return {
    NEW: createColumn(),
    QUALIFIED: createColumn(),
    PROPOSAL: createColumn(),
    NEGOTIATION: createColumn(),
    WON: createColumn(),
    LOST: createColumn(),
  }
}

export interface DealsResponse {
  deals: SafeDealListItem[]
  pagination: DealsPagination
}

export interface BulkDealSuccess {
  dealId: string
  status: 'succeeded'
  changed: boolean
  deal: SafeDeal
}

export interface BulkDealRejection {
  dealId: string
  status: 'rejected'
  error: { statusCode: number; message: string }
}

export type BulkDealItemResult = BulkDealSuccess | BulkDealRejection

export interface BulkDealResult {
  results: BulkDealItemResult[]
  summary: { successCount: number; rejectionCount: number }
}

export interface DealResponse {
  deal: SafeDeal
}

export interface SafeDealCollaborator {
  salesRepId: string
  permission: 'VIEW' | 'EDIT'
}

export interface DealCollaboratorsResponse {
  collaborators: SafeDealCollaborator[]
}

export interface SafeCompanyCollaborator {
  salesRepId: string
  permission: 'VIEW' | 'EDIT'
}

export interface CompanyCollaboratorsResponse {
  collaborators: SafeCompanyCollaborator[]
}

export interface DealCollaboratorResponse {
  collaborator: SafeDealCollaborator
}

export type DealCollaboratorsState =
  | { dealId: string; ownerSalesRepId: string; status: 'loading' }
  | {
      dealId: string
      ownerSalesRepId: string
      status: 'loaded'
      collaborators: SafeDealCollaborator[]
    }
  | {
      dealId: string
      ownerSalesRepId: string
      status: 'error'
      message: string
    }

export type DealCollaboratorOptionsState =
  | { dealId: string; ownerSalesRepId: string; status: 'loading' }
  | {
      dealId: string
      ownerSalesRepId: string
      status: 'loaded'
      users: SalesRepOption[]
    }
  | {
      dealId: string
      ownerSalesRepId: string
      status: 'error'
      message: string
    }

export interface SalesRepOption {
  id: string
  name: string
  email: string
}

export interface SalesRepOptionsResponse {
  users: SalesRepOption[]
}

export type CompanyCreationField = 'name' | 'industry' | 'website' | 'ownerSalesRepId'
export type CompanyCreationFieldErrors = Partial<Record<CompanyCreationField, string>>
export type CompanyEditField = 'name' | 'industry' | 'website' | 'ownerSalesRepId'
export type CompanyEditFieldErrors = Partial<Record<CompanyEditField, string>>

export interface DashboardResponse {
  generatedAt: string
  timezone: 'UTC'
  openDeals: {
    count: number
    byStage: Array<{ stage: DealStage; count: number }>
    byOwner: Array<{
      ownerSalesRepId: string | null
      ownerName: string | null
      count: number
    }>
  }
  totalPipelineValue?: { value: string }
  weightedPipelineValue: { value: string }
  dealsWonThisMonth: number
  dealsLostThisMonth: number
  dealsWonPerWeek: Array<{ weekStart: string; count: number }>
}

export interface PastDueAlert {
  dealId: string
  title: string
  expectedCloseDate: string
  stage: DealStage
  ownerSalesRepId: string
}

export interface PastDueAlertsResponse {
  generatedAt: string
  count: number
  alerts: PastDueAlert[]
}

export interface ApiErrorDetail {
  field: string
  message: string
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'
  expectedStatus?: number
  token?: string
  body?: unknown
  signal?: AbortSignal
}

export class ApiError extends Error {
  readonly status: number
  readonly details: ApiErrorDetail[]

  constructor(
    message: string,
    status: number,
    details: ApiErrorDetail[] = [],
  ) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.details = details
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

export function hasExactKeys(
  value: Record<string, unknown>,
  expectedKeys: readonly string[],
): boolean {
  const keys = Object.keys(value)
  return (
    keys.length === expectedKeys.length &&
    expectedKeys.every((key) => Object.prototype.hasOwnProperty.call(value, key))
  )
}

export function isUnknownArray(value: unknown): value is unknown[] {
  return Array.isArray(value)
}

export function isDealStage(value: unknown): value is DealStage {
  return OPEN_STAGES.some((stage) => stage === value)
}

export function isSafeUser(value: unknown): value is SafeUser {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.name === 'string' &&
    typeof value.email === 'string' &&
    (value.role === 'MANAGER' || value.role === 'SALES_REP') &&
    typeof value.createdAt === 'string' &&
    typeof value.updatedAt === 'string'
  )
}

export function isLoginResponse(value: unknown): value is LoginResponse {
  return isRecord(value) && typeof value.token === 'string' && isSafeUser(value.user)
}

export function isRegistrationResponse(value: unknown): value is RegistrationResponse {
  return isRecord(value) && isSafeUser(value.user) && value.user.role === 'SALES_REP'
}

export function isCurrentUserResponse(value: unknown): value is { user: SafeUser } {
  return isRecord(value) && isSafeUser(value.user)
}

export function isCompanyRecord(value: unknown): value is CompanyRecord {
  return (
    isRecord(value) &&
    hasExactKeys(value, [
      'id',
      'name',
      'industry',
      'website',
      'ownerSalesRepId',
      'archivedAt',
      'createdAt',
      'updatedAt',
    ]) &&
    typeof value.id === 'string' &&
    /^[\da-f]{24}$/i.test(value.id) &&
    typeof value.name === 'string' &&
    typeof value.industry === 'string' &&
    typeof value.website === 'string' &&
    typeof value.ownerSalesRepId === 'string' &&
    /^[\da-f]{24}$/i.test(value.ownerSalesRepId) &&
    (value.archivedAt === null ||
      (typeof value.archivedAt === 'string' &&
        Number.isFinite(Date.parse(value.archivedAt)))) &&
    typeof value.createdAt === 'string' &&
    Number.isFinite(Date.parse(value.createdAt)) &&
    typeof value.updatedAt === 'string' &&
    Number.isFinite(Date.parse(value.updatedAt))
  )
}

export function isCompaniesResponse(value: unknown): value is CompaniesResponse {
  return (
    isRecord(value) &&
    hasExactKeys(value, ['companies']) &&
    Array.isArray(value.companies) &&
    value.companies.every(isCompanyRecord)
  )
}

export function isCompanyResponse(value: unknown): value is CompanyResponse {
  return (
    isRecord(value) &&
    hasExactKeys(value, ['company']) &&
    isCompanyRecord(value.company)
  )
}

export function isSalesRepOption(value: unknown): value is SalesRepOption {
  return (
    isRecord(value) &&
    hasExactKeys(value, ['id', 'name', 'email']) &&
    typeof value.id === 'string' &&
    /^[\da-f]{24}$/i.test(value.id) &&
    typeof value.name === 'string' &&
    value.name.length > 0 &&
    typeof value.email === 'string' &&
    value.email.length > 0
  )
}

export function isSalesRepOptionsResponse(value: unknown): value is SalesRepOptionsResponse {
  return (
    isRecord(value) &&
    hasExactKeys(value, ['users']) &&
    Array.isArray(value.users) &&
    value.users.every(isSalesRepOption)
  )
}

export function hasUniqueSalesRepOptions(value: SalesRepOptionsResponse): boolean {
  const ids = value.users.map((user) => user.id.toLowerCase())
  return new Set(ids).size === ids.length
}

export function isDealCollaboratorOptionsResponse(
  value: unknown,
  ownerSalesRepId: string,
): value is SalesRepOptionsResponse {
  if (!isSalesRepOptionsResponse(value)) return false
  const salesRepIds = value.users.map((salesRep) => salesRep.id.toLowerCase())
  return (
    hasUniqueSalesRepOptions(value) &&
    !salesRepIds.includes(ownerSalesRepId.toLowerCase())
  )
}

export function isDealRecordStage(value: unknown): value is DealRecordStage {
  return (
    isDealStage(value) ||
    value === 'WON' ||
    value === 'LOST'
  )
}

export function isDecimalString(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^-?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value)
  )
}

export function isSafeDeal(value: unknown): value is SafeDeal {
  return (
    isRecord(value) &&
    hasExactKeys(value, [
      'id',
      'title',
      'value',
      'expectedCloseDate',
      'ownerSalesRepId',
      'companyId',
      'stage',
      'stageBeforeClosure',
      'createdAt',
      'updatedAt',
    ]) &&
    typeof value.id === 'string' &&
    /^[\da-f]{24}$/i.test(value.id) &&
    typeof value.title === 'string' &&
    value.title.length > 0 &&
    isDecimalString(value.value) &&
    typeof value.expectedCloseDate === 'string' &&
    Number.isFinite(Date.parse(value.expectedCloseDate)) &&
    typeof value.ownerSalesRepId === 'string' &&
    /^[\da-f]{24}$/i.test(value.ownerSalesRepId) &&
    typeof value.companyId === 'string' &&
    /^[\da-f]{24}$/i.test(value.companyId) &&
    isDealRecordStage(value.stage) &&
    (value.stageBeforeClosure === null ||
      isDealRecordStage(value.stageBeforeClosure)) &&
    typeof value.createdAt === 'string' &&
    Number.isFinite(Date.parse(value.createdAt)) &&
    typeof value.updatedAt === 'string' &&
    Number.isFinite(Date.parse(value.updatedAt))
  )
}

export function isSafeDealListItem(value: unknown): value is SafeDealListItem {
  return (
    isRecord(value) &&
    hasExactKeys(value, [
      'id',
      'title',
      'value',
      'expectedCloseDate',
      'ownerSalesRepId',
      'companyId',
      'stage',
      'stageBeforeClosure',
      'createdAt',
      'updatedAt',
      'companyName',
    ]) &&
    isSafeDeal({
      id: value.id,
      title: value.title,
      value: value.value,
      expectedCloseDate: value.expectedCloseDate,
      ownerSalesRepId: value.ownerSalesRepId,
      companyId: value.companyId,
      stage: value.stage,
      stageBeforeClosure: value.stageBeforeClosure,
      createdAt: value.createdAt,
      updatedAt: value.updatedAt,
    }) &&
    (typeof value.companyName === 'string' || value.companyName === null)
  )
}

export function isDealsPagination(value: unknown): value is DealsPagination {
  return (
    isRecord(value) &&
    hasExactKeys(value, ['page', 'pageSize', 'total', 'totalPages']) &&
    typeof value.page === 'number' &&
    Number.isSafeInteger(value.page) &&
    value.page > 0 &&
    typeof value.pageSize === 'number' &&
    Number.isSafeInteger(value.pageSize) &&
    value.pageSize > 0 &&
    value.pageSize <= 100 &&
    typeof value.total === 'number' &&
    Number.isSafeInteger(value.total) &&
    value.total >= 0 &&
    typeof value.totalPages === 'number' &&
    Number.isSafeInteger(value.totalPages) &&
    value.totalPages >= 0
  )
}

export function isDealsResponse(value: unknown): value is DealsResponse {
  return (
    isRecord(value) &&
    hasExactKeys(value, ['deals', 'pagination']) &&
    Array.isArray(value.deals) &&
    value.deals.every(isSafeDealListItem) &&
    isDealsPagination(value.pagination)
  )
}

export function isBulkDealResult(
  value: unknown,
  expectedDealIds: readonly string[],
): value is BulkDealResult {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ['results', 'summary']) ||
    !Array.isArray(value.results) ||
    !isRecord(value.summary) ||
    !hasExactKeys(value.summary, ['successCount', 'rejectionCount']) ||
    typeof value.summary.successCount !== 'number' ||
    !Number.isSafeInteger(value.summary.successCount) ||
    typeof value.summary.rejectionCount !== 'number' ||
    !Number.isSafeInteger(value.summary.rejectionCount)
  ) {
    return false
  }

  const expectedIds = new Set(expectedDealIds.map((dealId) => dealId.toLowerCase()))
  if (expectedIds.size !== expectedDealIds.length) return false
  const resultIds = new Set<string>()
  let successCount = 0
  let rejectionCount = 0

  for (const result of value.results) {
    if (
      !isRecord(result) ||
      typeof result.dealId !== 'string' ||
      !/^[\da-f]{24}$/i.test(result.dealId) ||
      !expectedIds.has(result.dealId.toLowerCase()) ||
      resultIds.has(result.dealId.toLowerCase())
    ) {
      return false
    }

    resultIds.add(result.dealId.toLowerCase())
    if (result.status === 'succeeded') {
      if (
        !hasExactKeys(result, ['dealId', 'status', 'changed', 'deal']) ||
        typeof result.changed !== 'boolean' ||
        !isSafeDeal(result.deal) ||
        result.deal.id.toLowerCase() !== result.dealId.toLowerCase()
      ) {
        return false
      }
      successCount += 1
    } else if (result.status === 'rejected') {
      if (
        !hasExactKeys(result, ['dealId', 'status', 'error']) ||
        !isRecord(result.error) ||
        !hasExactKeys(result.error, ['statusCode', 'message']) ||
        typeof result.error.statusCode !== 'number' ||
        !Number.isSafeInteger(result.error.statusCode) ||
        result.error.statusCode < 400 ||
        result.error.statusCode > 599 ||
        typeof result.error.message !== 'string'
      ) {
        return false
      }
      rejectionCount += 1
    } else {
      return false
    }
  }

  return (
    resultIds.size === expectedIds.size &&
    successCount === value.summary.successCount &&
    rejectionCount === value.summary.rejectionCount
  )
}

export function uniqueDealIds(dealIds: readonly string[]): string[] {
  const unique = new Map<string, string>()
  for (const dealId of dealIds) {
    unique.set(dealId.toLowerCase(), dealId)
  }
  return Array.from(unique.values())
}

export function isDealResponse(value: unknown): value is DealResponse {
  return (
    isRecord(value) &&
    hasExactKeys(value, ['deal']) &&
    isSafeDeal(value.deal)
  )
}

export function isSafeDealActivityListItem(value: unknown): value is SafeDealActivityListItem {
  return (
    isRecord(value) &&
    hasExactKeys(value, [
      'id',
      'dealId',
      'actor',
      'type',
      'fromStage',
      'toStage',
      'reason',
      'note',
      'previousOwnerId',
      'newOwnerId',
      'createdAt',
      'dealTitle',
      'ownerSalesRepId',
      'companyName',
    ]) &&
    typeof value.id === 'string' &&
    /^[\da-f]{24}$/i.test(value.id) &&
    typeof value.dealId === 'string' &&
    /^[\da-f]{24}$/i.test(value.dealId) &&
    isRecord(value.actor) &&
    hasExactKeys(value.actor, ['id', 'name']) &&
    typeof value.actor.id === 'string' &&
    /^[\da-f]{24}$/i.test(value.actor.id) &&
    (typeof value.actor.name === 'string' || value.actor.name === null) &&
    DEAL_ACTIVITY_TYPES.some((type) => type === value.type) &&
    (value.fromStage === null || isDealRecordStage(value.fromStage)) &&
    (value.toStage === null || isDealRecordStage(value.toStage)) &&
    (typeof value.reason === 'string' || value.reason === null) &&
    (typeof value.note === 'string' || value.note === null) &&
    (value.previousOwnerId === null ||
      (typeof value.previousOwnerId === 'string' &&
        /^[\da-f]{24}$/i.test(value.previousOwnerId))) &&
    (value.newOwnerId === null ||
      (typeof value.newOwnerId === 'string' &&
        /^[\da-f]{24}$/i.test(value.newOwnerId))) &&
    typeof value.createdAt === 'string' &&
    Number.isFinite(Date.parse(value.createdAt)) &&
    typeof value.dealTitle === 'string' &&
    value.dealTitle.length > 0 &&
    typeof value.ownerSalesRepId === 'string' &&
    /^[\da-f]{24}$/i.test(value.ownerSalesRepId) &&
    (typeof value.companyName === 'string' || value.companyName === null)
  )
}

export function isDealActivityResponse(value: unknown): value is DealActivityResponse {
  return (
    isRecord(value) &&
    hasExactKeys(value, ['activities', 'pagination']) &&
    Array.isArray(value.activities) &&
    value.activities.every(isSafeDealActivityListItem) &&
    isDealsPagination(value.pagination)
  )
}

export function isSafeDealCollaborator(value: unknown): value is SafeDealCollaborator {
  return (
    isRecord(value) &&
    hasExactKeys(value, ['salesRepId', 'permission']) &&
    typeof value.salesRepId === 'string' &&
    /^[\da-f]{24}$/i.test(value.salesRepId) &&
    (value.permission === 'VIEW' || value.permission === 'EDIT')
  )
}

export function isSafeCompanyCollaborator(
  value: unknown,
): value is SafeCompanyCollaborator {
  return (
    isRecord(value) &&
    hasExactKeys(value, ['salesRepId', 'permission']) &&
    typeof value.salesRepId === 'string' &&
    /^[\da-f]{24}$/i.test(value.salesRepId) &&
    (value.permission === 'VIEW' || value.permission === 'EDIT')
  )
}

export function isDealCollaboratorsResponse(
  value: unknown,
): value is DealCollaboratorsResponse {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ['collaborators']) ||
    !Array.isArray(value.collaborators) ||
    !value.collaborators.every(isSafeDealCollaborator)
  ) {
    return false
  }
  const collaboratorIds = value.collaborators.map((item) =>
    item.salesRepId.toLowerCase(),
  )
  return new Set(collaboratorIds).size === collaboratorIds.length
}

export function isCompanyCollaboratorsResponse(
  value: unknown,
): value is CompanyCollaboratorsResponse {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ['collaborators']) ||
    !Array.isArray(value.collaborators) ||
    !value.collaborators.every(isSafeCompanyCollaborator)
  ) {
    return false
  }
  const collaboratorIds = value.collaborators.map((item) =>
    item.salesRepId.toLowerCase(),
  )
  return new Set(collaboratorIds).size === collaboratorIds.length
}

export function isDealCollaboratorResponse(
  value: unknown,
): value is DealCollaboratorResponse {
  return (
    isRecord(value) &&
    hasExactKeys(value, ['collaborator']) &&
    isSafeDealCollaborator(value.collaborator)
  )
}

export function isCompanyCollaboratorOptionsResponse(
  value: unknown,
  ownerSalesRepId: string,
): value is SalesRepOptionsResponse {
  if (!isSalesRepOptionsResponse(value)) return false
  const salesRepIds = value.users.map((salesRep) => salesRep.id.toLowerCase())
  return (
    hasUniqueSalesRepOptions(value) &&
    !salesRepIds.includes(ownerSalesRepId.toLowerCase())
  )
}

export function isApiErrorDetail(value: unknown): value is ApiErrorDetail {
  return (
    isRecord(value) &&
    typeof value.field === 'string' &&
    typeof value.message === 'string'
  )
}

export function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

export function isDashboardResponse(value: unknown): value is DashboardResponse {
  if (!isRecord(value) || !isRecord(value.openDeals)) {
    return false
  }

  const openDeals = value.openDeals
  const byStage = openDeals.byStage
  const byOwner = openDeals.byOwner
  const dealsWonPerWeek = value.dealsWonPerWeek
  const totalPipelineValue = value.totalPipelineValue
  const weightedPipelineValue = value.weightedPipelineValue
  return (
    typeof value.generatedAt === 'string' &&
    value.timezone === 'UTC' &&
    isCount(openDeals.count) &&
    isUnknownArray(byStage) &&
    byStage.every(
      (row) =>
        isRecord(row) &&
        isDealStage(row.stage) &&
        isCount(row.count),
    ) &&
    isUnknownArray(byOwner) &&
    byOwner.every(
      (row) =>
        isRecord(row) &&
        (typeof row.ownerSalesRepId === 'string' || row.ownerSalesRepId === null) &&
        (typeof row.ownerName === 'string' || row.ownerName === null) &&
        isCount(row.count),
    ) &&
    isRecord(weightedPipelineValue) &&
    (totalPipelineValue === undefined || (isRecord(totalPipelineValue) && isDecimalString(totalPipelineValue.value))) && isDecimalString(weightedPipelineValue.value) &&
    isCount(value.dealsWonThisMonth) &&
    isCount(value.dealsLostThisMonth) &&
    isUnknownArray(dealsWonPerWeek) &&
    dealsWonPerWeek.length === 8 &&
    dealsWonPerWeek.every(
      (row) =>
        isRecord(row) &&
        typeof row.weekStart === 'string' &&
        isCount(row.count),
    )
  )
}

export function isPastDueAlert(value: unknown): value is PastDueAlert {
  return (
    isRecord(value) &&
    typeof value.dealId === 'string' &&
    value.dealId.length > 0 &&
    typeof value.title === 'string' &&
    typeof value.expectedCloseDate === 'string' &&
    Number.isFinite(Date.parse(value.expectedCloseDate)) &&
    isDealStage(value.stage) &&
    typeof value.ownerSalesRepId === 'string' &&
    value.ownerSalesRepId.length > 0
  )
}

export function isPastDueAlertsResponse(value: unknown): value is PastDueAlertsResponse {
  if (!isRecord(value) || !isUnknownArray(value.alerts)) {
    return false
  }

  return (
    typeof value.generatedAt === 'string' &&
    Number.isFinite(Date.parse(value.generatedAt)) &&
    isCount(value.count) &&
    value.count === value.alerts.length &&
    value.alerts.every(isPastDueAlert)
  )
}

export function formatExpectedCloseDate(value: string): string {
  return new Intl.DateTimeFormat('en-IN', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(value))
}

export function formatInrDecimal(value: string): string {
  let normalized = value
  const exponentMatch = /^(-?)(\d+(?:\.\d*)?|\.\d+)e([+-]?\d+)$/i.exec(normalized)
  if (exponentMatch) {
    const [, sign, coefficient, exponentText] = exponentMatch
    const [whole, fraction = ''] = coefficient.split('.')
    const digits = `${whole}${fraction}`
    const decimalIndex = whole.length + Number(exponentText)
    if (decimalIndex <= 0) {
      normalized = `${sign}0.${'0'.repeat(-decimalIndex)}${digits}`
    } else if (decimalIndex >= digits.length) {
      normalized = `${sign}${digits}${'0'.repeat(decimalIndex - digits.length)}`
    } else {
      normalized = `${sign}${digits.slice(0, decimalIndex)}.${digits.slice(decimalIndex)}`
    }
  }
  const sign = normalized.startsWith('-') ? '-' : ''
  const unsigned = sign ? normalized.slice(1) : normalized
  const [integerPart = '0', ...fractionParts] = unsigned.split('.')
  const fraction = fractionParts.length > 0 ? `.${fractionParts.join('.')}` : ''
  const digits = integerPart || '0'
  const lastThree = digits.slice(-3)
  const leading = digits.slice(0, -3)
  const grouped = leading
    ? `${leading.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${lastThree}`
    : lastThree
  return `₹${sign}${grouped}${fraction}`
}


export function getSafeExternalUrl(value: string): string | null {
  try {
    const url = new URL(value)
    if (
      (url.protocol !== 'http:' && url.protocol !== 'https:') ||
      url.username.length > 0 ||
      url.password.length > 0
    ) {
      return null
    }
    return url.href
  } catch {
    return null
  }
}

export function isValidCompanyWebsite(value: string): boolean {
  try {
    const url = new URL(value.trim())
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

export function formatCompanyDate(value: string): string {
  return new Intl.DateTimeFormat('en-IN', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(new Date(value))
}

export function getDismissalErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    switch (error.status) {
      case 400:
        return 'This alert request was invalid. Refresh the alert list and try again.'
      case 403:
        return 'You are no longer allowed to dismiss this alert.'
      case 404:
        return 'This Deal is no longer available.'
      case 409:
        return 'This alert may have changed. The alert list will refresh.'
      default:
        return error.message
    }
  }
  return getNetworkErrorMessage(
    error,
    'Unable to dismiss this alert. Check your connection and try again.',
  )
}

export async function requestJson(path: string, options: RequestOptions = {}): Promise<unknown> {
  const headers = new Headers()
  if (options.body !== undefined) {
    headers.set('Content-Type', 'application/json')
  }
  if (options.token) {
    headers.set('Authorization', `Bearer ${options.token}`)
  }

  const response = await fetch(`${apiBaseUrl}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    signal: options.signal,
  })

  let payload: unknown = null
  try {
    payload = await response.json()
  } catch {
    payload = null
  }

  if (
    !response.ok ||
    (options.expectedStatus !== undefined &&
      response.status !== options.expectedStatus)
  ) {
    const message =
      isRecord(payload) && typeof payload.error === 'string'
        ? payload.error
        : 'The request could not be completed.'
    const details =
      isRecord(payload) && Array.isArray(payload.details)
        ? payload.details.filter(isApiErrorDetail)
        : []
    throw new ApiError(message, response.status, details)
  }

  return payload
}

export function getNetworkErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    return error.message
  }
  if (error instanceof Error && error.name !== 'TypeError') {
    return error.message
  }
  return fallback
}

export function getDealRequestErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    switch (error.status) {
      case 403:
        return 'You do not have permission to complete this Deal request.'
      case 404:
        return 'This Deal or one of its related records is no longer available.'
      case 409:
        return 'This Deal has changed. Refresh the details and try again.'
      default:
        return error.message
    }
  }
  return getNetworkErrorMessage(error, fallback)
}

export function getDealDateInputValue(value: string): string {
  const date = new Date(value)
  return Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10) : ''
}

export function toUtcDealDateTime(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return null
  }
  const date = new Date(`${value}T00:00:00.000Z`)
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    return null
  }
  return date.toISOString()
}
