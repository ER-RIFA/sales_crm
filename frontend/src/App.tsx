import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react'

const apiBaseUrl = import.meta.env.VITE_API_BASE_URL || '/api'
const SESSION_TOKEN_KEY = 'sales-crm-token'
const OPEN_STAGES = ['NEW', 'QUALIFIED', 'PROPOSAL', 'NEGOTIATION'] as const

type UserRole = 'MANAGER' | 'SALES_REP'
type DealStage = (typeof OPEN_STAGES)[number]

interface SafeUser {
  id: string
  name: string
  email: string
  role: UserRole
  createdAt: string
  updatedAt: string
}

interface LoginResponse {
  token: string
  user: SafeUser
}

interface RegistrationResponse {
  user: SafeUser
}

interface CompanyRecord {
  id: string
  name: string
  industry: string
  website: string
  ownerSalesRepId: string
  archivedAt: string | null
  createdAt: string
  updatedAt: string
}

interface CompaniesResponse {
  companies: CompanyRecord[]
}

interface CompanyResponse {
  company: CompanyRecord
}

type DealRecordStage = DealStage | 'WON' | 'LOST'
const PIPELINE_STAGES: DealRecordStage[] = [
  'NEW',
  'QUALIFIED',
  'PROPOSAL',
  'NEGOTIATION',
  'WON',
  'LOST',
]

interface SafeDeal {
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

interface SafeDealListItem extends SafeDeal {
  companyName: string | null
}

type DealSelection = Pick<SafeDealListItem, 'id' | 'ownerSalesRepId' | 'companyName'>

const DEAL_ACTIVITY_TYPES = [
  'DEAL_CREATED',
  'STAGE_CHANGED',
  'STAGE_MOVED_BACK',
  'DEAL_REOPENED',
  'OWNER_REASSIGNED',
  'NOTE_ADDED',
] as const

type DealActivityType = (typeof DEAL_ACTIVITY_TYPES)[number]

interface SafeDealActivityListItem {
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

interface DealActivityResponse {
  activities: SafeDealActivityListItem[]
  pagination: DealsPagination
}

interface DealsPagination {
  page: number
  pageSize: number
  total: number
  totalPages: number
}

interface PipelineColumnState {
  queryKey: string
  deals: SafeDealListItem[]
  pagination: DealsPagination | null
  loading: boolean
  error: string
}

function createPipelineColumns(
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

interface DealsResponse {
  deals: SafeDealListItem[]
  pagination: DealsPagination
}

interface BulkDealSuccess {
  dealId: string
  status: 'succeeded'
  changed: boolean
  deal: SafeDeal
}

interface BulkDealRejection {
  dealId: string
  status: 'rejected'
  error: { statusCode: number; message: string }
}

type BulkDealItemResult = BulkDealSuccess | BulkDealRejection

interface BulkDealResult {
  results: BulkDealItemResult[]
  summary: { successCount: number; rejectionCount: number }
}

interface DealResponse {
  deal: SafeDeal
}

interface SafeDealCollaborator {
  salesRepId: string
  permission: 'VIEW' | 'EDIT'
}

interface DealCollaboratorsResponse {
  collaborators: SafeDealCollaborator[]
}

interface SafeCompanyCollaborator {
  salesRepId: string
  permission: 'VIEW' | 'EDIT'
}

interface CompanyCollaboratorsResponse {
  collaborators: SafeCompanyCollaborator[]
}

interface DealCollaboratorResponse {
  collaborator: SafeDealCollaborator
}

type DealCollaboratorsState =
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

type DealCollaboratorOptionsState =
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

interface SalesRepOption {
  id: string
  name: string
  email: string
}

interface SalesRepOptionsResponse {
  users: SalesRepOption[]
}

type CompanyCreationField = 'name' | 'industry' | 'website' | 'ownerSalesRepId'
type CompanyCreationFieldErrors = Partial<Record<CompanyCreationField, string>>
type CompanyEditField = 'name' | 'industry' | 'website' | 'ownerSalesRepId'
type CompanyEditFieldErrors = Partial<Record<CompanyEditField, string>>

interface DashboardResponse {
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
  weightedPipelineValue: { value: string }
  dealsWonThisMonth: number
  dealsLostThisMonth: number
  dealsWonPerWeek: Array<{ weekStart: string; count: number }>
}

interface PastDueAlert {
  dealId: string
  title: string
  expectedCloseDate: string
  stage: DealStage
  ownerSalesRepId: string
}

interface PastDueAlertsResponse {
  generatedAt: string
  count: number
  alerts: PastDueAlert[]
}

interface ApiErrorDetail {
  field: string
  message: string
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'
  expectedStatus?: number
  token?: string
  body?: unknown
  signal?: AbortSignal
}

class ApiError extends Error {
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function hasExactKeys(
  value: Record<string, unknown>,
  expectedKeys: readonly string[],
): boolean {
  const keys = Object.keys(value)
  return (
    keys.length === expectedKeys.length &&
    expectedKeys.every((key) => Object.prototype.hasOwnProperty.call(value, key))
  )
}

function isUnknownArray(value: unknown): value is unknown[] {
  return Array.isArray(value)
}

function isDealStage(value: unknown): value is DealStage {
  return OPEN_STAGES.some((stage) => stage === value)
}

function isSafeUser(value: unknown): value is SafeUser {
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

function isLoginResponse(value: unknown): value is LoginResponse {
  return isRecord(value) && typeof value.token === 'string' && isSafeUser(value.user)
}

function isRegistrationResponse(value: unknown): value is RegistrationResponse {
  return isRecord(value) && isSafeUser(value.user) && value.user.role === 'SALES_REP'
}

function isCurrentUserResponse(value: unknown): value is { user: SafeUser } {
  return isRecord(value) && isSafeUser(value.user)
}

function isCompanyRecord(value: unknown): value is CompanyRecord {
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

function isCompaniesResponse(value: unknown): value is CompaniesResponse {
  return (
    isRecord(value) &&
    hasExactKeys(value, ['companies']) &&
    Array.isArray(value.companies) &&
    value.companies.every(isCompanyRecord)
  )
}

function isCompanyResponse(value: unknown): value is CompanyResponse {
  return (
    isRecord(value) &&
    hasExactKeys(value, ['company']) &&
    isCompanyRecord(value.company)
  )
}

function isSalesRepOption(value: unknown): value is SalesRepOption {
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

function isSalesRepOptionsResponse(value: unknown): value is SalesRepOptionsResponse {
  return (
    isRecord(value) &&
    hasExactKeys(value, ['users']) &&
    Array.isArray(value.users) &&
    value.users.every(isSalesRepOption)
  )
}

function hasUniqueSalesRepOptions(value: SalesRepOptionsResponse): boolean {
  const ids = value.users.map((user) => user.id.toLowerCase())
  return new Set(ids).size === ids.length
}

function isDealCollaboratorOptionsResponse(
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

function isDealRecordStage(value: unknown): value is DealRecordStage {
  return (
    isDealStage(value) ||
    value === 'WON' ||
    value === 'LOST'
  )
}

function isDecimalString(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^-?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value)
  )
}

function isSafeDeal(value: unknown): value is SafeDeal {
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

function isSafeDealListItem(value: unknown): value is SafeDealListItem {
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

function isDealsPagination(value: unknown): value is DealsPagination {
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

function isDealsResponse(value: unknown): value is DealsResponse {
  return (
    isRecord(value) &&
    hasExactKeys(value, ['deals', 'pagination']) &&
    Array.isArray(value.deals) &&
    value.deals.every(isSafeDealListItem) &&
    isDealsPagination(value.pagination)
  )
}

function isBulkDealResult(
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

function uniqueDealIds(dealIds: readonly string[]): string[] {
  const unique = new Map<string, string>()
  for (const dealId of dealIds) {
    unique.set(dealId.toLowerCase(), dealId)
  }
  return Array.from(unique.values())
}

function isDealResponse(value: unknown): value is DealResponse {
  return (
    isRecord(value) &&
    hasExactKeys(value, ['deal']) &&
    isSafeDeal(value.deal)
  )
}

function isSafeDealActivityListItem(value: unknown): value is SafeDealActivityListItem {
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

function isDealActivityResponse(value: unknown): value is DealActivityResponse {
  return (
    isRecord(value) &&
    hasExactKeys(value, ['activities', 'pagination']) &&
    Array.isArray(value.activities) &&
    value.activities.every(isSafeDealActivityListItem) &&
    isDealsPagination(value.pagination)
  )
}

function isSafeDealCollaborator(value: unknown): value is SafeDealCollaborator {
  return (
    isRecord(value) &&
    hasExactKeys(value, ['salesRepId', 'permission']) &&
    typeof value.salesRepId === 'string' &&
    /^[\da-f]{24}$/i.test(value.salesRepId) &&
    (value.permission === 'VIEW' || value.permission === 'EDIT')
  )
}

function isSafeCompanyCollaborator(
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

function isDealCollaboratorsResponse(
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

function isCompanyCollaboratorsResponse(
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

function isDealCollaboratorResponse(
  value: unknown,
): value is DealCollaboratorResponse {
  return (
    isRecord(value) &&
    hasExactKeys(value, ['collaborator']) &&
    isSafeDealCollaborator(value.collaborator)
  )
}

function isCompanyCollaboratorOptionsResponse(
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

function isApiErrorDetail(value: unknown): value is ApiErrorDetail {
  return (
    isRecord(value) &&
    typeof value.field === 'string' &&
    typeof value.message === 'string'
  )
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

function isDashboardResponse(value: unknown): value is DashboardResponse {
  if (!isRecord(value) || !isRecord(value.openDeals)) {
    return false
  }

  const openDeals = value.openDeals
  const byStage = openDeals.byStage
  const byOwner = openDeals.byOwner
  const dealsWonPerWeek = value.dealsWonPerWeek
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
    isDecimalString(weightedPipelineValue.value) &&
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

function isPastDueAlert(value: unknown): value is PastDueAlert {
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

function isPastDueAlertsResponse(value: unknown): value is PastDueAlertsResponse {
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

function formatExpectedCloseDate(value: string): string {
  return new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(value))
}

function getSafeExternalUrl(value: string): string | null {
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

function isValidCompanyWebsite(value: string): boolean {
  try {
    const url = new URL(value.trim())
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

function formatCompanyDate(value: string): string {
  return new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(value))
}

function getDismissalErrorMessage(error: unknown): string {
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

async function requestJson(path: string, options: RequestOptions = {}): Promise<unknown> {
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

function getNetworkErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    return error.message
  }
  if (error instanceof Error && error.name !== 'TypeError') {
    return error.message
  }
  return fallback
}

function getDealRequestErrorMessage(error: unknown, fallback: string): string {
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

function getDealDateInputValue(value: string): string {
  const date = new Date(value)
  return Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10) : ''
}

function toUtcDealDateTime(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return null
  }
  const date = new Date(`${value}T00:00:00.000Z`)
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    return null
  }
  return date.toISOString()
}

interface LoginScreenProps {
  sessionExpired: boolean
  onLogin: (email: string, password: string, signal: AbortSignal) => Promise<LoginResponse>
  onRegister: (
    name: string,
    email: string,
    password: string,
    signal: AbortSignal,
  ) => Promise<void>
  onAuthenticated: (result: LoginResponse) => void
}

function LoginScreen({
  sessionExpired,
  onLogin,
  onRegister,
  onAuthenticated,
}: LoginScreenProps) {
  const [screen, setScreen] = useState<'login' | 'register'>('login')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [pending, setPending] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const [errorDetails, setErrorDetails] = useState<ApiErrorDetail[]>([])
  const [successMessage, setSuccessMessage] = useState('')
  const requestController = useRef<AbortController | null>(null)
  const isRegistering = screen === 'register'

  useEffect(
    () => () => {
      requestController.current?.abort()
    },
    [],
  )

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) {
      return
    }

    if (isRegistering) {
      const emailInput = event.currentTarget.elements.namedItem('email')
      const validationDetails: ApiErrorDetail[] = []
      const normalizedName = name.trim()

      if (!normalizedName) {
        validationDetails.push({ field: 'name', message: 'Enter your full name.' })
      } else if (normalizedName.length > 100) {
        validationDetails.push({
          field: 'name',
          message: 'Your name must be no more than 100 characters.',
        })
      }

      if (!email.trim()) {
        validationDetails.push({ field: 'email', message: 'Enter your email address.' })
      } else if (
        !(emailInput instanceof HTMLInputElement) ||
        !emailInput.validity.valid
      ) {
        validationDetails.push({ field: 'email', message: 'Enter a valid email address.' })
      }

      if (password.length < 8) {
        validationDetails.push({
          field: 'password',
          message: 'Password must be at least 8 characters.',
        })
      } else if (new TextEncoder().encode(password).byteLength > 72) {
        validationDetails.push({
          field: 'password',
          message: 'Password must be no more than 72 UTF-8 bytes.',
        })
      }

      if (!confirmPassword) {
        validationDetails.push({
          field: 'confirmPassword',
          message: 'Confirm your password.',
        })
      } else if (password !== confirmPassword) {
        validationDetails.push({
          field: 'confirmPassword',
          message: 'Passwords do not match.',
        })
      }

      if (validationDetails.length > 0) {
        setErrorMessage('Please correct the following details:')
        setErrorDetails(validationDetails)
        setSuccessMessage('')
        return
      }
    }

    requestController.current?.abort()
    const controller = new AbortController()
    requestController.current = controller
    setPending(true)
    setErrorMessage('')
    setErrorDetails([])
    setSuccessMessage('')

    try {
      if (isRegistering) {
        await onRegister(name.trim(), email.trim(), password, controller.signal)
        if (controller.signal.aborted) {
          return
        }
        setPassword('')
        setConfirmPassword('')
        setScreen('login')
        setSuccessMessage('Your account has been created. You can now sign in.')
      } else {
        const result = await onLogin(email, password, controller.signal)
        if (controller.signal.aborted) {
          return
        }
        setPassword('')
        onAuthenticated(result)
      }
    } catch (error) {
      if (controller.signal.aborted) {
        return
      }
      setErrorMessage(
        getNetworkErrorMessage(
          error,
          'Unable to connect to the server. Check your connection and try again.',
        ),
      )
      if (error instanceof ApiError) {
        setErrorDetails(error.details)
      }
    } finally {
      if (!controller.signal.aborted) {
        setPending(false)
      }
    }
  }

  function switchScreen(nextScreen: 'login' | 'register') {
    if (pending) {
      return
    }
    setScreen(nextScreen)
    setPassword('')
    setConfirmPassword('')
    setErrorMessage('')
    setErrorDetails([])
    setSuccessMessage('')
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-100 px-4 py-10 text-slate-900">
      <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-7 shadow-xl shadow-slate-200/60 sm:p-9">
        <div className="mb-8 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-700 text-sm font-bold text-white">
            SC
          </div>
          <div>
            <p className="text-sm font-semibold text-slate-900">Sales CRM</p>
            <p className="text-xs text-slate-500">Sales workspace</p>
          </div>
        </div>

        <h1 className="text-2xl font-bold tracking-tight">
          {isRegistering ? 'Create your account' : 'Welcome back'}
        </h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          {isRegistering
            ? 'Sign up for a Sales Rep account to get started.'
            : 'Sign in to view your pipeline and sales activity.'}
        </p>

        {sessionExpired && (
          <div
            className="mt-6 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
            role="status"
          >
            Your session has expired. Please sign in again.
          </div>
        )}

        {successMessage && (
          <div
            className="mt-6 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
            role="status"
          >
            {successMessage}
          </div>
        )}

        {errorMessage && (
          <div
            className="mt-6 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
            role="alert"
          >
            <p>{errorMessage}</p>
            {errorDetails.length > 0 && (
              <ul className="mt-2 list-inside list-disc space-y-1">
                {errorDetails.map((detail, index) => (
                  <li key={`${detail.field}-${index}`}>
                    {detail.field ? `${detail.field}: ` : ''}
                    {detail.message}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        <form
          className="mt-7 space-y-5"
          noValidate={isRegistering}
          onSubmit={submit}
        >
          {isRegistering && (
            <div>
              <label
                className="mb-1.5 block text-sm font-medium text-slate-700"
                htmlFor="name"
              >
                Full name
              </label>
              <input
                autoComplete="name"
                className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm outline-none transition focus:border-blue-600 focus:ring-4 focus:ring-blue-100 disabled:bg-slate-100"
                disabled={pending}
                id="name"
                maxLength={100}
                name="name"
                onChange={(event) => setName(event.target.value)}
                required
                type="text"
                value={name}
              />
            </div>
          )}
          <div>
            <label className="mb-1.5 block text-sm font-medium text-slate-700" htmlFor="email">
              Email
            </label>
            <input
              autoComplete="email"
              className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm outline-none transition focus:border-blue-600 focus:ring-4 focus:ring-blue-100 disabled:bg-slate-100"
              disabled={pending}
              id="email"
              name="email"
              onChange={(event) => setEmail(event.target.value)}
              required
              type="email"
              value={email}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-sm font-medium text-slate-700" htmlFor="password">
              Password
            </label>
            <input
              autoComplete={isRegistering ? 'new-password' : 'current-password'}
              className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm outline-none transition focus:border-blue-600 focus:ring-4 focus:ring-blue-100 disabled:bg-slate-100"
              disabled={pending}
              id="password"
              name="password"
              onChange={(event) => setPassword(event.target.value)}
              required
              type="password"
              value={password}
            />
          </div>
          {isRegistering && (
            <div>
              <label
                className="mb-1.5 block text-sm font-medium text-slate-700"
                htmlFor="confirm-password"
              >
                Confirm password
              </label>
              <input
                autoComplete="new-password"
                className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm outline-none transition focus:border-blue-600 focus:ring-4 focus:ring-blue-100 disabled:bg-slate-100"
                disabled={pending}
                id="confirm-password"
                name="confirmPassword"
                onChange={(event) => setConfirmPassword(event.target.value)}
                required
                type="password"
                value={confirmPassword}
              />
            </div>
          )}
          <button
            className="inline-flex w-full items-center justify-center rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-800 focus:outline-none focus:ring-4 focus:ring-blue-200 disabled:cursor-not-allowed disabled:bg-blue-400"
            disabled={pending}
            type="submit"
          >
            {pending
              ? isRegistering
                ? 'Creating account…'
                : 'Signing in…'
              : isRegistering
                ? 'Create account'
                : 'Sign in'}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-slate-600">
          {isRegistering ? 'Already have an account? ' : "Don't have an account? "}
          <button
            className="font-semibold text-blue-700 underline underline-offset-2 hover:text-blue-800 disabled:cursor-not-allowed disabled:opacity-60"
            disabled={pending}
            onClick={() => switchScreen(isRegistering ? 'login' : 'register')}
            type="button"
          >
            {isRegistering ? 'Sign in' : 'Sign up'}
          </button>
        </p>

        <p className="mt-6 text-center text-xs text-slate-500">
          Secure access to your sales workspace
        </p>
      </section>
    </main>
  )
}

type AppModule =
  | 'dashboard'
  | 'companies'
  | 'deals'
  | 'pipeline'
  | 'collaborators'
  | 'activity'
  | 'reports'

const APP_NAVIGATION: Array<{ id: AppModule; label: string }> = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'companies', label: 'Companies' },
  { id: 'deals', label: 'Deals' },
  { id: 'pipeline', label: 'Pipeline' },
  { id: 'collaborators', label: 'Collaborators' },
  { id: 'activity', label: 'Activity' },
  { id: 'reports', label: 'Reports' },
]

function AppModuleIcon({ module }: { module: AppModule }) {
  let contents: ReactNode = null
  switch (module) {
    case 'dashboard':
      contents = (
        <>
          <rect x="3" y="3" width="8" height="8" rx="1.5" />
          <rect x="13" y="3" width="8" height="5" rx="1.5" />
          <rect x="13" y="10" width="8" height="11" rx="1.5" />
          <rect x="3" y="13" width="8" height="8" rx="1.5" />
        </>
      )
      break
    case 'companies':
      contents = (
        <>
          <path d="M3 21h18M5 21V5l7-2v18M19 21V9l-7-2" />
          <path d="M8 7h1m-1 4h1m-1 4h1m6-2h1m-1 4h1" />
        </>
      )
      break
    case 'deals':
      contents = (
        <>
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <path d="M14 2v6h6M8 13h8m-8 4h8" />
        </>
      )
      break
    case 'pipeline':
      contents = (
        <>
          <path d="M3 5h18l-7 8v5l-4 3v-8z" />
          <path d="M7 8h10m-7 3h4" />
        </>
      )
      break
    case 'collaborators':
      contents = (
        <>
          <circle cx="9" cy="8" r="3" />
          <path d="M3 20v-1a6 6 0 0 1 12 0v1zM16 5.2a3 3 0 0 1 0 5.6m2 3.2a5 5 0 0 1 3 4.6V20h-3" />
        </>
      )
      break
    case 'activity':
      contents = <path d="M3 12h4l3-8 4 16 3-8h4" />
      break
    case 'reports':
      contents = (
        <>
          <path d="M4 20V10m8 10V4m8 16v-7" />
          <path d="M2 20h20" />
        </>
      )
      break
  }

  return (
    <svg
      aria-hidden="true"
      className="h-5 w-5 shrink-0"
      fill="none"
      focusable="false"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.8"
      viewBox="0 0 24 24"
    >
      {contents}
    </svg>
  )
}

function PrimaryNavigation({
  activeModule,
  onNavigate,
}: {
  activeModule: AppModule
  onNavigate: (module: AppModule) => void
}) {
  return (
    <nav aria-label="Primary navigation" className="space-y-1">
      {APP_NAVIGATION.map((item) => {
        const isActive = activeModule === item.id
        return (
          <button
            aria-current={isActive ? 'page' : undefined}
            className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition focus:outline-none focus:ring-4 focus:ring-blue-100 ${
              isActive
                ? 'bg-blue-50 text-blue-800'
                : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            }`}
            key={item.id}
            onClick={() => onNavigate(item.id)}
            type="button"
          >
            <AppModuleIcon module={item.id} />
            <span>{item.label}</span>
          </button>
        )
      })}
    </nav>
  )
}

function ModulePlaceholder({ module }: { module: Exclude<AppModule, 'dashboard'> }) {
  const moduleInfo = APP_NAVIGATION.find((item) => item.id === module)
  const title = moduleInfo?.label ?? 'Workspace'

  return (
    <section
      aria-labelledby="module-placeholder-heading"
      className="rounded-2xl border border-slate-200 bg-white px-6 py-12 text-center shadow-sm sm:px-10"
    >
      <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-50 text-blue-700">
        <AppModuleIcon module={module} />
      </div>
      <p className="mt-6 text-sm font-semibold text-blue-700">CRM workspace</p>
      <h1
        className="mt-2 text-2xl font-bold tracking-tight text-slate-900"
        id="module-placeholder-heading"
      >
        {title}
      </h1>
      <p className="mx-auto mt-3 max-w-lg text-sm leading-6 text-slate-600">
        The {title.toLowerCase()} module is being implemented and is not functional yet.
      </p>
    </section>
  )
}

function CompanyProperties({ company }: { company: CompanyRecord }) {
  const websiteUrl = getSafeExternalUrl(company.website)
  const isArchived = company.archivedAt !== null

  return (
    <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
      <div>
        <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          Industry
        </dt>
        <dd className="mt-1 break-words text-sm text-slate-800">{company.industry}</dd>
      </div>
      <div>
        <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          Website
        </dt>
        <dd className="mt-1 break-all text-sm">
          {websiteUrl ? (
            <a
              className="text-blue-700 underline underline-offset-2 hover:text-blue-800"
              href={websiteUrl}
              rel="noopener noreferrer"
              target="_blank"
            >
              {company.website}
            </a>
          ) : (
            <span className="text-slate-800">{company.website}</span>
          )}
        </dd>
      </div>
      <div>
        <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          Owner Sales Rep ID
        </dt>
        <dd className="mt-1 break-all font-mono text-xs text-slate-800">
          {company.ownerSalesRepId}
        </dd>
      </div>
      <div>
        <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          Archive status
        </dt>
        <dd className="mt-1 flex flex-wrap items-center gap-2 text-sm text-slate-800">
          <span
            className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
              isArchived
                ? 'bg-slate-100 text-slate-700'
                : 'bg-emerald-50 text-emerald-800'
            }`}
          >
            {isArchived ? 'Archived' : 'Active'}
          </span>
          {company.archivedAt && (
            <span className="text-xs text-slate-500">
              Archived {formatCompanyDate(company.archivedAt)}
            </span>
          )}
        </dd>
      </div>
    </dl>
  )
}

type CompanyDetailState =
  | { companyId: string; status: 'loading' }
  | { companyId: string; status: 'loaded'; company: CompanyRecord }
  | { companyId: string; status: 'error'; message: string }

type CompanyArchiveAction = 'archive' | 'restore'

interface CompaniesModuleProps {
  user: SafeUser
  sessionToken: string | null
  onSessionExpired: () => void
  initialCompanyId: string | null
  onInitialCompanyHandled: () => void
}

function CompaniesModule({
  user,
  sessionToken,
  onSessionExpired,
  initialCompanyId,
  onInitialCompanyHandled,
}: CompaniesModuleProps) {
  const isManager = user.role === 'MANAGER'
  const [companies, setCompanies] = useState<CompanyRecord[] | null>(null)
  const [companiesLoading, setCompaniesLoading] = useState(true)
  const [companiesError, setCompaniesError] = useState('')
  const [listRetry, setListRetry] = useState(0)
  const [selectedCompanyId, setSelectedCompanyId] = useState<string | null>(null)
  const [companyDetail, setCompanyDetail] = useState<CompanyDetailState | null>(null)
  const [detailRetry, setDetailRetry] = useState(0)
  const [companyEditOpen, setCompanyEditOpen] = useState(false)
  const [companyEditName, setCompanyEditName] = useState('')
  const [companyEditIndustry, setCompanyEditIndustry] = useState('')
  const [companyEditWebsite, setCompanyEditWebsite] = useState('')
  const [companyEditOwnerSalesRepId, setCompanyEditOwnerSalesRepId] = useState('')
  const [companyEditOwnerChanged, setCompanyEditOwnerChanged] = useState(false)
  const [companyEditPending, setCompanyEditPending] = useState(false)
  const [companyEditError, setCompanyEditError] = useState('')
  const [companyEditFieldErrors, setCompanyEditFieldErrors] =
    useState<CompanyEditFieldErrors>({})
  const [companyEditSuccess, setCompanyEditSuccess] = useState('')
  const [companyArchiveConfirmation, setCompanyArchiveConfirmation] =
    useState<CompanyArchiveAction | null>(null)
  const [companyArchivePending, setCompanyArchivePending] = useState(false)
  const [companyArchiveError, setCompanyArchiveError] = useState('')
  const [companyArchiveSuccess, setCompanyArchiveSuccess] = useState('')
  const [creationOpen, setCreationOpen] = useState(false)
  const [companyName, setCompanyName] = useState('')
  const [companyIndustry, setCompanyIndustry] = useState('')
  const [companyWebsite, setCompanyWebsite] = useState('')
  const [ownerSalesRepId, setOwnerSalesRepId] = useState('')
  const [companyCreationPending, setCompanyCreationPending] = useState(false)
  const [companyCreationError, setCompanyCreationError] = useState('')
  const [companyCreationFieldErrors, setCompanyCreationFieldErrors] =
    useState<CompanyCreationFieldErrors>({})
  const [companyCreationSuccess, setCompanyCreationSuccess] = useState('')
  const [salesRepOptions, setSalesRepOptions] = useState<SalesRepOption[] | null>(null)
  const [salesRepOptionsLoading, setSalesRepOptionsLoading] = useState(true)
  const [salesRepOptionsError, setSalesRepOptionsError] = useState('')
  const [salesRepOptionsRetry, setSalesRepOptionsRetry] = useState(0)
  const companyDetailsHeadingRef = useRef<HTMLHeadingElement | null>(null)
  const companyEditNameInputRef = useRef<HTMLInputElement | null>(null)
  const companyEditButtonRef = useRef<HTMLButtonElement | null>(null)
  const restoreCompanyEditFocusRef = useRef(false)
  const companyEditRequestControllerRef = useRef<AbortController | null>(null)
  const companyArchiveActionButtonRef = useRef<HTMLButtonElement | null>(null)
  const companyArchiveConfirmButtonRef = useRef<HTMLButtonElement | null>(null)
  const restoreCompanyArchiveFocusRef = useRef(false)
  const companyArchiveRequestControllerRef = useRef<AbortController | null>(null)
  const selectedCompanyIdRef = useRef(selectedCompanyId)
  selectedCompanyIdRef.current = selectedCompanyId
  const companySelectionButtonRefs = useRef(new Map<string, HTMLButtonElement>())
  const restoreFocusCompanyIdRef = useRef<string | null>(null)

  useEffect(() => {
    return () => {
      companyEditRequestControllerRef.current?.abort()
      companyArchiveRequestControllerRef.current?.abort()
    }
  }, [selectedCompanyId])

  useEffect(() => {
    if (companyEditOpen) {
      companyEditNameInputRef.current?.focus()
    } else if (restoreCompanyEditFocusRef.current) {
      restoreCompanyEditFocusRef.current = false
      companyEditButtonRef.current?.focus()
    }
  }, [companyEditOpen])

  useEffect(() => {
    if (companyArchiveConfirmation) {
      companyArchiveConfirmButtonRef.current?.focus()
    } else if (restoreCompanyArchiveFocusRef.current) {
      restoreCompanyArchiveFocusRef.current = false
      companyArchiveActionButtonRef.current?.focus()
    }
  }, [companyArchiveConfirmation])

  useEffect(() => {
    if (selectedCompanyId) {
      companyDetailsHeadingRef.current?.focus()
      return
    }

    const companyId = restoreFocusCompanyIdRef.current
    if (companyId) {
      restoreFocusCompanyIdRef.current = null
      companySelectionButtonRefs.current.get(companyId)?.focus()
    }
  }, [selectedCompanyId])

  useEffect(() => {
    if (!sessionToken) {
      setCompaniesLoading(false)
      setCompaniesError('Your session is unavailable. Sign in again to continue.')
      return
    }

    let active = true
    const controller = new AbortController()
    setCompaniesLoading(true)
    setCompaniesError('')

    void (async () => {
      try {
        const payload = await requestJson('/companies', {
          token: sessionToken,
          signal: controller.signal,
        })
        if (!isCompaniesResponse(payload)) {
          throw new Error('The server returned an unexpected Companies response.')
        }
        if (active) {
          setCompanies(payload.companies)
        }
      } catch (error) {
        if (!active || controller.signal.aborted) {
          return
        }
        if (error instanceof ApiError && error.status === 401) {
          onSessionExpired()
          return
        }
        setCompaniesError(
          getNetworkErrorMessage(
            error,
            'Unable to load Companies. Check your connection and try again.',
          ),
        )
      } finally {
        if (active) {
          setCompaniesLoading(false)
        }
      }
    })()

    return () => {
      active = false
      controller.abort()
    }
  }, [sessionToken, listRetry, onSessionExpired])

  useEffect(() => {
    if (!initialCompanyId) return
    selectCompany(initialCompanyId)
    onInitialCompanyHandled()
  }, [initialCompanyId, onInitialCompanyHandled])

  useEffect(() => {
    if ((!creationOpen && !companyEditOpen) || !isManager) {
      return
    }

    if (!sessionToken) {
      setSalesRepOptions(null)
      setSalesRepOptionsLoading(false)
      setSalesRepOptionsError('Your session is unavailable. Sign in again to continue.')
      return
    }

    let active = true
    const controller = new AbortController()
    setSalesRepOptions(null)
    setSalesRepOptionsLoading(true)
    setSalesRepOptionsError('')

    void (async () => {
      try {
        const payload = await requestJson('/users/sales-reps', {
          token: sessionToken,
          signal: controller.signal,
        })
        if (!isSalesRepOptionsResponse(payload)) {
          throw new Error('The server returned an unexpected Sales Rep options response.')
        }
        if (active) {
          setSalesRepOptions(payload.users)
        }
      } catch (error) {
        if (!active || controller.signal.aborted) {
          return
        }
        if (error instanceof ApiError && error.status === 401) {
          onSessionExpired()
          return
        }
        setSalesRepOptionsError(
          getNetworkErrorMessage(
            error,
            'Unable to load Sales Rep options. Check your connection and try again.',
          ),
        )
      } finally {
        if (active) {
          setSalesRepOptionsLoading(false)
        }
      }
    })()

    return () => {
      active = false
      controller.abort()
    }
  }, [
    creationOpen,
    companyEditOpen,
    isManager,
    sessionToken,
    salesRepOptionsRetry,
    onSessionExpired,
  ])

  useEffect(() => {
    if (!selectedCompanyId) {
      return
    }

    const companyId = selectedCompanyId
    let active = true
    const controller = new AbortController()
    setCompanyDetail({ companyId, status: 'loading' })

    if (!sessionToken) {
      setCompanyDetail({
        companyId,
        status: 'error',
        message: 'Your session is unavailable. Sign in again to continue.',
      })
      return () => {
        active = false
        controller.abort()
      }
    }

    void (async () => {
      try {
        const payload = await requestJson(
          `/companies/${encodeURIComponent(companyId)}`,
          { token: sessionToken, signal: controller.signal },
        )
        if (!isCompanyResponse(payload) || payload.company.id !== companyId) {
          throw new Error('The server returned an unexpected Company response.')
        }
        if (active && !controller.signal.aborted) {
          setCompanyDetail({ companyId, status: 'loaded', company: payload.company })
          setCompanies((current) =>
            current?.map((company) =>
              company.id === companyId ? payload.company : company,
            ) ?? current,
          )
        }
      } catch (error) {
        if (!active || controller.signal.aborted) {
          return
        }
        if (error instanceof ApiError && error.status === 401) {
          onSessionExpired()
          return
        }
        if (error instanceof ApiError && error.status === 404) {
          setCompanies((current) =>
            current?.filter((company) => company.id !== companyId) ?? current,
          )
        }
        setCompanyDetail({
          companyId,
          status: 'error',
          message:
            error instanceof ApiError && error.status === 404
              ? 'This Company is no longer available. It may have been archived or deleted.'
              : getNetworkErrorMessage(
                  error,
                  'Unable to load Company details. Check your connection and try again.',
                ),
        })
      }
    })()

    return () => {
      active = false
      controller.abort()
    }
  }, [sessionToken, selectedCompanyId, detailRetry, onSessionExpired])

  useEffect(() => {
    if (!selectedCompanyId) {
      return
    }

    const companyId = selectedCompanyId
    const refreshCompanyOnFocus = () => {
      if (
        companyEditOpen ||
        companyEditPending ||
        companyArchivePending ||
        companyArchiveConfirmation
      ) {
        return
      }
      setCompanyDetail({ companyId, status: 'loading' })
      setDetailRetry((attempt) => attempt + 1)
      setListRetry((attempt) => attempt + 1)
    }

    window.addEventListener('focus', refreshCompanyOnFocus)
    return () => {
      window.removeEventListener('focus', refreshCompanyOnFocus)
    }
  }, [
    selectedCompanyId,
    companyEditOpen,
    companyEditPending,
    companyArchivePending,
    companyArchiveConfirmation,
  ])

  function openCompanyCreation() {
    setCompanyName('')
    setCompanyIndustry('')
    setCompanyWebsite('')
    setOwnerSalesRepId('')
    setCompanyCreationError('')
    setCompanyCreationFieldErrors({})
    setCompanyCreationSuccess('')
    setSalesRepOptions(null)
    setSalesRepOptionsError('')
    setSalesRepOptionsLoading(isManager)
    setCreationOpen(true)
  }

  function closeCompanyCreation() {
    if (companyCreationPending) {
      return
    }
    setCreationOpen(false)
    setCompanyName('')
    setCompanyIndustry('')
    setCompanyWebsite('')
    setOwnerSalesRepId('')
    setCompanyCreationError('')
    setCompanyCreationFieldErrors({})
  }

  function clearCompanyCreationFieldError(field: CompanyCreationField) {
    setCompanyCreationFieldErrors((current) => {
      if (!current[field]) {
        return current
      }
      const next = { ...current }
      delete next[field]
      return next
    })
    setCompanyCreationError('')
  }

  async function submitCompanyCreation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (companyCreationPending) {
      return
    }

    const normalizedName = companyName.trim()
    const normalizedIndustry = companyIndustry.trim()
    const normalizedWebsite = companyWebsite.trim()
    const fieldErrors: CompanyCreationFieldErrors = {}

    if (!normalizedName) {
      fieldErrors.name = 'Enter a Company name.'
    }
    if (!normalizedIndustry) {
      fieldErrors.industry = 'Enter an industry.'
    }
    if (!normalizedWebsite || !isValidCompanyWebsite(normalizedWebsite)) {
      fieldErrors.website = 'Enter a valid website URL.'
    }
    if (
      isManager &&
      (!ownerSalesRepId ||
        !salesRepOptions?.some((salesRep) => salesRep.id === ownerSalesRepId))
    ) {
      fieldErrors.ownerSalesRepId = 'Select an available Sales Rep.'
    }

    if (Object.keys(fieldErrors).length > 0) {
      setCompanyCreationFieldErrors(fieldErrors)
      setCompanyCreationError('Please correct the highlighted fields.')
      return
    }

    if (!sessionToken) {
      onSessionExpired()
      return
    }

    setCompanyCreationPending(true)
    setCompanyCreationError('')
    setCompanyCreationFieldErrors({})

    try {
      const body = isManager
        ? {
            name: normalizedName,
            industry: normalizedIndustry,
            website: normalizedWebsite,
            ownerSalesRepId,
          }
        : {
            name: normalizedName,
            industry: normalizedIndustry,
            website: normalizedWebsite,
          }
      const payload = await requestJson('/companies', {
        method: 'POST',
        token: sessionToken,
        body,
      })
      if (!isCompanyResponse(payload)) {
        throw new Error('The server returned an unexpected Company response.')
      }

      const createdCompany = payload.company
      setCompanies((current) => [
        createdCompany,
        ...(current ?? []).filter((company) => company.id !== createdCompany.id),
      ])
      setCompanyCreationSuccess(`${createdCompany.name} was created successfully.`)
      setCreationOpen(false)
      setCompanyName('')
      setCompanyIndustry('')
      setCompanyWebsite('')
      setOwnerSalesRepId('')
      setListRetry((attempt) => attempt + 1)
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        onSessionExpired()
        return
      }

      if (error instanceof ApiError) {
        const serverFieldErrors: CompanyCreationFieldErrors = {}
        for (const detail of error.details) {
          switch (detail.field) {
            case 'name':
              serverFieldErrors.name = detail.message
              break
            case 'industry':
              serverFieldErrors.industry = detail.message
              break
            case 'website':
              serverFieldErrors.website = detail.message
              break
            case 'ownerSalesRepId':
              serverFieldErrors.ownerSalesRepId = detail.message
              break
          }
        }
        setCompanyCreationFieldErrors(serverFieldErrors)
      }
      setCompanyCreationError(
        getNetworkErrorMessage(
          error,
          'Unable to create the Company. Check your connection and try again.',
        ),
      )
    } finally {
      setCompanyCreationPending(false)
    }
  }

  function openCompanyEdit(company: CompanyRecord) {
    setCompanyEditName(company.name)
    setCompanyEditIndustry(company.industry)
    setCompanyEditWebsite(company.website)
    setCompanyEditOwnerSalesRepId(company.ownerSalesRepId)
    setCompanyEditOwnerChanged(false)
    setCompanyEditError('')
    setCompanyEditFieldErrors({})
    setCompanyEditSuccess('')
    setSalesRepOptions(null)
    setSalesRepOptionsError('')
    setSalesRepOptionsLoading(isManager)
    setCompanyEditOpen(true)
  }

  function closeCompanyEdit() {
    if (companyEditPending) {
      return
    }
    restoreCompanyEditFocusRef.current = true
    setCompanyEditOpen(false)
    setCompanyEditError('')
    setCompanyEditFieldErrors({})
  }

  function clearCompanyEditFieldError(field: CompanyEditField) {
    setCompanyEditFieldErrors((current) => {
      if (!current[field]) {
        return current
      }
      const next = { ...current }
      delete next[field]
      return next
    })
    setCompanyEditError('')
  }

  async function submitCompanyEdit(
    event: FormEvent<HTMLFormElement>,
    company: CompanyRecord,
  ) {
    event.preventDefault()
    if (companyEditPending) {
      return
    }

    const normalizedName = companyEditName.trim()
    const normalizedIndustry = companyEditIndustry.trim()
    const normalizedWebsite = companyEditWebsite.trim()
    const fieldErrors: CompanyEditFieldErrors = {}

    if (!normalizedName) {
      fieldErrors.name = 'Enter a Company name.'
    }
    if (!normalizedIndustry) {
      fieldErrors.industry = 'Enter an industry.'
    }
    if (!normalizedWebsite || !isValidCompanyWebsite(normalizedWebsite)) {
      fieldErrors.website = 'Enter a valid website URL.'
    }
    if (
      isManager &&
      companyEditOwnerChanged &&
      (!companyEditOwnerSalesRepId ||
        !salesRepOptions?.some(
          (salesRep) => salesRep.id === companyEditOwnerSalesRepId,
        ))
    ) {
      fieldErrors.ownerSalesRepId = 'Select an available Sales Rep.'
    }

    if (Object.keys(fieldErrors).length > 0) {
      setCompanyEditFieldErrors(fieldErrors)
      setCompanyEditError('Please correct the highlighted fields.')
      return
    }

    if (!sessionToken) {
      onSessionExpired()
      return
    }

    const companyId = company.id
    const controller = new AbortController()
    companyEditRequestControllerRef.current = controller
    setCompanyEditPending(true)
    setCompanyEditError('')
    setCompanyEditFieldErrors({})

    try {
      const body = {
        name: normalizedName,
        industry: normalizedIndustry,
        website: normalizedWebsite,
        ...(isManager && companyEditOwnerChanged
          ? { ownerSalesRepId: companyEditOwnerSalesRepId }
          : {}),
      }
      const payload = await requestJson(
        `/companies/${encodeURIComponent(companyId)}`,
        {
          method: 'PATCH',
          token: sessionToken,
          body,
          signal: controller.signal,
        },
      )
      if (!isCompanyResponse(payload) || payload.company.id !== companyId) {
        throw new Error('The server returned an unexpected Company response.')
      }
      if (
        controller.signal.aborted ||
        selectedCompanyIdRef.current !== companyId
      ) {
        return
      }

      const updatedCompany = payload.company
      setCompanyDetail({ companyId, status: 'loaded', company: updatedCompany })
      setCompanies((current) => [
        updatedCompany,
        ...(current ?? []).filter((item) => item.id !== updatedCompany.id),
      ])
      setCompanyEditSuccess(`${updatedCompany.name} was updated successfully.`)
      restoreCompanyEditFocusRef.current = true
      setCompanyEditOpen(false)
    } catch (error) {
      if (
        controller.signal.aborted ||
        selectedCompanyIdRef.current !== companyId
      ) {
        return
      }
      if (error instanceof ApiError && error.status === 401) {
        onSessionExpired()
        return
      }
      if (error instanceof ApiError) {
        const serverFieldErrors: CompanyEditFieldErrors = {}
        for (const detail of error.details) {
          switch (detail.field) {
            case 'name':
              serverFieldErrors.name = detail.message
              break
            case 'industry':
              serverFieldErrors.industry = detail.message
              break
            case 'website':
              serverFieldErrors.website = detail.message
              break
            case 'ownerSalesRepId':
              serverFieldErrors.ownerSalesRepId = detail.message
              break
          }
        }
        setCompanyEditFieldErrors(serverFieldErrors)
        if (error.status === 403) {
          setCompanyEditError('You do not have permission to edit this Company.')
          return
        }
        if (error.status === 404) {
          setCompanyEditError('This Company is no longer available.')
          return
        }
      }
      setCompanyEditError(
        getNetworkErrorMessage(
          error,
          'Unable to update the Company. Check your connection and try again.',
        ),
      )
    } finally {
      if (
        !controller.signal.aborted &&
        selectedCompanyIdRef.current === companyId &&
        companyEditRequestControllerRef.current === controller
      ) {
        companyEditRequestControllerRef.current = null
        setCompanyEditPending(false)
      }
    }
  }

  function openCompanyArchiveConfirmation(action: CompanyArchiveAction) {
    setCompanyArchiveError('')
    setCompanyArchiveSuccess('')
    setCompanyArchiveConfirmation(action)
  }

  function closeCompanyArchiveConfirmation() {
    if (companyArchivePending) {
      return
    }
    restoreCompanyArchiveFocusRef.current = true
    setCompanyArchiveConfirmation(null)
    setCompanyArchiveError('')
  }

  async function submitCompanyArchiveAction(
    action: CompanyArchiveAction,
    company: CompanyRecord,
  ) {
    if (
      companyArchivePending ||
      companyArchiveRequestControllerRef.current ||
      !isManager
    ) {
      return
    }
    if (!sessionToken) {
      onSessionExpired()
      return
    }

    const companyId = company.id
    const controller = new AbortController()
    companyArchiveRequestControllerRef.current = controller
    setCompanyArchivePending(true)
    setCompanyArchiveError('')

    try {
      const payload = await requestJson(
        `/companies/${encodeURIComponent(companyId)}/${action}`,
        {
          method: 'POST',
          expectedStatus: 200,
          token: sessionToken,
          signal: controller.signal,
        },
      )
      if (
        !isCompanyResponse(payload) ||
        payload.company.id !== companyId ||
        (action === 'archive'
          ? payload.company.archivedAt === null
          : payload.company.archivedAt !== null)
      ) {
        throw new Error('The server returned an unexpected Company response.')
      }
      if (
        controller.signal.aborted ||
        selectedCompanyIdRef.current !== companyId
      ) {
        return
      }

      const updatedCompany = payload.company
      setCompanyDetail({ companyId, status: 'loaded', company: updatedCompany })
      setCompanies((current) => [
        updatedCompany,
        ...(current ?? []).filter((item) => item.id !== updatedCompany.id),
      ])
      setCompanyArchiveSuccess(
        `${updatedCompany.name} was ${action === 'archive' ? 'archived' : 'restored'} successfully.`,
      )
      restoreCompanyArchiveFocusRef.current = true
      setCompanyArchiveConfirmation(null)
    } catch (error) {
      if (
        controller.signal.aborted ||
        selectedCompanyIdRef.current !== companyId
      ) {
        return
      }
      if (error instanceof ApiError && error.status === 401) {
        onSessionExpired()
        return
      }
      if (error instanceof ApiError && error.status === 403) {
        setCompanyArchiveError(
          `You do not have permission to ${action} this Company.`,
        )
        return
      }
      if (error instanceof ApiError && error.status === 404) {
        setCompanyArchiveError('This Company is no longer available.')
        return
      }
      setCompanyArchiveError(
        getNetworkErrorMessage(
          error,
          `Unable to ${action} the Company. Check your connection and try again.`,
        ),
      )
    } finally {
      if (
        !controller.signal.aborted &&
        selectedCompanyIdRef.current === companyId &&
        companyArchiveRequestControllerRef.current === controller
      ) {
        companyArchiveRequestControllerRef.current = null
        setCompanyArchivePending(false)
      }
    }
  }

  function retryCompanies() {
    setCompaniesError('')
    setListRetry((attempt) => attempt + 1)
  }

  function retrySalesRepOptions() {
    setSalesRepOptionsError('')
    setSalesRepOptionsRetry((attempt) => attempt + 1)
  }

  function selectCompany(companyId: string) {
    companyEditRequestControllerRef.current?.abort()
    companyEditRequestControllerRef.current = null
    companyArchiveRequestControllerRef.current?.abort()
    companyArchiveRequestControllerRef.current = null
    restoreFocusCompanyIdRef.current = null
    setCompanyEditOpen(false)
    setCompanyEditPending(false)
    setCompanyArchiveConfirmation(null)
    setCompanyArchivePending(false)
    setCompanyArchiveSuccess('')
    setCompanyArchiveError('')
    setCompanyDetail({ companyId, status: 'loading' })
    setSelectedCompanyId(companyId)
  }

  function returnToCompanyList() {
    companyEditRequestControllerRef.current?.abort()
    companyEditRequestControllerRef.current = null
    companyArchiveRequestControllerRef.current?.abort()
    companyArchiveRequestControllerRef.current = null
    restoreFocusCompanyIdRef.current = selectedCompanyId
    setCompanyEditOpen(false)
    setCompanyEditPending(false)
    setCompanyArchiveConfirmation(null)
    setCompanyArchivePending(false)
    setCompanyArchiveSuccess('')
    setCompanyArchiveError('')
    setSelectedCompanyId(null)
    setCompanyDetail(null)
  }

  function retryCompanyDetails() {
    if (!selectedCompanyId) {
      return
    }
    setCompanyDetail({ companyId: selectedCompanyId, status: 'loading' })
    setDetailRetry((attempt) => attempt + 1)
  }

  if (selectedCompanyId) {
    const matchingDetail =
      companyDetail?.companyId === selectedCompanyId ? companyDetail : null

    return (
      <section aria-labelledby="company-details-heading">
        <button
          className="mb-6 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 focus:outline-none focus:ring-4 focus:ring-blue-100"
          disabled={companyArchivePending}
          onClick={returnToCompanyList}
          type="button"
        >
          <span aria-hidden="true" className="mr-2">
            ←
          </span>
          Back to Companies
        </button>

        <h1
          className="mb-6 break-words text-2xl font-bold tracking-tight text-slate-900 focus:outline-none sm:text-3xl"
          id="company-details-heading"
          ref={companyDetailsHeadingRef}
          tabIndex={-1}
        >
          {matchingDetail?.status === 'loaded'
            ? matchingDetail.company.name
            : 'Company details'}
        </h1>

        {matchingDetail?.status === 'loading' && (
          <div
            aria-live="polite"
            className="rounded-xl border border-slate-200 bg-white px-6 py-10 text-center text-sm text-slate-600 shadow-sm"
            role="status"
          >
            Loading Company details…
          </div>
        )}

        {matchingDetail?.status === 'error' && (
          <div
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
            role="alert"
          >
            <span>{matchingDetail.message}</span>
            <button
              className="rounded-md px-3 py-1.5 font-semibold underline underline-offset-2 hover:text-rose-700 focus:outline-none focus:ring-4 focus:ring-rose-200"
              onClick={retryCompanyDetails}
              type="button"
            >
              Retry
            </button>
          </div>
        )}

        {matchingDetail?.status === 'loaded' && (
          <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8">
            <div className="flex flex-wrap justify-between gap-3">
              {isManager && (
                <button
                  className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 focus:outline-none focus:ring-4 focus:ring-blue-100 disabled:cursor-not-allowed disabled:opacity-60"
                  disabled={
                    companyEditPending ||
                    companyArchivePending ||
                    companyEditOpen ||
                    companyArchiveConfirmation !== null
                  }
                  onClick={() =>
                    openCompanyArchiveConfirmation(
                      matchingDetail.company.archivedAt ? 'restore' : 'archive',
                    )
                  }
                  ref={companyArchiveActionButtonRef}
                  type="button"
                >
                  {matchingDetail.company.archivedAt
                    ? 'Restore Company'
                    : 'Archive Company'}
                </button>
              )}
              <button
                aria-expanded={companyEditOpen}
                className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 focus:outline-none focus:ring-4 focus:ring-blue-100 disabled:cursor-not-allowed disabled:opacity-60"
                disabled={
                  companyEditPending ||
                  companyArchivePending ||
                  companyArchiveConfirmation !== null
                }
                onClick={
                  companyEditOpen
                    ? closeCompanyEdit
                    : () => openCompanyEdit(matchingDetail.company)
                }
                ref={companyEditButtonRef}
                type="button"
              >
                {companyEditOpen ? 'Close edit form' : 'Edit Company'}
              </button>
            </div>

            {companyEditSuccess && (
              <p
                aria-live="polite"
                className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
                role="status"
              >
                {companyEditSuccess}
              </p>
            )}

            {companyArchiveSuccess && (
              <p
                aria-live="polite"
                className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
                role="status"
              >
                {companyArchiveSuccess}
              </p>
            )}

            {isManager && companyArchiveConfirmation && (
              <section
                aria-labelledby="company-archive-confirmation-heading"
                className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4 sm:p-6"
              >
                <h2
                  className="text-lg font-semibold text-slate-900"
                  id="company-archive-confirmation-heading"
                >
                  {companyArchiveConfirmation === 'archive'
                    ? 'Archive this Company?'
                    : 'Restore this Company?'}
                </h2>
                <p className="mt-2 text-sm leading-6 text-slate-700">
                  {companyArchiveConfirmation === 'archive'
                    ? 'Archiving hides this Company from normal Sales Rep views, but does not delete the Company or its Deals.'
                    : 'Restoring this Company makes it available again in normal Sales Rep views.'}
                </p>
                {companyArchiveError && (
                  <p
                    className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
                    role="alert"
                  >
                    {companyArchiveError}
                  </p>
                )}
                <div className="mt-5 flex flex-wrap justify-end gap-3">
                  <button
                    className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 focus:outline-none focus:ring-4 focus:ring-blue-100 disabled:cursor-not-allowed disabled:opacity-60"
                    disabled={companyArchivePending}
                    onClick={closeCompanyArchiveConfirmation}
                    type="button"
                  >
                    Cancel
                  </button>
                  <button
                    className="rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-800 focus:outline-none focus:ring-4 focus:ring-blue-200 disabled:cursor-not-allowed disabled:bg-blue-400"
                    disabled={companyArchivePending}
                    onClick={() =>
                      void submitCompanyArchiveAction(
                        companyArchiveConfirmation,
                        matchingDetail.company,
                      )
                    }
                    ref={companyArchiveConfirmButtonRef}
                    type="button"
                  >
                    {companyArchivePending
                      ? companyArchiveConfirmation === 'archive'
                        ? 'Archiving…'
                        : 'Restoring…'
                      : companyArchiveConfirmation === 'archive'
                        ? 'Confirm archive'
                        : 'Confirm restore'}
                  </button>
                </div>
              </section>
            )}

            {companyEditOpen && (
              <section
                aria-labelledby="edit-company-heading"
                className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:p-6"
              >
                <h2
                  className="text-lg font-semibold text-slate-900"
                  id="edit-company-heading"
                >
                  Edit Company
                </h2>
                <form
                  className="mt-5 space-y-5"
                  noValidate
                  onSubmit={(event) => {
                    void submitCompanyEdit(event, matchingDetail.company)
                  }}
                >
                  <div className="grid gap-5 md:grid-cols-2">
                    <div>
                      <label
                        className="block text-sm font-medium text-slate-700"
                        htmlFor="edit-company-name"
                      >
                        Company name <span aria-hidden="true">*</span>
                      </label>
                      <input
                        aria-describedby={
                          companyEditFieldErrors.name
                            ? 'edit-company-name-error'
                            : undefined
                        }
                        aria-invalid={Boolean(companyEditFieldErrors.name)}
                        autoComplete="organization"
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 shadow-sm focus:border-blue-500 focus:outline-none focus:ring-4 focus:ring-blue-100"
                        id="edit-company-name"
                        onChange={(event) => {
                          setCompanyEditName(event.target.value)
                          clearCompanyEditFieldError('name')
                        }}
                        ref={companyEditNameInputRef}
                        required
                        value={companyEditName}
                      />
                      {companyEditFieldErrors.name && (
                        <p
                          className="mt-1 text-sm text-rose-700"
                          id="edit-company-name-error"
                        >
                          {companyEditFieldErrors.name}
                        </p>
                      )}
                    </div>

                    <div>
                      <label
                        className="block text-sm font-medium text-slate-700"
                        htmlFor="edit-company-industry"
                      >
                        Industry <span aria-hidden="true">*</span>
                      </label>
                      <input
                        aria-describedby={
                          companyEditFieldErrors.industry
                            ? 'edit-company-industry-error'
                            : undefined
                        }
                        aria-invalid={Boolean(companyEditFieldErrors.industry)}
                        autoComplete="organization-title"
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 shadow-sm focus:border-blue-500 focus:outline-none focus:ring-4 focus:ring-blue-100"
                        id="edit-company-industry"
                        onChange={(event) => {
                          setCompanyEditIndustry(event.target.value)
                          clearCompanyEditFieldError('industry')
                        }}
                        required
                        value={companyEditIndustry}
                      />
                      {companyEditFieldErrors.industry && (
                        <p
                          className="mt-1 text-sm text-rose-700"
                          id="edit-company-industry-error"
                        >
                          {companyEditFieldErrors.industry}
                        </p>
                      )}
                    </div>

                    <div>
                      <label
                        className="block text-sm font-medium text-slate-700"
                        htmlFor="edit-company-website"
                      >
                        Website <span aria-hidden="true">*</span>
                      </label>
                      <input
                        aria-describedby={
                          companyEditFieldErrors.website
                            ? 'edit-company-website-error'
                            : undefined
                        }
                        aria-invalid={Boolean(companyEditFieldErrors.website)}
                        autoComplete="url"
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 shadow-sm focus:border-blue-500 focus:outline-none focus:ring-4 focus:ring-blue-100"
                        id="edit-company-website"
                        inputMode="url"
                        onChange={(event) => {
                          setCompanyEditWebsite(event.target.value)
                          clearCompanyEditFieldError('website')
                        }}
                        required
                        type="text"
                        value={companyEditWebsite}
                      />
                      {companyEditFieldErrors.website && (
                        <p
                          className="mt-1 text-sm text-rose-700"
                          id="edit-company-website-error"
                        >
                          {companyEditFieldErrors.website}
                        </p>
                      )}
                    </div>

                    {isManager && (
                      <div>
                        <label
                          className="block text-sm font-medium text-slate-700"
                          htmlFor="edit-company-owner-sales-rep"
                        >
                          Owner Sales Rep
                        </label>
                        <select
                          aria-describedby={
                            companyEditFieldErrors.ownerSalesRepId
                              ? 'edit-company-owner-sales-rep-error'
                              : undefined
                          }
                          aria-invalid={Boolean(
                            companyEditFieldErrors.ownerSalesRepId,
                          )}
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 shadow-sm focus:border-blue-500 focus:outline-none focus:ring-4 focus:ring-blue-100 disabled:cursor-not-allowed disabled:bg-slate-50"
                          disabled={
                            companyEditPending ||
                            salesRepOptionsLoading ||
                            !salesRepOptions ||
                            salesRepOptions.length === 0
                          }
                          id="edit-company-owner-sales-rep"
                          onChange={(event) => {
                            setCompanyEditOwnerSalesRepId(event.target.value)
                            setCompanyEditOwnerChanged(true)
                            clearCompanyEditFieldError('ownerSalesRepId')
                          }}
                          value={companyEditOwnerSalesRepId}
                        >
                          {!salesRepOptions?.some(
                            (salesRep) =>
                              salesRep.id === matchingDetail.company.ownerSalesRepId,
                          ) && (
                            <option value={matchingDetail.company.ownerSalesRepId}>
                              Current owner
                            </option>
                          )}
                          {salesRepOptions?.map((salesRep) => (
                            <option key={salesRep.id} value={salesRep.id}>
                              {salesRep.name} ({salesRep.email})
                            </option>
                          ))}
                        </select>
                        {salesRepOptionsLoading && (
                          <p
                            aria-live="polite"
                            className="mt-1 text-sm text-slate-500"
                            role="status"
                          >
                            Loading Sales Rep options…
                          </p>
                        )}
                        {salesRepOptionsError && (
                          <div
                            className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800"
                            role="alert"
                          >
                            <span>{salesRepOptionsError}</span>
                            <button
                              className="font-semibold underline underline-offset-2 hover:text-rose-700 focus:outline-none focus:ring-4 focus:ring-rose-200"
                              onClick={retrySalesRepOptions}
                              type="button"
                            >
                              Retry
                            </button>
                          </div>
                        )}
                        {!salesRepOptionsLoading &&
                          salesRepOptions?.length === 0 && (
                            <p
                              aria-live="polite"
                              className="mt-1 text-sm text-slate-600"
                              role="status"
                            >
                              No Sales Rep accounts are available to assign.
                            </p>
                          )}
                        {companyEditFieldErrors.ownerSalesRepId && (
                          <p
                            className="mt-1 text-sm text-rose-700"
                            id="edit-company-owner-sales-rep-error"
                          >
                            {companyEditFieldErrors.ownerSalesRepId}
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  {companyEditError && (
                    <p
                      className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
                      role="alert"
                    >
                      {companyEditError}
                    </p>
                  )}

                  <div className="flex flex-wrap justify-end gap-3">
                    <button
                      className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 focus:outline-none focus:ring-4 focus:ring-blue-100 disabled:cursor-not-allowed disabled:opacity-60"
                      disabled={companyEditPending}
                      onClick={closeCompanyEdit}
                      type="button"
                    >
                      Cancel
                    </button>
                    <button
                      className="rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-800 focus:outline-none focus:ring-4 focus:ring-blue-200 disabled:cursor-not-allowed disabled:bg-blue-400"
                      disabled={companyEditPending}
                      type="submit"
                    >
                      {companyEditPending ? 'Saving Company…' : 'Save changes'}
                    </button>
                  </div>
                </form>
              </section>
            )}

            <div className="mt-7 border-t border-slate-100 pt-6">
              <CompanyProperties company={matchingDetail.company} />
            </div>
          </article>
        )}

        {!matchingDetail && (
          <div
            aria-live="polite"
            className="rounded-xl border border-slate-200 bg-white px-6 py-10 text-center text-sm text-slate-600 shadow-sm"
            role="status"
          >
            Loading Company details…
          </div>
        )}
      </section>
    )
  }

  return (
    <section aria-labelledby="companies-heading">
      <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-blue-700">Directory</p>
          <h1
            className="mt-1 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl"
            id="companies-heading"
          >
            Companies
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            Companies available to your account.
          </p>
        </div>
        <button
          aria-expanded={creationOpen}
          className="rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-800 focus:outline-none focus:ring-4 focus:ring-blue-200 disabled:cursor-not-allowed disabled:opacity-60"
          disabled={companyCreationPending}
          onClick={creationOpen ? closeCompanyCreation : openCompanyCreation}
          type="button"
        >
          {creationOpen ? 'Close Company form' : 'Create Company'}
        </button>
      </div>

      {companyCreationSuccess && (
        <p
          aria-live="polite"
          className="mb-6 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
          role="status"
        >
          {companyCreationSuccess}
        </p>
      )}

      {creationOpen && (
        <section
          aria-labelledby="create-company-heading"
          className="mb-7 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"
        >
          <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2
                className="text-lg font-semibold text-slate-900"
                id="create-company-heading"
              >
                Create Company
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Enter the Company details below.
              </p>
            </div>
          </div>

          <form
            className="space-y-5"
            noValidate
            onSubmit={(event) => {
              void submitCompanyCreation(event)
            }}
          >
            <div className="grid gap-5 md:grid-cols-2">
              <div>
                <label
                  className="block text-sm font-medium text-slate-700"
                  htmlFor="company-name"
                >
                  Company name <span aria-hidden="true">*</span>
                </label>
                <input
                  aria-describedby={
                    companyCreationFieldErrors.name ? 'company-name-error' : undefined
                  }
                  aria-invalid={Boolean(companyCreationFieldErrors.name)}
                  autoComplete="organization"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm text-slate-900 shadow-sm focus:border-blue-500 focus:outline-none focus:ring-4 focus:ring-blue-100"
                  id="company-name"
                  onChange={(event) => {
                    setCompanyName(event.target.value)
                    clearCompanyCreationFieldError('name')
                  }}
                  required
                  value={companyName}
                />
                {companyCreationFieldErrors.name && (
                  <p
                    className="mt-1 text-sm text-rose-700"
                    id="company-name-error"
                  >
                    {companyCreationFieldErrors.name}
                  </p>
                )}
              </div>

              <div>
                <label
                  className="block text-sm font-medium text-slate-700"
                  htmlFor="company-industry"
                >
                  Industry <span aria-hidden="true">*</span>
                </label>
                <input
                  aria-describedby={
                    companyCreationFieldErrors.industry
                      ? 'company-industry-error'
                      : undefined
                  }
                  aria-invalid={Boolean(companyCreationFieldErrors.industry)}
                  autoComplete="organization-title"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm text-slate-900 shadow-sm focus:border-blue-500 focus:outline-none focus:ring-4 focus:ring-blue-100"
                  id="company-industry"
                  onChange={(event) => {
                    setCompanyIndustry(event.target.value)
                    clearCompanyCreationFieldError('industry')
                  }}
                  required
                  value={companyIndustry}
                />
                {companyCreationFieldErrors.industry && (
                  <p
                    className="mt-1 text-sm text-rose-700"
                    id="company-industry-error"
                  >
                    {companyCreationFieldErrors.industry}
                  </p>
                )}
              </div>

              <div>
                <label
                  className="block text-sm font-medium text-slate-700"
                  htmlFor="company-website"
                >
                  Website <span aria-hidden="true">*</span>
                </label>
                <input
                  aria-describedby={
                    companyCreationFieldErrors.website ? 'company-website-error' : undefined
                  }
                  aria-invalid={Boolean(companyCreationFieldErrors.website)}
                  autoComplete="url"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm text-slate-900 shadow-sm focus:border-blue-500 focus:outline-none focus:ring-4 focus:ring-blue-100"
                  id="company-website"
                  inputMode="url"
                  onChange={(event) => {
                    setCompanyWebsite(event.target.value)
                    clearCompanyCreationFieldError('website')
                  }}
                  required
                  type="text"
                  value={companyWebsite}
                />
                {companyCreationFieldErrors.website && (
                  <p
                    className="mt-1 text-sm text-rose-700"
                    id="company-website-error"
                  >
                    {companyCreationFieldErrors.website}
                  </p>
                )}
              </div>

              {isManager && (
                <div>
                  <label
                    className="block text-sm font-medium text-slate-700"
                    htmlFor="company-owner-sales-rep"
                  >
                    Owner Sales Rep <span aria-hidden="true">*</span>
                  </label>
                  <select
                    aria-describedby={
                      companyCreationFieldErrors.ownerSalesRepId
                        ? 'company-owner-sales-rep-error'
                        : undefined
                    }
                    aria-invalid={Boolean(companyCreationFieldErrors.ownerSalesRepId)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 shadow-sm focus:border-blue-500 focus:outline-none focus:ring-4 focus:ring-blue-100 disabled:cursor-not-allowed disabled:bg-slate-50"
                    disabled={
                      companyCreationPending ||
                      salesRepOptionsLoading ||
                      !salesRepOptions ||
                      salesRepOptions.length === 0
                    }
                    id="company-owner-sales-rep"
                    onChange={(event) => {
                      setOwnerSalesRepId(event.target.value)
                      clearCompanyCreationFieldError('ownerSalesRepId')
                    }}
                    required
                    value={ownerSalesRepId}
                  >
                    <option value="">Select a Sales Rep</option>
                    {salesRepOptions?.map((salesRep) => (
                      <option key={salesRep.id} value={salesRep.id}>
                        {salesRep.name} ({salesRep.email})
                      </option>
                    ))}
                  </select>
                  {salesRepOptionsLoading && (
                    <p
                      aria-live="polite"
                      className="mt-1 text-sm text-slate-500"
                      role="status"
                    >
                      Loading Sales Rep options…
                    </p>
                  )}
                  {salesRepOptionsError && (
                    <div
                      className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800"
                      role="alert"
                    >
                      <span>{salesRepOptionsError}</span>
                      <button
                        className="font-semibold underline underline-offset-2 hover:text-rose-700 focus:outline-none focus:ring-4 focus:ring-rose-200"
                        onClick={retrySalesRepOptions}
                        type="button"
                      >
                        Retry
                      </button>
                    </div>
                  )}
                  {!salesRepOptionsLoading && salesRepOptions?.length === 0 && (
                    <p
                      aria-live="polite"
                      className="mt-1 text-sm text-slate-600"
                      role="status"
                    >
                      No Sales Rep accounts are available to assign.
                    </p>
                  )}
                  {companyCreationFieldErrors.ownerSalesRepId && (
                    <p
                      className="mt-1 text-sm text-rose-700"
                      id="company-owner-sales-rep-error"
                    >
                      {companyCreationFieldErrors.ownerSalesRepId}
                    </p>
                  )}
                </div>
              )}
            </div>

            {companyCreationError && (
              <p
                className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
                role="alert"
              >
                {companyCreationError}
              </p>
            )}

            <div className="flex flex-wrap justify-end gap-3">
              <button
                className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 focus:outline-none focus:ring-4 focus:ring-blue-100 disabled:cursor-not-allowed disabled:opacity-60"
                disabled={companyCreationPending}
                onClick={closeCompanyCreation}
                type="button"
              >
                Cancel
              </button>
              <button
                className="rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-800 focus:outline-none focus:ring-4 focus:ring-blue-200 disabled:cursor-not-allowed disabled:bg-blue-400"
                disabled={
                  companyCreationPending ||
                  (isManager &&
                    (salesRepOptionsLoading ||
                      !salesRepOptions ||
                      salesRepOptions.length === 0))
                }
                type="submit"
              >
                {companyCreationPending ? 'Creating Company…' : 'Create Company'}
              </button>
            </div>
          </form>
        </section>
      )}

      {companiesLoading && companies === null && (
        <div
          aria-live="polite"
          className="rounded-xl border border-slate-200 bg-white px-6 py-10 text-center text-sm text-slate-600 shadow-sm"
          role="status"
        >
          Loading Companies…
        </div>
      )}

      {companiesLoading && companies !== null && (
        <p aria-live="polite" className="mb-4 text-sm text-slate-500" role="status">
          Refreshing Companies…
        </p>
      )}

      {companiesError && (
        <div
          className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
          role="alert"
        >
          <span>{companiesError}</span>
          <button
            className="rounded-md px-3 py-1.5 font-semibold underline underline-offset-2 hover:text-rose-700 focus:outline-none focus:ring-4 focus:ring-rose-200"
            onClick={retryCompanies}
            type="button"
          >
            Retry
          </button>
        </div>
      )}

      {!companiesLoading && companies?.length === 0 && (
        <div className="rounded-xl border border-slate-200 bg-white px-6 py-10 text-center shadow-sm">
          <h2 className="text-base font-semibold text-slate-900">No Companies available</h2>
          <p className="mt-2 text-sm text-slate-600">
            Companies visible to your account will appear here.
          </p>
        </div>
      )}

      {companies && companies.length > 0 && (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {companies.map((company) => (
            <li className="min-w-0" key={company.id}>
              <article className="h-full rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                <button
                  aria-label={`View details for ${company.name}`}
                  className="mb-5 text-left focus:outline-none focus:ring-4 focus:ring-blue-100"
                  onClick={() => selectCompany(company.id)}
                  ref={(button) => {
                    if (button) {
                      companySelectionButtonRefs.current.set(company.id, button)
                    } else {
                      companySelectionButtonRefs.current.delete(company.id)
                    }
                  }}
                  type="button"
                >
                  <span className="block break-words text-lg font-semibold text-slate-900">
                    {company.name}
                  </span>
                  <span className="mt-1 block text-xs font-semibold text-blue-700">
                    View details
                  </span>
                </button>
                <CompanyProperties company={company} />
              </article>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

interface PastDueAlertPanelProps {
  user: SafeUser
  pastDueAlerts: PastDueAlertsResponse | null
  alertsLoading: boolean
  alertsError: string
  dismissalError: string
  dismissingDealIds: ReadonlySet<string>
  isOpen: boolean
  onClose: () => void
  onRetryAlerts: () => void
  onDismissAlert: (alert: PastDueAlert) => void
}

function PastDueAlertPanel({
  user,
  pastDueAlerts,
  alertsLoading,
  alertsError,
  dismissalError,
  dismissingDealIds,
  isOpen,
  onClose,
  onRetryAlerts,
  onDismissAlert,
}: PastDueAlertPanelProps) {
  return (
    <div
      className="mx-auto max-w-7xl px-4 pt-5 sm:px-6 lg:px-8"
      hidden={!isOpen}
      id="past-due-alert-panel"
    >
      <section
        aria-labelledby="past-due-alert-heading"
        className="rounded-xl border border-amber-200 bg-white p-5 shadow-sm sm:p-6"
      >
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900" id="past-due-alert-heading">
              Past-due Deals
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Deals whose expected close date has passed.
            </p>
          </div>
          <button
            aria-label="Close past-due alerts"
            className="rounded-md px-3 py-1.5 text-sm font-semibold text-slate-600 underline underline-offset-2 hover:text-slate-900 focus:outline-none focus:ring-4 focus:ring-blue-100"
            onClick={onClose}
            type="button"
          >
            Close
          </button>
        </div>

        {dismissalError && (
          <p
            className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
            role="alert"
          >
            {dismissalError}
          </p>
        )}

        {alertsError && (
          <div
            className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
            role="alert"
          >
            <span>{alertsError}</span>
            <button
              className="rounded-md px-3 py-1.5 font-semibold text-rose-900 underline underline-offset-2 hover:text-rose-700"
              onClick={onRetryAlerts}
              type="button"
            >
              Retry alerts
            </button>
          </div>
        )}

        {alertsLoading && (
          <p aria-live="polite" className="mb-4 text-sm text-slate-500" role="status">
            {pastDueAlerts ? 'Refreshing alerts…' : 'Loading past-due alerts…'}
          </p>
        )}

        {!pastDueAlerts && !alertsError && !alertsLoading && (
          <p className="text-sm text-slate-600">Past-due alerts are not available yet.</p>
        )}

        {pastDueAlerts?.alerts.length === 0 && (
          <p className="rounded-lg bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">
            No past-due Deals.
          </p>
        )}

        {pastDueAlerts && pastDueAlerts.alerts.length > 0 && (
          <ul className="divide-y divide-slate-100">
            {pastDueAlerts.alerts.map((alert) => (
              <li
                className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                key={alert.dealId}
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-slate-800">{alert.title}</p>
                  <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-500">
                    <span>
                      Expected close:{' '}
                      <time dateTime={alert.expectedCloseDate}>
                        {formatExpectedCloseDate(alert.expectedCloseDate)} UTC
                      </time>
                    </span>
                    <span>Stage: {alert.stage}</span>
                  </div>
                </div>
                {user.id === alert.ownerSalesRepId && (
                  <button
                    aria-label={`Dismiss past-due alert for ${alert.title}`}
                    className="self-start rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 transition hover:border-slate-400 hover:bg-slate-50 focus:outline-none focus:ring-4 focus:ring-blue-100 disabled:cursor-not-allowed disabled:opacity-60 sm:self-auto"
                    disabled={dismissingDealIds.has(alert.dealId)}
                    onClick={() => onDismissAlert(alert)}
                    type="button"
                  >
                    {dismissingDealIds.has(alert.dealId) ? 'Dismissing…' : 'Dismiss'}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

type DealSortBy = 'value' | 'expectedCloseDate' | 'updatedAt'
type DealFormMode = 'create' | 'edit' | null
type DealFormField = 'title' | 'value' | 'expectedCloseDate' | 'companyId' | 'ownerSalesRepId'
type DealFormFieldErrors = Partial<Record<DealFormField, string>>

type DealDetailState =
  | { dealId: string; status: 'loading' }
  | { dealId: string; status: 'loaded'; deal: SafeDeal }
  | { dealId: string; status: 'error'; message: string }

type DealLifecycleAccessState =
  | { dealId: string; ownerSalesRepId: string; status: 'checking' }
  | { dealId: string; ownerSalesRepId: string; status: 'allowed' }
  | { dealId: string; ownerSalesRepId: string; status: 'denied' }
  | {
      dealId: string
      ownerSalesRepId: string
      status: 'error'
      message: string
    }

const DEAL_STAGE_VALUES: readonly DealRecordStage[] = [
  ...OPEN_STAGES,
  'WON',
  'LOST',
]

interface DealStageTransition {
  stage: DealRecordStage
  reasonRequired: boolean
}

const DEAL_STAGE_TRANSITIONS: Record<
  DealRecordStage,
  readonly DealStageTransition[]
> = {
  NEW: [{ stage: 'QUALIFIED', reasonRequired: false }],
  QUALIFIED: [
    { stage: 'NEW', reasonRequired: true },
    { stage: 'PROPOSAL', reasonRequired: false },
  ],
  PROPOSAL: [
    { stage: 'QUALIFIED', reasonRequired: true },
    { stage: 'NEGOTIATION', reasonRequired: false },
  ],
  NEGOTIATION: [
    { stage: 'PROPOSAL', reasonRequired: true },
    { stage: 'WON', reasonRequired: false },
    { stage: 'LOST', reasonRequired: false },
  ],
  WON: [],
  LOST: [],
}

interface DealsModuleProps {
  user: SafeUser
  sessionToken: string | null
  onSessionExpired: () => void
  view: 'deals' | 'pipeline'
  initialDeal: DealSelection | null
  onInitialDealHandled: () => void
}

function DealsModule({
  user,
  sessionToken,
  onSessionExpired,
  view,
  initialDeal,
  onInitialDealHandled,
}: DealsModuleProps) {
  const isManager = user.role === 'MANAGER'
  const [deals, setDeals] = useState<SafeDealListItem[] | null>(null)
  const [dealsQueryKey, setDealsQueryKey] = useState('')
  const [pagination, setPagination] = useState<DealsPagination | null>(null)
  const [dealsLoading, setDealsLoading] = useState(true)
  const [dealsError, setDealsError] = useState('')
  const [listRetry, setListRetry] = useState(0)
  const [pipelineRetry, setPipelineRetry] = useState(0)
  const [pipelineColumns, setPipelineColumns] = useState(() =>
    createPipelineColumns('', true),
  )
  const [searchInput, setSearchInput] = useState('')
  const [appliedSearch, setAppliedSearch] = useState('')
  const [companyFilter, setCompanyFilter] = useState('')
  const [stageFilter, setStageFilter] = useState('')
  const [ownerFilter, setOwnerFilter] = useState('')
  const [sortBy, setSortBy] = useState<DealSortBy>('updatedAt')
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc')
  const [page, setPage] = useState(1)
  const pageSize = 25
  const [bulkSelection, setBulkSelection] = useState<{
    queryKey: string
    dealIds: string[]
  }>({ queryKey: '', dealIds: [] })
  const [bulkOwnerSalesRepId, setBulkOwnerSalesRepId] = useState('')
  const [bulkStageTarget, setBulkStageTarget] = useState<DealRecordStage | ''>('')
  const [bulkActionPending, setBulkActionPending] = useState(false)
  const [bulkActionError, setBulkActionError] = useState('')
  const [bulkActionResult, setBulkActionResult] = useState<{
    queryKey: string
    result: BulkDealResult
  } | null>(null)
  const [knownOwnerIds, setKnownOwnerIds] = useState<string[]>([])
  const [selectedDealId, setSelectedDealId] = useState<string | null>(null)
  const [selectedDealOwnerId, setSelectedDealOwnerId] = useState<string | null>(null)
  const [selectedDealCompanyName, setSelectedDealCompanyName] = useState<string | null>(null)
  const [dealDetail, setDealDetail] = useState<DealDetailState | null>(null)
  const [dealLifecycleAccess, setDealLifecycleAccess] =
    useState<DealLifecycleAccessState | null>(null)
  const [detailRetry, setDetailRetry] = useState(0)
  const [dealCollaboratorRetry, setDealCollaboratorRetry] = useState(0)
  const [dealCollaborators, setDealCollaborators] =
    useState<DealCollaboratorsState | null>(null)
  const [dealCollaboratorOptions, setDealCollaboratorOptions] =
    useState<DealCollaboratorOptionsState | null>(null)
  const [dealCollaboratorOptionsRetry, setDealCollaboratorOptionsRetry] =
    useState(0)
  const [newCollaboratorSalesRepId, setNewCollaboratorSalesRepId] = useState('')
  const [newCollaboratorPermission, setNewCollaboratorPermission] =
    useState<'VIEW' | 'EDIT'>('VIEW')
  const [collaboratorPendingAction, setCollaboratorPendingAction] = useState<
    { type: 'add' } | { type: 'remove'; salesRepId: string } | null
  >(null)
  const [collaboratorError, setCollaboratorError] = useState('')
  const [collaboratorSuccess, setCollaboratorSuccess] = useState('')
  const [companyOptions, setCompanyOptions] = useState<CompanyRecord[] | null>(null)
  const [companyOptionsLoading, setCompanyOptionsLoading] = useState(true)
  const [companyOptionsError, setCompanyOptionsError] = useState('')
  const [companyOptionsRetry, setCompanyOptionsRetry] = useState(0)
  const [salesRepOptions, setSalesRepOptions] = useState<SalesRepOption[] | null>(null)
  const [salesRepOptionsLoading, setSalesRepOptionsLoading] = useState(isManager)
  const [salesRepOptionsError, setSalesRepOptionsError] = useState('')
  const [salesRepOptionsRetry, setSalesRepOptionsRetry] = useState(0)
  const [dealFormMode, setDealFormMode] = useState<DealFormMode>(null)
  const [dealTitle, setDealTitle] = useState('')
  const [dealValue, setDealValue] = useState('')
  const [dealExpectedCloseDate, setDealExpectedCloseDate] = useState('')
  const [dealCompanyId, setDealCompanyId] = useState('')
  const [dealOwnerSalesRepId, setDealOwnerSalesRepId] = useState('')
  const [dealFormPending, setDealFormPending] = useState(false)
  const [dealFormError, setDealFormError] = useState('')
  const [dealFormFieldErrors, setDealFormFieldErrors] =
    useState<DealFormFieldErrors>({})
  const [dealSuccess, setDealSuccess] = useState('')
  const [deleteConfirmationOpen, setDeleteConfirmationOpen] = useState(false)
  const [deletePending, setDeletePending] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const [deleteSuccess, setDeleteSuccess] = useState('')
  const [selectedTransitionStage, setSelectedTransitionStage] =
    useState<DealRecordStage | ''>('')
  const [stageTransitionReason, setStageTransitionReason] = useState('')
  const [lifecyclePendingAction, setLifecyclePendingAction] =
    useState<'transition' | 'reopen' | null>(null)
  const [lifecycleError, setLifecycleError] = useState('')
  const [lifecycleSuccess, setLifecycleSuccess] = useState('')
  const dealsHeadingRef = useRef<HTMLHeadingElement | null>(null)
  const dealDetailsHeadingRef = useRef<HTMLHeadingElement | null>(null)
  const dealLifecycleHeadingRef = useRef<HTMLHeadingElement | null>(null)
  const dealTitleInputRef = useRef<HTMLInputElement | null>(null)
  const createDealButtonRef = useRef<HTMLButtonElement | null>(null)
  const editDealButtonRef = useRef<HTMLButtonElement | null>(null)
  const deleteDealButtonRef = useRef<HTMLButtonElement | null>(null)
  const deleteConfirmButtonRef = useRef<HTMLButtonElement | null>(null)
  const stageTransitionSelectRef = useRef<HTMLSelectElement | null>(null)
  const stageTransitionConfirmButtonRef = useRef<HTMLButtonElement | null>(null)
  const reopenDealButtonRef = useRef<HTMLButtonElement | null>(null)
  const restoreLifecycleFocusRef = useRef(false)
  const dealListButtonRefs = useRef(new Map<string, HTMLButtonElement>())
  const restoreDealListIdRef = useRef<string | null>(null)
  const restoreDealsListHeadingRef = useRef(false)
  const restoreDealFormFocusRef = useRef(false)
  const dealDetailControllerRef = useRef<AbortController | null>(null)
  const dealFormControllerRef = useRef<AbortController | null>(null)
  const dealDeleteControllerRef = useRef<AbortController | null>(null)
  const dealLifecycleControllerRef = useRef<AbortController | null>(null)
  const dealCollaboratorControllerRef = useRef<AbortController | null>(null)
  const dealCollaboratorOptionsControllerRef =
    useRef<AbortController | null>(null)
  const dealCollaboratorActionControllerRef =
    useRef<AbortController | null>(null)
  const bulkActionControllerRef = useRef<AbortController | null>(null)
  const bulkActionPendingRef = useRef(false)
  const pipelineRequestControllersRef = useRef<
    Partial<Record<DealRecordStage, AbortController>>
  >({})
  const pipelineFilterQueryRef = useRef('')
  const pipelineSessionExpiredRef = useRef(false)
  const bulkSelectionQueryKeyRef = useRef('')
  const dealCollaboratorsHeadingRef = useRef<HTMLHeadingElement | null>(null)
  const selectedDealIdRef = useRef(selectedDealId)
  selectedDealIdRef.current = selectedDealId
  const selectedDealOwnerIdRef = useRef(selectedDealOwnerId)
  selectedDealOwnerIdRef.current = selectedDealOwnerId

  const availableDealCompanies =
    companyOptions?.filter(
      (company) =>
        company.archivedAt === null &&
        (isManager || company.ownerSalesRepId === user.id),
    ) ?? []
  const query = new URLSearchParams({
    page: String(page),
    pageSize: String(pageSize),
    sortBy,
    sortOrder,
  })
  if (appliedSearch) query.set('search', appliedSearch)
  if (companyFilter) query.set('companyId', companyFilter)
  if (stageFilter) query.set('stage', stageFilter)
  if (ownerFilter) query.set('ownerSalesRepId', ownerFilter)
  const queryString = query.toString()
  const dealsResponseQueryKey = `${user.id}:${queryString}`
  const bulkSelectionQueryKey = `${user.id}:${view}:${queryString}`
  bulkSelectionQueryKeyRef.current = bulkSelectionQueryKey
  const hasCurrentDealPage =
    view === 'deals' &&
    !dealsLoading &&
    !dealsError &&
    dealsQueryKey === dealsResponseQueryKey &&
    deals !== null
  const currentSelectedDealIds =
    hasCurrentDealPage && bulkSelection.queryKey === bulkSelectionQueryKey
      ? uniqueDealIds(
          bulkSelection.dealIds.filter((dealId) =>
            deals?.some(
              (deal) => deal.id.toLowerCase() === dealId.toLowerCase(),
            ) ?? false,
          ),
        )
      : []
  const currentSelectedDeals =
    deals?.filter((deal) =>
      currentSelectedDealIds.some(
        (selectedDealId) => selectedDealId.toLowerCase() === deal.id.toLowerCase(),
      ),
    ) ?? []
  const selectedDealIdSet = new Set(
    currentSelectedDealIds.map((dealId) => dealId.toLowerCase()),
  )
  const allVisibleDealsSelected = Boolean(
    hasCurrentDealPage &&
    (deals?.length ?? 0) > 0 &&
    currentSelectedDeals.length === deals?.length,
  )
  const commonForwardBulkStages =
    currentSelectedDeals.length > 0
      ? DEAL_STAGE_VALUES.filter((targetStage) =>
          currentSelectedDeals.every((deal) =>
            DEAL_STAGE_TRANSITIONS[deal.stage].some(
              (transition) =>
                transition.stage === targetStage && !transition.reasonRequired,
            ),
          ),
        )
      : []
  const currentBulkActionResult =
    bulkActionResult?.queryKey === bulkSelectionQueryKey
      ? bulkActionResult.result
      : null

  useEffect(() => {
    setBulkSelection({ queryKey: bulkSelectionQueryKey, dealIds: [] })
    setBulkActionResult(null)
    setBulkActionError('')
    setBulkStageTarget('')
  }, [bulkSelectionQueryKey])

  async function runBulkOperation(
    kind: 'reassign' | 'stage',
    target: string,
  ): Promise<void> {
    if (
      bulkActionPendingRef.current ||
      !hasCurrentDealPage ||
      currentSelectedDealIds.length === 0 ||
      bulkSelection.queryKey !== bulkSelectionQueryKey
    ) {
      return
    }

    if (kind === 'reassign' && user.role !== 'MANAGER') return
    if (
      kind === 'stage' &&
      !DEAL_STAGE_VALUES.some(
        (stage) => stage === target && commonForwardBulkStages.includes(stage),
      )
    ) {
      return
    }
    if (!sessionToken) {
      setBulkActionError('Your session is unavailable. Sign in again to continue.')
      return
    }

    const dealIds = currentSelectedDealIds
    const targetSalesRep =
      kind === 'reassign'
        ? salesRepOptions?.find(
            (salesRep) => salesRep.id.toLowerCase() === target.toLowerCase(),
          )
        : undefined
    if (kind === 'reassign' && !targetSalesRep) return

    const confirmation =
      kind === 'reassign'
        ? `Reassign ${dealIds.length} selected Deal${dealIds.length === 1 ? '' : 's'} to ${targetSalesRep?.name}?`
        : `Advance ${dealIds.length} selected Deal${dealIds.length === 1 ? '' : 's'} to ${target}?${target === 'WON' || target === 'LOST' ? ` This will close them as ${target}.` : ''}`
    if (!window.confirm(confirmation)) return

    const controller = new AbortController()
    bulkActionControllerRef.current = controller
    bulkActionPendingRef.current = true
    setBulkActionPending(true)
    setBulkActionError('')
    setBulkActionResult(null)

    try {
      const payload = await requestJson(
        kind === 'reassign' ? '/deals/bulk/reassign' : '/deals/bulk/stage',
        {
          method: 'POST',
          token: sessionToken ?? undefined,
          body:
            kind === 'reassign'
              ? { dealIds, ownerSalesRepId: target }
              : { dealIds, stage: target },
          signal: controller.signal,
        },
      )
      if (!isBulkDealResult(payload, dealIds)) {
        throw new Error('The server returned an unexpected bulk Deal response.')
      }
      const resultsMatchRequestedOperation = payload.results.every((result) => {
        if (result.status === 'rejected') return true
        return kind === 'reassign'
          ? result.deal.ownerSalesRepId.toLowerCase() === target.toLowerCase()
          : result.deal.stage === target
      })
      if (!resultsMatchRequestedOperation) {
        throw new Error('The server returned a bulk Deal result that did not match the requested operation.')
      }
      if (controller.signal.aborted || bulkActionControllerRef.current !== controller) {
        return
      }

      if (bulkSelectionQueryKeyRef.current === bulkSelectionQueryKey) {
        setBulkActionResult({ queryKey: bulkSelectionQueryKey, result: payload })
        const rejectedIds = payload.results
          .filter((result) => result.status === 'rejected')
          .map((result) => result.dealId)
        setBulkSelection({
          queryKey: bulkSelectionQueryKey,
          dealIds: rejectedIds,
        })
      }
      setDealsQueryKey('')
      setListRetry((attempt) => attempt + 1)
      setPipelineRetry((attempt) => attempt + 1)
    } catch (error) {
      if (controller.signal.aborted || bulkActionControllerRef.current !== controller) {
        return
      }
      if (error instanceof ApiError && error.status === 401) {
        onSessionExpired()
        return
      }
      setDealsQueryKey('')
      setListRetry((attempt) => attempt + 1)
      setPipelineRetry((attempt) => attempt + 1)
      if (bulkSelectionQueryKeyRef.current !== bulkSelectionQueryKey) return
      setBulkActionError(
        getDealRequestErrorMessage(
          error,
          `Unable to ${kind === 'reassign' ? 'reassign' : 'advance'} the selected Deals. Check your connection and try again.`,
        ),
      )
    } finally {
      if (bulkActionControllerRef.current === controller) {
        bulkActionControllerRef.current = null
        bulkActionPendingRef.current = false
        setBulkActionPending(false)
      }
    }
  }

  const pipelineFilterQuery = new URLSearchParams({
    sortBy,
    sortOrder,
  })
  if (appliedSearch) pipelineFilterQuery.set('search', appliedSearch)
  if (companyFilter) pipelineFilterQuery.set('companyId', companyFilter)
  if (ownerFilter) pipelineFilterQuery.set('ownerSalesRepId', ownerFilter)
  const pipelineFilterQueryString = pipelineFilterQuery.toString()
  pipelineFilterQueryRef.current = pipelineFilterQueryString

  const loadPipelineStage = useCallback(
    async (
      stage: DealRecordStage,
      requestedPage: number,
      queryKey: string,
      append: boolean,
    ) => {
      if (
        queryKey !== pipelineFilterQueryRef.current ||
        pipelineRequestControllersRef.current[stage]
      ) {
        return
      }

      if (!sessionToken) {
        setPipelineColumns((current) => {
          const column = current[stage]
          if (column.queryKey !== queryKey) return current
          return {
            ...current,
            [stage]: {
              ...column,
              loading: false,
              error: 'Your session is unavailable. Sign in again to continue.',
            },
          }
        })
        return
      }

      const controller = new AbortController()
      pipelineRequestControllersRef.current[stage] = controller
      setPipelineColumns((current) => {
        const column = current[stage]
        if (column.queryKey !== queryKey) return current
        return {
          ...current,
          [stage]: { ...column, loading: true, error: '' },
        }
      })

      const params = new URLSearchParams(queryKey)
      params.set('page', String(requestedPage))
      params.set('pageSize', String(pageSize))
      params.set('stage', stage)

      try {
        const payload = await requestJson(`/deals?${params.toString()}`, {
          token: sessionToken,
          signal: controller.signal,
        })
        if (
          !isDealsResponse(payload) ||
          payload.pagination.page !== requestedPage ||
          payload.pagination.pageSize !== pageSize ||
          payload.deals.some((deal) => deal.stage !== stage)
        ) {
          throw new Error('The server returned an unexpected Pipeline response.')
        }
        if (
          controller.signal.aborted ||
          queryKey !== pipelineFilterQueryRef.current ||
          pipelineRequestControllersRef.current[stage] !== controller
        ) {
          return
        }

        setKnownOwnerIds((current) =>
          Array.from(
            new Set([
              ...current,
              ...payload.deals.map((deal) => deal.ownerSalesRepId),
            ]),
          ),
        )
        setPipelineColumns((current) => {
          const column = current[stage]
          if (column.queryKey !== queryKey) return current
          const deals = append
            ? [
                ...column.deals,
                ...payload.deals.filter(
                  (deal) => !column.deals.some((existing) => existing.id === deal.id),
                ),
              ]
            : payload.deals
          return {
            ...current,
            [stage]: {
              queryKey,
              deals,
              pagination: payload.pagination,
              loading: false,
              error: '',
            },
          }
        })
      } catch (error) {
        if (
          controller.signal.aborted ||
          queryKey !== pipelineFilterQueryRef.current ||
          pipelineRequestControllersRef.current[stage] !== controller
        ) {
          return
        }
        if (error instanceof ApiError && error.status === 401) {
          if (!pipelineSessionExpiredRef.current) {
            pipelineSessionExpiredRef.current = true
            onSessionExpired()
          }
        }
        setPipelineColumns((current) => {
          const column = current[stage]
          if (column.queryKey !== queryKey) return current
          return {
            ...current,
            [stage]: {
              ...column,
              loading: false,
              error: getDealRequestErrorMessage(
                error,
                'Unable to load this pipeline stage. Check your connection and try again.',
              ),
            },
          }
        })
      } finally {
        if (pipelineRequestControllersRef.current[stage] === controller) {
          delete pipelineRequestControllersRef.current[stage]
        }
      }
    },
    [onSessionExpired, sessionToken],
  )

  useEffect(() => {
    if (view !== 'pipeline') return

    const queryKey = pipelineFilterQueryString
    pipelineSessionExpiredRef.current = false
    setPipelineColumns(createPipelineColumns(queryKey, true))
    if (!sessionToken) {
      setPipelineColumns(
        createPipelineColumns(
          queryKey,
          false,
          'Your session is unavailable. Sign in again to continue.',
        ),
      )
      return
    }

    for (const stage of PIPELINE_STAGES) {
      void loadPipelineStage(stage, 1, queryKey, false)
    }

    return () => {
      for (const stage of PIPELINE_STAGES) {
        const controller = pipelineRequestControllersRef.current[stage]
        controller?.abort()
        if (pipelineRequestControllersRef.current[stage] === controller) {
          delete pipelineRequestControllersRef.current[stage]
        }
      }
    }
  }, [
    view,
    sessionToken,
    pipelineFilterQueryString,
    pipelineRetry,
    loadPipelineStage,
  ])

  useEffect(() => {
    return () => {
      dealDetailControllerRef.current?.abort()
      dealFormControllerRef.current?.abort()
      dealDeleteControllerRef.current?.abort()
      dealLifecycleControllerRef.current?.abort()
      dealCollaboratorControllerRef.current?.abort()
      dealCollaboratorOptionsControllerRef.current?.abort()
      dealCollaboratorActionControllerRef.current?.abort()
    }
  }, [selectedDealId, sessionToken])

  useEffect(() => {
    return () => {
      const controller = bulkActionControllerRef.current
      controller?.abort()
      if (bulkActionControllerRef.current === controller) {
        bulkActionControllerRef.current = null
      }
      bulkActionPendingRef.current = false
    }
  }, [])

  useEffect(() => {
    return () => {
      dealCollaboratorControllerRef.current?.abort()
      dealCollaboratorOptionsControllerRef.current?.abort()
      dealCollaboratorActionControllerRef.current?.abort()
    }
  }, [selectedDealId, selectedDealOwnerId, sessionToken])

  useEffect(() => {
    if (selectedDealId) {
      dealDetailsHeadingRef.current?.focus()
      return
    }
    if (restoreDealsListHeadingRef.current) {
      restoreDealsListHeadingRef.current = false
      dealsHeadingRef.current?.focus()
      return
    }
    const dealId = restoreDealListIdRef.current
    if (dealId) {
      restoreDealListIdRef.current = null
      const dealButton = dealListButtonRefs.current.get(dealId)
      if (dealButton) {
        dealButton.focus()
      } else {
        dealsHeadingRef.current?.focus()
      }
    }
  }, [selectedDealId])

  useEffect(() => {
    if (dealFormMode) {
      dealTitleInputRef.current?.focus()
    } else if (restoreDealFormFocusRef.current) {
      restoreDealFormFocusRef.current = false
      if (selectedDealIdRef.current) {
        editDealButtonRef.current?.focus()
      } else {
        createDealButtonRef.current?.focus()
      }
    }
  }, [dealFormMode])

  useEffect(() => {
    if (deleteConfirmationOpen) {
      deleteConfirmButtonRef.current?.focus()
    }
  }, [deleteConfirmationOpen])

  useEffect(() => {
    if (
      selectedTransitionStage === 'WON' ||
      selectedTransitionStage === 'LOST'
    ) {
      stageTransitionConfirmButtonRef.current?.focus()
    } else if (restoreLifecycleFocusRef.current) {
      restoreLifecycleFocusRef.current = false
      if (stageTransitionSelectRef.current) {
        stageTransitionSelectRef.current.focus()
      } else if (reopenDealButtonRef.current) {
        reopenDealButtonRef.current.focus()
      } else {
        dealDetailsHeadingRef.current?.focus()
      }
    }
  }, [selectedTransitionStage, lifecyclePendingAction, dealDetail])

  useEffect(() => {
    if (!sessionToken) {
      setCompanyOptionsLoading(false)
      setCompanyOptionsError('Your session is unavailable. Sign in again to continue.')
      return
    }

    let active = true
    const controller = new AbortController()
    setCompanyOptionsLoading(true)
    setCompanyOptionsError('')
    void (async () => {
      try {
        const payload = await requestJson('/companies', {
          token: sessionToken,
          signal: controller.signal,
        })
        if (!isCompaniesResponse(payload)) {
          throw new Error('The server returned an unexpected Companies response.')
        }
        if (active) setCompanyOptions(payload.companies)
      } catch (error) {
        if (!active || controller.signal.aborted) return
        if (error instanceof ApiError && error.status === 401) {
          onSessionExpired()
          return
        }
        setCompanyOptionsError(
          getDealRequestErrorMessage(
            error,
            'Unable to load Companies. Check your connection and try again.',
          ),
        )
      } finally {
        if (active) setCompanyOptionsLoading(false)
      }
    })()
    return () => {
      active = false
      controller.abort()
    }
  }, [sessionToken, companyOptionsRetry, onSessionExpired])

  useEffect(() => {
    if (!isManager) {
      setSalesRepOptions(null)
      setSalesRepOptionsLoading(false)
      setSalesRepOptionsError('')
      return
    }
    if (!sessionToken) {
      setSalesRepOptionsLoading(false)
      setSalesRepOptionsError('Your session is unavailable. Sign in again to continue.')
      return
    }

    let active = true
    const controller = new AbortController()
    setSalesRepOptionsLoading(true)
    setSalesRepOptionsError('')
    void (async () => {
      try {
        const payload = await requestJson('/users/sales-reps', {
          token: sessionToken,
          signal: controller.signal,
        })
        if (
          !isSalesRepOptionsResponse(payload) ||
          !hasUniqueSalesRepOptions(payload)
        ) {
          throw new Error('The server returned an unexpected Sales Rep options response.')
        }
        if (active) setSalesRepOptions(payload.users)
      } catch (error) {
        if (!active || controller.signal.aborted) return
        if (error instanceof ApiError && error.status === 401) {
          onSessionExpired()
          return
        }
        setSalesRepOptionsError(
          getDealRequestErrorMessage(
            error,
            'Unable to load Sales Rep options. Check your connection and try again.',
          ),
        )
      } finally {
        if (active) setSalesRepOptionsLoading(false)
      }
    })()
    return () => {
      active = false
      controller.abort()
    }
  }, [isManager, sessionToken, salesRepOptionsRetry, onSessionExpired])

  useEffect(() => {
    if (view === 'pipeline') return
    setDealsQueryKey('')
    if (!sessionToken) {
      setDealsLoading(false)
      setDealsError('Your session is unavailable. Sign in again to continue.')
      setDealsQueryKey('')
      return
    }

    let active = true
    const controller = new AbortController()
    setDealsLoading(true)
    setDealsError('')
    void (async () => {
      try {
        const payload = await requestJson(`/deals?${queryString}`, {
          token: sessionToken,
          signal: controller.signal,
        })
        if (
          !isDealsResponse(payload) ||
          payload.pagination.page !== page ||
          payload.pagination.pageSize !== pageSize ||
          payload.deals.length > pageSize
        ) {
          throw new Error('The server returned an unexpected Deals response.')
        }
        if (active && !controller.signal.aborted) {
          setDeals(payload.deals)
          setDealsQueryKey(dealsResponseQueryKey)
          setPagination(payload.pagination)
          setKnownOwnerIds((current) =>
            Array.from(
              new Set([
                ...current,
                ...payload.deals.map((deal) => deal.ownerSalesRepId),
              ]),
            ),
          )
        }
      } catch (error) {
        if (!active || controller.signal.aborted) return
        if (error instanceof ApiError && error.status === 401) {
          setDealsQueryKey('')
          onSessionExpired()
          return
        }
        setDealsError(
          getDealRequestErrorMessage(
            error,
            'Unable to load Deals. Check your connection and try again.',
          ),
        )
      } finally {
        if (active) setDealsLoading(false)
      }
    })()
    return () => {
      active = false
      controller.abort()
    }
  }, [
    view,
    sessionToken,
    queryString,
    page,
    dealsResponseQueryKey,
    listRetry,
    onSessionExpired,
  ])

  useEffect(() => {
    if (!selectedDealId) return

    const dealId = selectedDealId
    let active = true
    const controller = new AbortController()
    dealDetailControllerRef.current = controller
    setDealDetail({ dealId, status: 'loading' })
    if (!sessionToken) {
      setDealDetail({
        dealId,
        status: 'error',
        message: 'Your session is unavailable. Sign in again to continue.',
      })
      return () => {
        active = false
        controller.abort()
      }
    }

    void (async () => {
      try {
        const payload = await requestJson(
          `/deals/${encodeURIComponent(dealId)}`,
          { token: sessionToken, signal: controller.signal },
        )
        if (!isDealResponse(payload) || payload.deal.id !== dealId) {
          throw new Error('The server returned an unexpected Deal response.')
        }
        if (active && !controller.signal.aborted) {
          setDealDetail({ dealId, status: 'loaded', deal: payload.deal })
          setSelectedDealOwnerId(payload.deal.ownerSalesRepId)
        }
      } catch (error) {
        if (!active || controller.signal.aborted) return
        if (error instanceof ApiError && error.status === 401) {
          onSessionExpired()
          return
        }
        setDealDetail({
          dealId,
          status: 'error',
          message: getDealRequestErrorMessage(
            error,
            'Unable to load Deal details. Check your connection and try again.',
          ),
        })
      } finally {
        if (dealDetailControllerRef.current === controller) {
          dealDetailControllerRef.current = null
        }
      }
    })()
    return () => {
      active = false
      controller.abort()
    }
  }, [sessionToken, selectedDealId, detailRetry, onSessionExpired])

  useEffect(() => {
    if (!selectedDealId) {
      setDealLifecycleAccess(null)
      setDealCollaborators(null)
      return
    }

    const dealId = selectedDealId
    const ownerSalesRepId = selectedDealOwnerId
    const isOwner =
      ownerSalesRepId?.toLowerCase() === user.id.toLowerCase()
    if (!ownerSalesRepId) {
      setDealCollaborators({
        dealId,
        ownerSalesRepId: '',
        status: 'error',
        message: 'Unable to verify the Deal owner and load collaborators.',
      })
      setDealLifecycleAccess({
        dealId,
        ownerSalesRepId: '',
        status: 'error',
        message: 'Unable to verify the Deal owner and stage permissions.',
      })
      return
    }
    const canManageCollaborators = isManager || isOwner
    setDealCollaborators({ dealId, ownerSalesRepId, status: 'loading' })
    setDealLifecycleAccess(
      canManageCollaborators
        ? { dealId, ownerSalesRepId, status: 'allowed' }
        : { dealId, ownerSalesRepId, status: 'checking' },
    )
    if (!sessionToken) {
      const message = 'Your session is unavailable. Sign in again to continue.'
      setDealCollaborators({
        dealId,
        ownerSalesRepId,
        status: 'error',
        message,
      })
      if (!canManageCollaborators) {
        setDealLifecycleAccess({
          dealId,
          ownerSalesRepId,
          status: 'error',
          message,
        })
      }
      return
    }

    let active = true
    const controller = new AbortController()
    dealCollaboratorControllerRef.current = controller
    if (!canManageCollaborators) {
      setDealLifecycleAccess({ dealId, ownerSalesRepId, status: 'checking' })
    }
    void (async () => {
      try {
        const payload = await requestJson(
          `/deals/${encodeURIComponent(dealId)}/collaborators`,
          { token: sessionToken, signal: controller.signal },
        )
        if (!isDealCollaboratorsResponse(payload)) {
          throw new Error(
            'The server returned an unexpected Deal collaborators response.',
          )
        }
        if (
          !active ||
          controller.signal.aborted ||
          selectedDealIdRef.current !== dealId ||
          selectedDealOwnerIdRef.current?.toLowerCase() !==
            ownerSalesRepId.toLowerCase()
        ) {
          return
        }
        setDealCollaborators({
          dealId,
          ownerSalesRepId,
          status: 'loaded',
          collaborators: payload.collaborators,
        })
        const hasEditPermission = payload.collaborators.some(
          (collaborator) =>
            collaborator.salesRepId.toLowerCase() === user.id.toLowerCase() &&
            collaborator.permission === 'EDIT',
        )
        setDealLifecycleAccess({
          dealId,
          ownerSalesRepId,
          status:
            canManageCollaborators || hasEditPermission ? 'allowed' : 'denied',
        })
      } catch (error) {
        if (
          !active ||
          controller.signal.aborted ||
          selectedDealIdRef.current !== dealId ||
          selectedDealOwnerIdRef.current?.toLowerCase() !==
            ownerSalesRepId.toLowerCase()
        ) {
          return
        }
        let message = getDealRequestErrorMessage(
          error,
          'Unable to load Deal collaborators. Check your connection and try again.',
        )
        if (error instanceof ApiError && error.status === 401) {
          message = 'Your session has expired. Sign in again to continue.'
          onSessionExpired()
        } else if (error instanceof ApiError && error.status === 403) {
          message = 'You do not have permission to view this Deal’s collaborators.'
        } else if (error instanceof ApiError && error.status === 404) {
          message = 'This Deal is no longer available.'
        }
        setDealCollaborators({
          dealId,
          ownerSalesRepId,
          status: 'error',
          message,
        })
        if (!canManageCollaborators) {
          setDealLifecycleAccess({
            dealId,
            ownerSalesRepId,
            status: 'error',
            message,
          })
        }
      } finally {
        if (dealCollaboratorControllerRef.current === controller) {
          dealCollaboratorControllerRef.current = null
        }
      }
    })()
    return () => {
      active = false
      controller.abort()
      if (dealCollaboratorControllerRef.current === controller) {
        dealCollaboratorControllerRef.current = null
      }
    }
  }, [
    selectedDealId,
    selectedDealOwnerId,
    isManager,
    user.id,
    sessionToken,
    dealCollaboratorRetry,
    onSessionExpired,
  ])

  useEffect(() => {
    if (!selectedDealId || !selectedDealOwnerId) {
      setDealCollaboratorOptions(null)
      return
    }

    const dealId = selectedDealId
    const ownerSalesRepId = selectedDealOwnerId
    const isOwner =
      ownerSalesRepId.toLowerCase() === user.id.toLowerCase()
    if (!isManager && !isOwner) {
      setDealCollaboratorOptions(null)
      return
    }

    setDealCollaboratorOptions({
      dealId,
      ownerSalesRepId,
      status: 'loading',
    })
    if (!sessionToken) {
      setDealCollaboratorOptions({
        dealId,
        ownerSalesRepId,
        status: 'error',
        message: 'Your session is unavailable. Sign in again to continue.',
      })
      return
    }

    let active = true
    const controller = new AbortController()
    dealCollaboratorOptionsControllerRef.current = controller
    void (async () => {
      try {
        const payload = await requestJson(
          `/deals/${encodeURIComponent(dealId)}/collaborator-options`,
          { token: sessionToken, signal: controller.signal },
        )
        if (!isDealCollaboratorOptionsResponse(payload, ownerSalesRepId)) {
          throw new Error(
            'The server returned unexpected Deal collaborator options.',
          )
        }
        if (
          !active ||
          controller.signal.aborted ||
          selectedDealIdRef.current !== dealId ||
          selectedDealOwnerIdRef.current?.toLowerCase() !==
            ownerSalesRepId.toLowerCase()
        ) {
          return
        }
        setDealCollaboratorOptions({
          dealId,
          ownerSalesRepId,
          status: 'loaded',
          users: payload.users,
        })
      } catch (error) {
        if (
          !active ||
          controller.signal.aborted ||
          selectedDealIdRef.current !== dealId ||
          selectedDealOwnerIdRef.current?.toLowerCase() !==
            ownerSalesRepId.toLowerCase()
        ) {
          return
        }
        let message = getDealRequestErrorMessage(
          error,
          'Unable to load Sales Rep options. Check your connection and try again.',
        )
        if (error instanceof ApiError && error.status === 401) {
          message = 'Your session has expired. Sign in again to continue.'
          onSessionExpired()
        } else if (error instanceof ApiError && error.status === 403) {
          message = 'Only the Deal owner or a Manager can manage collaborators.'
        } else if (error instanceof ApiError && error.status === 404) {
          message = 'This Deal is no longer available.'
        }
        setDealCollaboratorOptions({
          dealId,
          ownerSalesRepId,
          status: 'error',
          message,
        })
      } finally {
        if (dealCollaboratorOptionsControllerRef.current === controller) {
          dealCollaboratorOptionsControllerRef.current = null
        }
      }
    })()
    return () => {
      active = false
      controller.abort()
      if (dealCollaboratorOptionsControllerRef.current === controller) {
        dealCollaboratorOptionsControllerRef.current = null
      }
    }
  }, [
    selectedDealId,
    selectedDealOwnerId,
    isManager,
    user.id,
    sessionToken,
    dealCollaboratorOptionsRetry,
    onSessionExpired,
  ])

  function openCreateDeal() {
    setDealTitle('')
    setDealValue('')
    setDealExpectedCloseDate('')
    setDealCompanyId('')
    setDealOwnerSalesRepId('')
    setDealFormError('')
    setDealFormFieldErrors({})
    setDealSuccess('')
    setDealFormMode('create')
  }

  function openEditDeal(deal: SafeDeal) {
    setDealTitle(deal.title)
    setDealValue(deal.value)
    setDealExpectedCloseDate(getDealDateInputValue(deal.expectedCloseDate))
    setDealCompanyId(deal.companyId)
    setDealOwnerSalesRepId(deal.ownerSalesRepId)
    setDealFormError('')
    setDealFormFieldErrors({})
    setDealSuccess('')
    setDealFormMode('edit')
  }

  function closeDealForm() {
    if (dealFormPending) return
    restoreDealFormFocusRef.current = true
    setDealFormMode(null)
    setDealFormError('')
    setDealFormFieldErrors({})
  }

  function clearDealFormFieldError(field: DealFormField) {
    setDealFormFieldErrors((current) => {
      if (!current[field]) return current
      const next = { ...current }
      delete next[field]
      return next
    })
    setDealFormError('')
  }

  async function submitDealForm(
    event: FormEvent<HTMLFormElement>,
    editingDeal?: SafeDeal,
  ) {
    event.preventDefault()
    const mode = dealFormMode
    if (!mode || dealFormPending) return

    const normalizedTitle = dealTitle.trim()
    const normalizedValue = dealValue.trim()
    const expectedCloseDateIso = toUtcDealDateTime(dealExpectedCloseDate)
    const fieldErrors: DealFormFieldErrors = {}
    const keepsCurrentValue =
      mode === 'edit' && editingDeal?.value === normalizedValue
    if (!normalizedTitle) fieldErrors.title = 'Enter a Deal title.'
    if (!/^-?\d+(?:\.\d+)?$/.test(normalizedValue) && !keepsCurrentValue) {
      fieldErrors.value = 'Enter a valid decimal value.'
    }
    if (!expectedCloseDateIso) {
      fieldErrors.expectedCloseDate = 'Select a valid expected close date.'
    }
    const keepsCurrentCompany =
      mode === 'edit' && editingDeal?.companyId === dealCompanyId
    const isEligibleCompany = availableDealCompanies.some(
      (company) => company.id === dealCompanyId,
    )
    if (!dealCompanyId || (!keepsCurrentCompany && !isEligibleCompany)) {
      fieldErrors.companyId = 'Select an available active Company.'
    }
    const keepsCurrentOwner =
      mode === 'edit' && editingDeal?.ownerSalesRepId === dealOwnerSalesRepId
    if (
      isManager &&
      !keepsCurrentOwner &&
      (!dealOwnerSalesRepId ||
        !salesRepOptions?.some((salesRep) => salesRep.id === dealOwnerSalesRepId))
    ) {
      fieldErrors.ownerSalesRepId = 'Select an available Sales Rep.'
    }

    if (Object.keys(fieldErrors).length > 0) {
      setDealFormFieldErrors(fieldErrors)
      setDealFormError('Please correct the highlighted fields.')
      return
    }
    if (!expectedCloseDateIso) return
    if (!sessionToken) {
      onSessionExpired()
      return
    }

    const body: {
      title?: string
      value?: string
      expectedCloseDate?: string
      companyId?: string
      ownerSalesRepId?: string
    } = {}
    if (mode === 'create') {
      body.title = normalizedTitle
      body.value = normalizedValue
      body.expectedCloseDate = expectedCloseDateIso
      body.companyId = dealCompanyId
      if (isManager) body.ownerSalesRepId = dealOwnerSalesRepId
    } else if (editingDeal) {
      if (normalizedTitle !== editingDeal.title) body.title = normalizedTitle
      if (normalizedValue !== editingDeal.value) body.value = normalizedValue
      if (
        dealExpectedCloseDate !==
        getDealDateInputValue(editingDeal.expectedCloseDate)
      ) {
        body.expectedCloseDate = expectedCloseDateIso
      }
      if (dealCompanyId !== editingDeal.companyId) body.companyId = dealCompanyId
      if (
        isManager &&
        dealOwnerSalesRepId !== editingDeal.ownerSalesRepId
      ) {
        body.ownerSalesRepId = dealOwnerSalesRepId
      }
    }
    if (Object.keys(body).length === 0) {
      setDealFormError('Make a change before saving this Deal.')
      return
    }

    const expectedSelectedId = mode === 'edit' ? editingDeal?.id ?? null : null
    const controller = new AbortController()
    dealFormControllerRef.current = controller
    setDealFormPending(true)
    setDealFormError('')
    setDealFormFieldErrors({})
    try {
      const payload = await requestJson(
        mode === 'create'
          ? '/deals'
          : `/deals/${encodeURIComponent(editingDeal?.id ?? '')}`,
        {
          method: mode === 'create' ? 'POST' : 'PATCH',
          token: sessionToken,
          body,
          signal: controller.signal,
        },
      )
      if (!isDealResponse(payload)) {
        throw new Error('The server returned an unexpected Deal response.')
      }
      if (mode === 'edit' && payload.deal.id !== editingDeal?.id) {
        throw new Error('The server returned a different Deal than the one updated.')
      }
      if (
        controller.signal.aborted ||
        selectedDealIdRef.current !== expectedSelectedId
      ) {
        return
      }

      const savedDeal = payload.deal
      const companyName =
        availableDealCompanies.find((company) => company.id === savedDeal.companyId)
          ?.name ??
        companyOptions?.find((company) => company.id === savedDeal.companyId)?.name ??
        selectedDealCompanyName
      if (mode === 'create') {
        setDealSuccess(`${savedDeal.title} was created successfully.`)
      } else {
        setDealDetail({ dealId: savedDeal.id, status: 'loaded', deal: savedDeal })
        setSelectedDealOwnerId(savedDeal.ownerSalesRepId)
        setSelectedDealCompanyName(companyName)
        setDealSuccess(`${savedDeal.title} was updated successfully.`)
      }
      restoreDealFormFocusRef.current = true
      setDealFormMode(null)
      refreshDealCollections()
    } catch (error) {
      if (
        controller.signal.aborted ||
        selectedDealIdRef.current !== expectedSelectedId
      ) {
        return
      }
      if (error instanceof ApiError && error.status === 401) {
        onSessionExpired()
        return
      }
      if (error instanceof ApiError) {
        const serverFieldErrors: DealFormFieldErrors = {}
        for (const detail of error.details) {
          switch (detail.field) {
            case 'title':
              serverFieldErrors.title = detail.message
              break
            case 'value':
              serverFieldErrors.value = detail.message
              break
            case 'expectedCloseDate':
              serverFieldErrors.expectedCloseDate = detail.message
              break
            case 'companyId':
              serverFieldErrors.companyId = detail.message
              break
            case 'ownerSalesRepId':
              serverFieldErrors.ownerSalesRepId = detail.message
              break
          }
        }
        setDealFormFieldErrors(serverFieldErrors)
      }
      setDealFormError(
        getDealRequestErrorMessage(
          error,
          mode === 'create'
            ? 'Unable to create the Deal. Check your connection and try again.'
            : 'Unable to update the Deal. Check your connection and try again.',
        ),
      )
    } finally {
      if (
        !controller.signal.aborted &&
        selectedDealIdRef.current === expectedSelectedId &&
        dealFormControllerRef.current === controller
      ) {
        dealFormControllerRef.current = null
        setDealFormPending(false)
      }
    }
  }

  function selectDeal(deal: DealSelection) {
    restoreDealListIdRef.current = null
    dealCollaboratorControllerRef.current?.abort()
    dealCollaboratorControllerRef.current = null
    dealCollaboratorOptionsControllerRef.current?.abort()
    dealCollaboratorOptionsControllerRef.current = null
    dealCollaboratorActionControllerRef.current?.abort()
    dealCollaboratorActionControllerRef.current = null
    dealLifecycleControllerRef.current?.abort()
    dealLifecycleControllerRef.current = null
    setLifecyclePendingAction(null)
    setDealLifecycleAccess(null)
    setDealCollaborators(null)
    setDealCollaboratorOptions(null)
    setNewCollaboratorSalesRepId('')
    setNewCollaboratorPermission('VIEW')
    setCollaboratorPendingAction(null)
    setCollaboratorError('')
    setCollaboratorSuccess('')
    setSelectedDealOwnerId(deal.ownerSalesRepId)
    setSelectedDealCompanyName(deal.companyName)
    setDealDetail({ dealId: deal.id, status: 'loading' })
    setSelectedTransitionStage('')
    setStageTransitionReason('')
    setLifecycleError('')
    setLifecycleSuccess('')
    setSelectedDealId(deal.id)
  }

  useEffect(() => {
    if (view !== 'deals' || !initialDeal) return
    selectDeal(initialDeal)
    onInitialDealHandled()
  }, [view, initialDeal, onInitialDealHandled])

  function returnToDealsList() {
    if (
      dealFormPending ||
      deletePending ||
      lifecyclePendingAction ||
      collaboratorPendingAction
    ) {
      return
    }
    dealDetailControllerRef.current?.abort()
    dealDetailControllerRef.current = null
    dealFormControllerRef.current?.abort()
    dealFormControllerRef.current = null
    dealLifecycleControllerRef.current?.abort()
    dealLifecycleControllerRef.current = null
    dealCollaboratorControllerRef.current?.abort()
    dealCollaboratorControllerRef.current = null
    dealCollaboratorOptionsControllerRef.current?.abort()
    dealCollaboratorOptionsControllerRef.current = null
    dealCollaboratorActionControllerRef.current?.abort()
    dealCollaboratorActionControllerRef.current = null
    restoreDealListIdRef.current = selectedDealId
    setSelectedDealId(null)
    setSelectedDealOwnerId(null)
    setSelectedDealCompanyName(null)
    setDealDetail(null)
    setDealLifecycleAccess(null)
    setDealCollaborators(null)
    setDealCollaboratorOptions(null)
    setDealFormMode(null)
    setDeleteConfirmationOpen(false)
    setSelectedTransitionStage('')
    setStageTransitionReason('')
    setLifecycleError('')
    setLifecycleSuccess('')
    setNewCollaboratorSalesRepId('')
    setNewCollaboratorPermission('VIEW')
    setCollaboratorPendingAction(null)
    setCollaboratorError('')
    setCollaboratorSuccess('')
  }

  function retryDeals() {
    setDealsError('')
    setDealsQueryKey('')
    setListRetry((attempt) => attempt + 1)
  }

  function retryPipelineStage(stage: DealRecordStage) {
    const column = pipelineColumns[stage]
    const columnMatches = column.queryKey === pipelineFilterQueryString
    const nextPage = columnMatches
      ? column.pagination
        ? column.pagination.page + 1
        : 1
      : 1
    void loadPipelineStage(
      stage,
      nextPage,
      pipelineFilterQueryString,
      columnMatches && column.pagination !== null,
    )
  }

  function refreshDealCollections() {
    setListRetry((attempt) => attempt + 1)
    setPipelineRetry((attempt) => attempt + 1)
  }

  function retryDealDetails() {
    if (!selectedDealId) return
    setDealDetail({ dealId: selectedDealId, status: 'loading' })
    setDetailRetry((attempt) => attempt + 1)
  }

  function retryDealLifecycleAccess(
    deal: SafeDeal,
    focusTarget: 'lifecycle' | 'collaborators' = 'lifecycle',
  ) {
    const canManage =
      isManager ||
      deal.ownerSalesRepId.toLowerCase() === user.id.toLowerCase()
    setDealCollaborators({
      dealId: deal.id,
      ownerSalesRepId: deal.ownerSalesRepId,
      status: 'loading',
    })
    setDealLifecycleAccess(
      canManage
        ? {
            dealId: deal.id,
            ownerSalesRepId: deal.ownerSalesRepId,
            status: 'allowed',
          }
        : {
            dealId: deal.id,
            ownerSalesRepId: deal.ownerSalesRepId,
            status: 'checking',
          },
    )
    setCollaboratorError('')
    setDealCollaboratorRetry((attempt) => attempt + 1)
    if (focusTarget === 'collaborators') {
      dealCollaboratorsHeadingRef.current?.focus()
    } else {
      dealLifecycleHeadingRef.current?.focus()
    }
  }

  function retryCompanyOptions() {
    setCompanyOptionsError('')
    setCompanyOptionsRetry((attempt) => attempt + 1)
  }

  function retrySalesRepOptions() {
    setSalesRepOptionsError('')
    setSalesRepOptionsRetry((attempt) => attempt + 1)
  }

  function openDeleteConfirmation() {
    setDeleteError('')
    setDeleteSuccess('')
    setDeleteConfirmationOpen(true)
  }

  function closeDeleteConfirmation() {
    if (deletePending) return
    setDeleteConfirmationOpen(false)
    setDeleteError('')
    deleteDealButtonRef.current?.focus()
  }

  async function deleteDeal(deal: SafeDeal) {
    if (deletePending) return
    if (!isManager && deal.ownerSalesRepId !== user.id) return
    if (!sessionToken) {
      onSessionExpired()
      return
    }
    const controller = new AbortController()
    dealDeleteControllerRef.current = controller
    setDeletePending(true)
    setDeleteError('')
    try {
      await requestJson(`/deals/${encodeURIComponent(deal.id)}`, {
        method: 'DELETE',
        token: sessionToken,
        signal: controller.signal,
      })
      if (
        controller.signal.aborted ||
        selectedDealIdRef.current !== deal.id
      ) {
        return
      }
      setDeleteSuccess(`${deal.title} was deleted successfully.`)
      setDeleteConfirmationOpen(false)
      setSelectedDealId(null)
      setSelectedDealOwnerId(null)
      setSelectedDealCompanyName(null)
      setDealDetail(null)
      setDealLifecycleAccess(null)
      restoreDealsListHeadingRef.current = true
      refreshDealCollections()
    } catch (error) {
      if (
        controller.signal.aborted ||
        selectedDealIdRef.current !== deal.id
      ) {
        return
      }
      if (error instanceof ApiError && error.status === 401) {
        onSessionExpired()
        return
      }
      setDeleteError(
        getDealRequestErrorMessage(
          error,
          'Unable to delete the Deal. Check your connection and try again.',
        ),
      )
    } finally {
      if (
        !controller.signal.aborted &&
        selectedDealIdRef.current === deal.id &&
        dealDeleteControllerRef.current === controller
      ) {
        dealDeleteControllerRef.current = null
        setDeletePending(false)
      }
    }
  }

  function hasLifecyclePermission(deal: SafeDeal): boolean {
    return (
      isManager ||
      deal.ownerSalesRepId.toLowerCase() === user.id.toLowerCase() ||
      (dealLifecycleAccess?.dealId === deal.id &&
        dealLifecycleAccess.ownerSalesRepId.toLowerCase() ===
          deal.ownerSalesRepId.toLowerCase() &&
        dealLifecycleAccess.status === 'allowed')
    )
  }

  async function submitDealStageTransition(deal: SafeDeal) {
    if (
      lifecyclePendingAction ||
      dealLifecycleControllerRef.current ||
      !selectedTransitionStage
    ) {
      return
    }
    if (!hasLifecyclePermission(deal)) {
      setLifecycleError('You do not have permission to change this Deal\'s stage.')
      return
    }
    const transition = DEAL_STAGE_TRANSITIONS[deal.stage].find(
      (option) => option.stage === selectedTransitionStage,
    )
    if (!transition) {
      setLifecycleError('That stage transition is not available.')
      return
    }
    const reason = stageTransitionReason.trim()
    if (transition.reasonRequired && !reason) {
      setLifecycleError('Enter a reason for moving the Deal to an earlier stage.')
      return
    }
    if (!sessionToken) {
      onSessionExpired()
      return
    }

    const stage = transition.stage
    const controller = new AbortController()
    dealLifecycleControllerRef.current = controller
    setLifecyclePendingAction('transition')
    setLifecycleError('')
    try {
      const body = transition.reasonRequired ? { stage, reason } : { stage }
      const payload = await requestJson(
        `/deals/${encodeURIComponent(deal.id)}/stage`,
        {
          method: 'PATCH',
          token: sessionToken,
          body,
          signal: controller.signal,
        },
      )
      if (
        !isDealResponse(payload) ||
        payload.deal.id !== deal.id ||
        payload.deal.stage !== stage
      ) {
        throw new Error('The server returned an unexpected Deal stage response.')
      }
      if (
        controller.signal.aborted ||
        selectedDealIdRef.current !== deal.id
      ) {
        return
      }

      setDealDetail({ dealId: deal.id, status: 'loaded', deal: payload.deal })
      setLifecycleSuccess(`${deal.title} moved to ${payload.deal.stage}.`)
      setSelectedTransitionStage('')
      setStageTransitionReason('')
      setLifecycleError('')
      restoreLifecycleFocusRef.current = true
      refreshDealCollections()
    } catch (error) {
      if (
        controller.signal.aborted ||
        selectedDealIdRef.current !== deal.id
      ) {
        return
      }
      if (error instanceof ApiError && error.status === 401) {
        onSessionExpired()
        return
      }
      if (error instanceof ApiError && error.status === 403) {
        setLifecycleError('You do not have permission to change this Deal\'s stage.')
        return
      }
      if (error instanceof ApiError && error.status === 404) {
        setLifecycleError('This Deal is no longer available.')
        return
      }
      if (error instanceof ApiError && error.status === 409) {
        setLifecycleError('This Deal\'s stage has changed. Refresh the Deal and try again.')
        return
      }
      setLifecycleError(
        getDealRequestErrorMessage(
          error,
          'Unable to change the Deal stage. Check your connection and try again.',
        ),
      )
    } finally {
      if (
        !controller.signal.aborted &&
        selectedDealIdRef.current === deal.id &&
        dealLifecycleControllerRef.current === controller
      ) {
        dealLifecycleControllerRef.current = null
        setLifecyclePendingAction(null)
      }
    }
  }

  async function reopenClosedDeal(deal: SafeDeal) {
    if (lifecyclePendingAction || dealLifecycleControllerRef.current || !isManager) {
      return
    }
    if (deal.stage !== 'WON' && deal.stage !== 'LOST') return
    const originalStage = deal.stageBeforeClosure
    if (!originalStage || !isDealStage(originalStage)) {
      setLifecycleError(
        'This closed Deal does not have a valid stage to restore. Refresh the Deal details.',
      )
      return
    }
    if (!sessionToken) {
      onSessionExpired()
      return
    }

    const controller = new AbortController()
    dealLifecycleControllerRef.current = controller
    setLifecyclePendingAction('reopen')
    setLifecycleError('')
    try {
      const payload = await requestJson(
        `/deals/${encodeURIComponent(deal.id)}/reopen`,
        {
          method: 'POST',
          token: sessionToken,
          body: {},
          signal: controller.signal,
        },
      )
      if (
        !isDealResponse(payload) ||
        payload.deal.id !== deal.id ||
        payload.deal.stage !== originalStage ||
        payload.deal.stageBeforeClosure !== null
      ) {
        throw new Error('The server returned an unexpected reopened Deal response.')
      }
      if (
        controller.signal.aborted ||
        selectedDealIdRef.current !== deal.id
      ) {
        return
      }

      setDealDetail({ dealId: deal.id, status: 'loaded', deal: payload.deal })
      setLifecycleSuccess(`${deal.title} was reopened at ${payload.deal.stage}.`)
      setLifecycleError('')
      setSelectedTransitionStage('')
      setStageTransitionReason('')
      restoreLifecycleFocusRef.current = true
      refreshDealCollections()
    } catch (error) {
      if (
        controller.signal.aborted ||
        selectedDealIdRef.current !== deal.id
      ) {
        return
      }
      if (error instanceof ApiError && error.status === 401) {
        onSessionExpired()
        return
      }
      if (error instanceof ApiError && error.status === 403) {
        setLifecycleError('Only Managers can reopen closed Deals.')
        return
      }
      if (error instanceof ApiError && error.status === 404) {
        setLifecycleError('This Deal is no longer available.')
        return
      }
      if (error instanceof ApiError && error.status === 409) {
        setLifecycleError('This Deal has changed. Refresh the details and try again.')
        return
      }
      setLifecycleError(
        getDealRequestErrorMessage(
          error,
          'Unable to reopen the Deal. Check your connection and try again.',
        ),
      )
    } finally {
      if (
        !controller.signal.aborted &&
        selectedDealIdRef.current === deal.id &&
        dealLifecycleControllerRef.current === controller
      ) {
        dealLifecycleControllerRef.current = null
        setLifecyclePendingAction(null)
      }
    }
  }

  function canManageDealCollaborators(deal: SafeDeal): boolean {
    return (
      isManager ||
      deal.ownerSalesRepId.toLowerCase() === user.id.toLowerCase()
    )
  }

  async function addDealCollaborator(deal: SafeDeal) {
    if (
      collaboratorPendingAction ||
      dealCollaboratorActionControllerRef.current ||
      dealFormMode === 'edit' ||
      dealFormPending ||
      deletePending
    ) {
      return
    }
    if (!canManageDealCollaborators(deal)) {
      setCollaboratorError(
        'Only the Deal owner or a Manager can manage collaborators.',
      )
      return
    }
    if (!newCollaboratorSalesRepId) {
      setCollaboratorError('Select a Sales Rep to add.')
      return
    }
    if (
      newCollaboratorSalesRepId.toLowerCase() ===
      deal.ownerSalesRepId.toLowerCase()
    ) {
      setCollaboratorError('The Deal owner cannot be added as a collaborator.')
      return
    }
    const currentCollaborators =
      dealCollaborators?.dealId === deal.id &&
      dealCollaborators.ownerSalesRepId.toLowerCase() ===
        deal.ownerSalesRepId.toLowerCase() &&
      dealCollaborators.status === 'loaded'
        ? dealCollaborators.collaborators
        : null
    if (
      !currentCollaborators ||
      currentCollaborators.some(
        (collaborator) =>
          collaborator.salesRepId.toLowerCase() ===
          newCollaboratorSalesRepId.toLowerCase(),
      )
    ) {
      setCollaboratorError(
        currentCollaborators
          ? 'This Sales Rep is already a Deal collaborator.'
          : 'Wait for the collaborator list to load, then try again.',
      )
      return
    }
    const availableOptions =
      dealCollaboratorOptions?.dealId === deal.id &&
      dealCollaboratorOptions.ownerSalesRepId.toLowerCase() ===
        deal.ownerSalesRepId.toLowerCase() &&
      dealCollaboratorOptions.status === 'loaded'
        ? dealCollaboratorOptions.users
        : null
    const selectedSalesRep = availableOptions?.find(
      (salesRep) =>
        salesRep.id.toLowerCase() === newCollaboratorSalesRepId.toLowerCase(),
    )
    if (!selectedSalesRep) {
      setCollaboratorError('Select an eligible Sales Rep from the list.')
      return
    }
    if (!sessionToken) {
      onSessionExpired()
      return
    }

    const controller = new AbortController()
    dealCollaboratorActionControllerRef.current = controller
    setCollaboratorPendingAction({ type: 'add' })
    setCollaboratorError('')
    setCollaboratorSuccess('')
    try {
      const payload = await requestJson(
        `/deals/${encodeURIComponent(deal.id)}/collaborators`,
        {
          method: 'POST',
          expectedStatus: 201,
          token: sessionToken,
          body: {
            salesRepId: selectedSalesRep.id,
            permission: newCollaboratorPermission,
          },
          signal: controller.signal,
        },
      )
      if (
        controller.signal.aborted ||
        selectedDealIdRef.current !== deal.id ||
        selectedDealOwnerIdRef.current?.toLowerCase() !==
          deal.ownerSalesRepId.toLowerCase()
      ) {
        return
      }
      if (!isDealCollaboratorResponse(payload)) {
        setCollaboratorError(
          'The server returned an unexpected collaborator response. The list will refresh.',
        )
        setDealCollaborators({
          dealId: deal.id,
          ownerSalesRepId: deal.ownerSalesRepId,
          status: 'loading',
        })
        setDealCollaboratorRetry((attempt) => attempt + 1)
        return
      }
      if (
        payload.collaborator.salesRepId.toLowerCase() !==
          selectedSalesRep.id.toLowerCase() ||
        payload.collaborator.permission !== newCollaboratorPermission
      ) {
        setCollaboratorError(
          'The server returned an unexpected collaborator. The list will refresh.',
        )
        setDealCollaborators({
          dealId: deal.id,
          ownerSalesRepId: deal.ownerSalesRepId,
          status: 'loading',
        })
        setDealCollaboratorRetry((attempt) => attempt + 1)
        return
      }

      setCollaboratorSuccess(
        `${selectedSalesRep.name} was added with ${newCollaboratorPermission} permission.`,
      )
      setNewCollaboratorSalesRepId('')
      setNewCollaboratorPermission('VIEW')
      setDealCollaborators({
        dealId: deal.id,
        ownerSalesRepId: deal.ownerSalesRepId,
        status: 'loading',
      })
      setDealCollaboratorRetry((attempt) => attempt + 1)
      dealCollaboratorsHeadingRef.current?.focus()
    } catch (error) {
      if (
        controller.signal.aborted ||
        selectedDealIdRef.current !== deal.id ||
        selectedDealOwnerIdRef.current?.toLowerCase() !==
          deal.ownerSalesRepId.toLowerCase()
      ) {
        return
      }
      if (error instanceof ApiError && error.status === 401) {
        onSessionExpired()
        return
      }
      if (error instanceof ApiError && error.status === 403) {
        setCollaboratorError(
          'Only the Deal owner or a Manager can manage collaborators.',
        )
      } else if (error instanceof ApiError && error.status === 404) {
        setCollaboratorError('This Deal or Sales Rep is no longer available.')
      } else if (error instanceof ApiError && error.status === 409) {
        if (error.message.toLowerCase().includes('owner')) {
          setCollaboratorError(
            'The Deal owner cannot be added as a collaborator.',
          )
        } else if (error.message.toLowerCase().includes('already')) {
          setCollaboratorError(
            'This Sales Rep is already a Deal collaborator.',
          )
        } else {
          setCollaboratorError('This Deal has changed. Refresh and try again.')
        }
      } else {
        setCollaboratorError(
          getDealRequestErrorMessage(
            error,
            'Unable to add this collaborator. Check your connection and try again.',
          ),
        )
      }
    } finally {
      if (
        selectedDealIdRef.current === deal.id &&
        dealCollaboratorActionControllerRef.current === controller
      ) {
        dealCollaboratorActionControllerRef.current = null
        setCollaboratorPendingAction(null)
      }
    }
  }

  async function removeDealCollaborator(
    deal: SafeDeal,
    collaborator: SafeDealCollaborator,
    displayName: string,
  ) {
    if (
      collaboratorPendingAction ||
      dealCollaboratorActionControllerRef.current ||
      dealFormMode === 'edit' ||
      dealFormPending ||
      deletePending
    ) {
      return
    }
    if (!canManageDealCollaborators(deal)) {
      setCollaboratorError(
        'Only the Deal owner or a Manager can manage collaborators.',
      )
      return
    }
    if (
      collaborator.salesRepId.toLowerCase() ===
      deal.ownerSalesRepId.toLowerCase()
    ) {
      setCollaboratorError('The Deal owner is not a collaborator.')
      return
    }
    if (
      !window.confirm(
        `Remove ${displayName} from the Deal collaborators?`,
      )
    ) {
      return
    }
    if (!sessionToken) {
      onSessionExpired()
      return
    }

    const controller = new AbortController()
    dealCollaboratorActionControllerRef.current = controller
    setCollaboratorPendingAction({
      type: 'remove',
      salesRepId: collaborator.salesRepId,
    })
    setCollaboratorError('')
    setCollaboratorSuccess('')
    try {
      await requestJson(
        `/deals/${encodeURIComponent(deal.id)}/collaborators/${encodeURIComponent(collaborator.salesRepId)}`,
        {
          method: 'DELETE',
          expectedStatus: 204,
          token: sessionToken,
          signal: controller.signal,
        },
      )
      if (
        controller.signal.aborted ||
        selectedDealIdRef.current !== deal.id ||
        selectedDealOwnerIdRef.current?.toLowerCase() !==
          deal.ownerSalesRepId.toLowerCase()
      ) {
        return
      }

      setCollaboratorSuccess(`${displayName} was removed from this Deal.`)
      setDealCollaborators({
        dealId: deal.id,
        ownerSalesRepId: deal.ownerSalesRepId,
        status: 'loading',
      })
      setDealCollaboratorRetry((attempt) => attempt + 1)
      dealCollaboratorsHeadingRef.current?.focus()
    } catch (error) {
      if (
        controller.signal.aborted ||
        selectedDealIdRef.current !== deal.id ||
        selectedDealOwnerIdRef.current?.toLowerCase() !==
          deal.ownerSalesRepId.toLowerCase()
      ) {
        return
      }
      if (error instanceof ApiError && error.status === 401) {
        onSessionExpired()
        return
      }
      if (error instanceof ApiError && error.status === 403) {
        setCollaboratorError(
          'Only the Deal owner or a Manager can manage collaborators.',
        )
      } else if (error instanceof ApiError && error.status === 404) {
        setCollaboratorError('This Deal is no longer available.')
      } else if (error instanceof ApiError && error.status === 409) {
        setCollaboratorError('This Deal has changed. Refresh and try again.')
      } else {
        setCollaboratorError(
          getDealRequestErrorMessage(
            error,
            'Unable to remove this collaborator. The list was not changed. Try again.',
          ),
        )
      }
    } finally {
      if (
        selectedDealIdRef.current === deal.id &&
        dealCollaboratorActionControllerRef.current === controller
      ) {
        dealCollaboratorActionControllerRef.current = null
        setCollaboratorPendingAction(null)
      }
    }
  }

  function renderDealForm(editingDeal?: SafeDeal) {
    if (!dealFormMode) return null
    const isEditing = dealFormMode === 'edit'
    const currentCompanyName =
      selectedDealCompanyName ??
      companyOptions?.find((company) => company.id === editingDeal?.companyId)?.name ??
      `Company ${editingDeal?.companyId ?? ''}`
    const hasCurrentCompanyOption =
      Boolean(editingDeal) &&
      !availableDealCompanies.some((company) => company.id === editingDeal?.companyId)

    return (
      <section
        aria-labelledby="deal-form-heading"
        className="mb-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"
      >
        <h2 className="text-lg font-semibold text-slate-900" id="deal-form-heading">
          {isEditing ? 'Edit Deal' : 'Create Deal'}
        </h2>
        <form
          className="mt-5 space-y-5"
          noValidate
          onSubmit={(event) => {
            void submitDealForm(event, editingDeal)
          }}
        >
          <div className="grid gap-5 md:grid-cols-2">
            <div>
              <label
                className="block text-sm font-medium text-slate-700"
                htmlFor="deal-title"
              >
                Deal title <span aria-hidden="true">*</span>
              </label>
              <input
                aria-describedby={dealFormFieldErrors.title ? 'deal-title-error' : undefined}
                aria-invalid={Boolean(dealFormFieldErrors.title)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm text-slate-900 shadow-sm focus:border-blue-500 focus:outline-none focus:ring-4 focus:ring-blue-100"
                id="deal-title"
                onChange={(event) => {
                  setDealTitle(event.target.value)
                  clearDealFormFieldError('title')
                }}
                ref={dealTitleInputRef}
                required
                value={dealTitle}
              />
              {dealFormFieldErrors.title && (
                <p className="mt-1 text-sm text-rose-700" id="deal-title-error">
                  {dealFormFieldErrors.title}
                </p>
              )}
            </div>

            <div>
              <label
                className="block text-sm font-medium text-slate-700"
                htmlFor="deal-value"
              >
                Value <span aria-hidden="true">*</span>
              </label>
              <input
                aria-describedby={dealFormFieldErrors.value ? 'deal-value-error' : undefined}
                aria-invalid={Boolean(dealFormFieldErrors.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm text-slate-900 shadow-sm focus:border-blue-500 focus:outline-none focus:ring-4 focus:ring-blue-100"
                id="deal-value"
                inputMode="decimal"
                onChange={(event) => {
                  setDealValue(event.target.value)
                  clearDealFormFieldError('value')
                }}
                required
                type="text"
                value={dealValue}
              />
              {dealFormFieldErrors.value && (
                <p className="mt-1 text-sm text-rose-700" id="deal-value-error">
                  {dealFormFieldErrors.value}
                </p>
              )}
            </div>

            <div>
              <label
                className="block text-sm font-medium text-slate-700"
                htmlFor="deal-expected-close-date"
              >
                Expected close date <span aria-hidden="true">*</span>
              </label>
              <input
                aria-describedby={
                  dealFormFieldErrors.expectedCloseDate
                    ? 'deal-expected-close-date-error'
                    : undefined
                }
                aria-invalid={Boolean(dealFormFieldErrors.expectedCloseDate)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm text-slate-900 shadow-sm focus:border-blue-500 focus:outline-none focus:ring-4 focus:ring-blue-100"
                id="deal-expected-close-date"
                onChange={(event) => {
                  setDealExpectedCloseDate(event.target.value)
                  clearDealFormFieldError('expectedCloseDate')
                }}
                required
                type="date"
                value={dealExpectedCloseDate}
              />
              {dealFormFieldErrors.expectedCloseDate && (
                <p
                  className="mt-1 text-sm text-rose-700"
                  id="deal-expected-close-date-error"
                >
                  {dealFormFieldErrors.expectedCloseDate}
                </p>
              )}
            </div>

            <div>
              <label
                className="block text-sm font-medium text-slate-700"
                htmlFor="deal-company"
              >
                Company <span aria-hidden="true">*</span>
              </label>
              <select
                aria-describedby={
                  dealFormFieldErrors.companyId ? 'deal-company-error' : undefined
                }
                aria-invalid={Boolean(dealFormFieldErrors.companyId)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 shadow-sm focus:border-blue-500 focus:outline-none focus:ring-4 focus:ring-blue-100 disabled:cursor-not-allowed disabled:bg-slate-50"
                disabled={dealFormPending || companyOptionsLoading || !companyOptions}
                id="deal-company"
                onChange={(event) => {
                  setDealCompanyId(event.target.value)
                  clearDealFormFieldError('companyId')
                }}
                required
                value={dealCompanyId}
              >
                {!isEditing && <option value="">Select an active Company</option>}
                {hasCurrentCompanyOption && editingDeal && (
                  <option value={editingDeal.companyId}>{currentCompanyName}</option>
                )}
                {availableDealCompanies.map((company) => (
                  <option key={company.id} value={company.id}>
                    {company.name}
                  </option>
                ))}
              </select>
              {dealFormFieldErrors.companyId && (
                <p className="mt-1 text-sm text-rose-700" id="deal-company-error">
                  {dealFormFieldErrors.companyId}
                </p>
              )}
              {companyOptionsLoading && (
                <p aria-live="polite" className="mt-1 text-sm text-slate-500" role="status">
                  Loading Company options…
                </p>
              )}
              {companyOptionsError && (
                <div
                  className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800"
                  role="alert"
                >
                  <span>{companyOptionsError}</span>
                  <button
                    className="font-semibold underline underline-offset-2"
                    onClick={retryCompanyOptions}
                    type="button"
                  >
                    Retry
                  </button>
                </div>
              )}
              {!companyOptionsLoading &&
                companyOptions &&
                availableDealCompanies.length === 0 &&
                !hasCurrentCompanyOption && (
                  <p className="mt-1 text-sm text-slate-600">
                    No active Companies are available.
                  </p>
                )}
            </div>

            {isManager && (
              <div>
                <label
                  className="block text-sm font-medium text-slate-700"
                  htmlFor="deal-owner-sales-rep"
                >
                  Owner Sales Rep <span aria-hidden="true">*</span>
                </label>
                <select
                  aria-describedby={
                    dealFormFieldErrors.ownerSalesRepId
                      ? 'deal-owner-sales-rep-error'
                      : undefined
                  }
                  aria-invalid={Boolean(dealFormFieldErrors.ownerSalesRepId)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 shadow-sm focus:border-blue-500 focus:outline-none focus:ring-4 focus:ring-blue-100 disabled:cursor-not-allowed disabled:bg-slate-50"
                  disabled={
                    dealFormPending ||
                    salesRepOptionsLoading ||
                    !salesRepOptions ||
                    salesRepOptions.length === 0
                  }
                  id="deal-owner-sales-rep"
                  onChange={(event) => {
                    setDealOwnerSalesRepId(event.target.value)
                    clearDealFormFieldError('ownerSalesRepId')
                  }}
                  required={!isEditing}
                  value={dealOwnerSalesRepId}
                >
                  {!isEditing && <option value="">Select a Sales Rep</option>}
                  {isEditing &&
                    editingDeal &&
                    !salesRepOptions?.some(
                      (salesRep) => salesRep.id === editingDeal.ownerSalesRepId,
                    ) && (
                      <option value={editingDeal.ownerSalesRepId}>
                        Current owner ({editingDeal.ownerSalesRepId})
                      </option>
                    )}
                  {salesRepOptions?.map((salesRep) => (
                    <option key={salesRep.id} value={salesRep.id}>
                      {salesRep.name} ({salesRep.email})
                    </option>
                  ))}
                </select>
                {dealFormFieldErrors.ownerSalesRepId && (
                  <p
                    className="mt-1 text-sm text-rose-700"
                    id="deal-owner-sales-rep-error"
                  >
                    {dealFormFieldErrors.ownerSalesRepId}
                  </p>
                )}
                {salesRepOptionsLoading && (
                  <p aria-live="polite" className="mt-1 text-sm text-slate-500" role="status">
                    Loading Sales Rep options…
                  </p>
                )}
                {salesRepOptionsError && (
                  <div
                    className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800"
                    role="alert"
                  >
                    <span>{salesRepOptionsError}</span>
                    <button
                      className="font-semibold underline underline-offset-2"
                      onClick={retrySalesRepOptions}
                      type="button"
                    >
                      Retry
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {dealFormError && (
            <p
              className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
              role="alert"
            >
              {dealFormError}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-3">
            <button
              className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 focus:outline-none focus:ring-4 focus:ring-blue-100 disabled:cursor-not-allowed disabled:opacity-60"
              disabled={dealFormPending}
              onClick={closeDealForm}
              type="button"
            >
              Cancel
            </button>
            <button
              className="rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-800 focus:outline-none focus:ring-4 focus:ring-blue-200 disabled:cursor-not-allowed disabled:bg-blue-400"
              disabled={dealFormPending}
              type="submit"
            >
              {dealFormPending
                ? isEditing
                  ? 'Saving Deal…'
                  : 'Creating Deal…'
                : isEditing
                  ? 'Save changes'
                  : 'Create Deal'}
            </button>
          </div>
        </form>
      </section>
    )
  }

  function renderDealDetails(deal: SafeDeal) {
    const companyName =
      selectedDealCompanyName ??
      companyOptions?.find((company) => company.id === deal.companyId)?.name ??
      'Company name unavailable'
    const canDelete = isManager || deal.ownerSalesRepId === user.id
    const canManageLifecycle = hasLifecyclePermission(deal)
    const lifecycleAccess =
      dealLifecycleAccess?.dealId === deal.id &&
      dealLifecycleAccess.ownerSalesRepId.toLowerCase() ===
        deal.ownerSalesRepId.toLowerCase()
        ? dealLifecycleAccess
        : null
    const closed = deal.stage === 'WON' || deal.stage === 'LOST'
    const validTransitions = DEAL_STAGE_TRANSITIONS[deal.stage]
    const selectedTransition = validTransitions.find(
      (transition) => transition.stage === selectedTransitionStage,
    )
    const terminalTransition =
      selectedTransitionStage === 'WON' || selectedTransitionStage === 'LOST'
    const lifecyclePending = lifecyclePendingAction !== null
    const canManageCollaborators = canManageDealCollaborators(deal)
    const matchingCollaborators =
      dealCollaborators?.dealId === deal.id &&
      dealCollaborators.ownerSalesRepId.toLowerCase() ===
        deal.ownerSalesRepId.toLowerCase()
        ? dealCollaborators
        : null
    const matchingCollaboratorOptions =
      dealCollaboratorOptions?.dealId === deal.id &&
      dealCollaboratorOptions.ownerSalesRepId.toLowerCase() ===
        deal.ownerSalesRepId.toLowerCase()
        ? dealCollaboratorOptions
        : null
    const visibleCollaborators =
      matchingCollaborators?.status === 'loaded'
        ? matchingCollaborators.collaborators.filter(
            (collaborator) =>
              collaborator.salesRepId.toLowerCase() !==
              deal.ownerSalesRepId.toLowerCase(),
          )
        : []
    const collaboratorDirectory = new Map<string, SalesRepOption>()
    collaboratorDirectory.set(user.id.toLowerCase(), user)
    if (matchingCollaboratorOptions?.status === 'loaded') {
      for (const salesRep of matchingCollaboratorOptions.users) {
        collaboratorDirectory.set(salesRep.id.toLowerCase(), salesRep)
      }
    }
    const ownerDisplay = collaboratorDirectory.get(
      deal.ownerSalesRepId.toLowerCase(),
    )
    const availableCollaboratorOptions =
      matchingCollaboratorOptions?.status === 'loaded'
        ? matchingCollaboratorOptions.users.filter(
            (salesRep) =>
              !visibleCollaborators.some(
                (collaborator) =>
                  collaborator.salesRepId.toLowerCase() ===
                  salesRep.id.toLowerCase(),
              ),
          )
        : []

    return (
      <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8">
        <div className="flex flex-wrap justify-end gap-3">
          <button
            className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 focus:outline-none focus:ring-4 focus:ring-blue-100 disabled:cursor-not-allowed disabled:opacity-60"
            disabled={
              dealFormPending ||
              deletePending ||
              lifecyclePending ||
              collaboratorPendingAction !== null ||
              deleteConfirmationOpen ||
              Boolean(selectedTransitionStage)
            }
            onClick={() => openEditDeal(deal)}
            ref={editDealButtonRef}
            type="button"
          >
            Edit Deal
          </button>
          {canDelete && (
            <button
              className="rounded-lg border border-rose-300 px-4 py-2.5 text-sm font-semibold text-rose-800 transition hover:bg-rose-50 focus:outline-none focus:ring-4 focus:ring-rose-100 disabled:cursor-not-allowed disabled:opacity-60"
              disabled={
                dealFormPending ||
                deletePending ||
                lifecyclePending ||
                collaboratorPendingAction !== null ||
                deleteConfirmationOpen ||
                Boolean(selectedTransitionStage)
              }
              onClick={openDeleteConfirmation}
              ref={deleteDealButtonRef}
              type="button"
            >
              Delete Deal
            </button>
          )}
        </div>

        {dealSuccess && (
          <p
            aria-live="polite"
            className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
            role="status"
          >
            {dealSuccess}
          </p>
        )}

        {lifecycleSuccess && (
          <p
            aria-live="polite"
            className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
            role="status"
          >
            {lifecycleSuccess}
          </p>
        )}

        {deleteConfirmationOpen && canDelete && (
          <section
            aria-labelledby="delete-deal-confirmation-heading"
            className="mt-5 rounded-xl border border-rose-200 bg-rose-50 p-4 sm:p-6"
          >
            <h2
              className="text-lg font-semibold text-slate-900"
              id="delete-deal-confirmation-heading"
            >
              Delete this Deal?
            </h2>
            <p className="mt-2 text-sm leading-6 text-slate-700">
              Deleting this Deal removes it from normal views. This action cannot be undone.
            </p>
            {deleteError && (
              <p
                className="mt-4 rounded-lg border border-rose-300 bg-white px-4 py-3 text-sm text-rose-800"
                role="alert"
              >
                {deleteError}
              </p>
            )}
            <div className="mt-5 flex flex-wrap justify-end gap-3">
              <button
                className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 focus:outline-none focus:ring-4 focus:ring-blue-100 disabled:cursor-not-allowed disabled:opacity-60"
                disabled={deletePending}
                onClick={closeDeleteConfirmation}
                type="button"
              >
                Cancel
              </button>
              <button
                className="rounded-lg bg-rose-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-rose-800 focus:outline-none focus:ring-4 focus:ring-rose-200 disabled:cursor-not-allowed disabled:opacity-60"
                disabled={deletePending}
                onClick={() => void deleteDeal(deal)}
                ref={deleteConfirmButtonRef}
                type="button"
              >
                {deletePending ? 'Deleting…' : 'Confirm delete'}
              </button>
            </div>
          </section>
        )}

        {!deleteConfirmationOpen && (
          <section
            aria-labelledby="deal-lifecycle-heading"
            className="mt-6 border-t border-slate-100 pt-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2
                  className="text-base font-semibold text-slate-900 focus:outline-none"
                  id="deal-lifecycle-heading"
                  ref={dealLifecycleHeadingRef}
                  tabIndex={-1}
                >
                  Deal lifecycle
                </h2>
                <p className="mt-2 text-sm text-slate-600">
                  Current stage:{' '}
                  <span className="inline-flex rounded-full bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-800">
                    {deal.stage}
                  </span>
                </p>
              </div>
              {closed && isManager && (
                <button
                  className="rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-800 focus:outline-none focus:ring-4 focus:ring-blue-200 disabled:cursor-not-allowed disabled:opacity-60"
                  disabled={
                    lifecyclePending ||
                    dealFormPending ||
                    deletePending ||
                    dealFormMode === 'edit'
                  }
                  onClick={() => void reopenClosedDeal(deal)}
                  ref={reopenDealButtonRef}
                  type="button"
                >
                  {lifecyclePendingAction === 'reopen'
                    ? 'Reopening Deal…'
                    : 'Reopen Deal'}
                </button>
              )}
            </div>

            {!closed && canManageLifecycle && validTransitions.length > 0 && (
              <div className="mt-5 max-w-xl space-y-4">
                <div>
                  <label
                    className="block text-sm font-medium text-slate-700"
                    htmlFor="deal-next-stage"
                  >
                    Move to stage
                  </label>
                  <select
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 shadow-sm focus:border-blue-500 focus:outline-none focus:ring-4 focus:ring-blue-100 disabled:cursor-not-allowed disabled:bg-slate-50"
                    disabled={
                      lifecyclePending ||
                      dealFormPending ||
                      deletePending ||
                      dealFormMode === 'edit'
                    }
                    id="deal-next-stage"
                    onChange={(event) => {
                      setSelectedTransitionStage(
                        event.target.value as DealRecordStage | '',
                      )
                      setStageTransitionReason('')
                      setLifecycleError('')
                    }}
                    ref={stageTransitionSelectRef}
                    value={selectedTransitionStage}
                  >
                    <option value="">Select a valid next stage</option>
                    {validTransitions.map((transition) => (
                      <option key={transition.stage} value={transition.stage}>
                        {transition.stage}
                      </option>
                    ))}
                  </select>
                </div>

                {selectedTransition?.reasonRequired && (
                  <div>
                    <label
                      className="block text-sm font-medium text-slate-700"
                      htmlFor="deal-stage-reason"
                    >
                      Reason for moving backward <span aria-hidden="true">*</span>
                    </label>
                    <textarea
                      aria-describedby={
                        lifecycleError ? 'deal-lifecycle-error' : undefined
                      }
                      aria-invalid={Boolean(lifecycleError)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm text-slate-900 shadow-sm focus:border-blue-500 focus:outline-none focus:ring-4 focus:ring-blue-100"
                      id="deal-stage-reason"
                      onChange={(event) => {
                        setStageTransitionReason(event.target.value)
                        setLifecycleError('')
                      }}
                      required
                      rows={3}
                      value={stageTransitionReason}
                    />
                  </div>
                )}

                {terminalTransition && selectedTransition && (
                  <section
                    aria-labelledby="deal-stage-confirmation-heading"
                    className="rounded-xl border border-amber-200 bg-amber-50 p-4"
                  >
                    <h3
                      className="font-semibold text-slate-900"
                      id="deal-stage-confirmation-heading"
                    >
                      Confirm closing this Deal
                    </h3>
                    <p className="mt-1 text-sm text-slate-700">
                      Mark <strong>{deal.title}</strong> as {selectedTransition.stage}?
                      Closed Deals cannot use normal stage transitions.
                    </p>
                    <div className="mt-4 flex flex-wrap justify-end gap-3">
                      <button
                        className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 focus:outline-none focus:ring-4 focus:ring-blue-100 disabled:cursor-not-allowed disabled:opacity-60"
                        disabled={lifecyclePending}
                        onClick={() => {
                          restoreLifecycleFocusRef.current = true
                          setSelectedTransitionStage('')
                          setStageTransitionReason('')
                          setLifecycleError('')
                        }}
                        type="button"
                      >
                        Cancel
                      </button>
                      <button
                        className="rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-800 focus:outline-none focus:ring-4 focus:ring-blue-200 disabled:cursor-not-allowed disabled:opacity-60"
                        disabled={lifecyclePending}
                        onClick={() => void submitDealStageTransition(deal)}
                        ref={stageTransitionConfirmButtonRef}
                        type="button"
                      >
                        {lifecyclePendingAction === 'transition'
                          ? 'Updating stage…'
                          : `Confirm ${selectedTransition.stage}`}
                      </button>
                    </div>
                  </section>
                )}

                {!terminalTransition && selectedTransition && (
                  <div className="flex flex-wrap justify-end gap-3">
                    <button
                      className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 focus:outline-none focus:ring-4 focus:ring-blue-100 disabled:cursor-not-allowed disabled:opacity-60"
                      disabled={lifecyclePending}
                      onClick={() => {
                        restoreLifecycleFocusRef.current = true
                        setSelectedTransitionStage('')
                        setStageTransitionReason('')
                        setLifecycleError('')
                      }}
                      type="button"
                    >
                      Cancel
                    </button>
                    <button
                      className="rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-800 focus:outline-none focus:ring-4 focus:ring-blue-200 disabled:cursor-not-allowed disabled:opacity-60"
                      disabled={lifecyclePending}
                      onClick={() => void submitDealStageTransition(deal)}
                      type="button"
                    >
                      {lifecyclePendingAction === 'transition'
                        ? 'Updating stage…'
                        : 'Update stage'}
                    </button>
                  </div>
                )}
              </div>
            )}

            {!closed && !canManageLifecycle && (
              <>
                {(!lifecycleAccess || lifecycleAccess.status === 'checking') && (
                  <p
                    aria-live="polite"
                    className="mt-4 text-sm text-slate-500"
                    role="status"
                  >
                    Checking your Deal lifecycle permissions…
                  </p>
                )}
                {lifecycleAccess?.status === 'denied' && (
                  <p className="mt-4 text-sm text-slate-500">
                    Only Deal owners, Managers, and collaborators with EDIT permission
                    can change this Deal’s stage.
                  </p>
                )}
                {lifecycleAccess?.status === 'error' && (
                  <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
                    <p role="alert">{lifecycleAccess.message}</p>
                    <button
                      className="mt-3 rounded-lg border border-rose-300 bg-white px-3 py-1.5 font-semibold text-rose-800 transition hover:bg-rose-100 focus:outline-none focus:ring-4 focus:ring-rose-200"
                      onClick={() => retryDealLifecycleAccess(deal)}
                      type="button"
                    >
                      Retry permission check
                    </button>
                  </div>
                )}
              </>
            )}
            {closed && !isManager && (
              <p className="mt-4 text-sm text-slate-500">
                This Deal is closed. Only Managers can reopen it.
              </p>
            )}
            {lifecyclePendingAction && (
              <p aria-live="polite" className="mt-3 text-sm text-slate-500" role="status">
                {lifecyclePendingAction === 'reopen'
                  ? 'Reopening Deal…'
                  : 'Updating Deal stage…'}
              </p>
            )}
            {lifecycleError && (
              <p
                className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
                id="deal-lifecycle-error"
                role="alert"
              >
                {lifecycleError}
              </p>
            )}
          </section>
        )}

        {!deleteConfirmationOpen && (
          <section
            aria-labelledby="deal-collaborators-heading"
            className="mt-6 border-t border-slate-100 pt-6"
          >
            <div className="mb-5">
              <h2
                className="text-base font-semibold text-slate-900 focus:outline-none"
                id="deal-collaborators-heading"
                ref={dealCollaboratorsHeadingRef}
                tabIndex={-1}
              >
                Collaborators
              </h2>
              <p className="mt-2 text-sm text-slate-600">
                Only Deal-specific collaborators are shown. Company collaborators
                do not grant access to this Deal.
              </p>
            </div>

            <div className="mb-5 rounded-xl border border-blue-100 bg-blue-50 px-4 py-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-blue-800">
                Deal owner · not a collaborator
              </p>
              <p className="mt-1 text-sm font-semibold text-slate-900">
                {ownerDisplay?.name ??
                  `Sales Rep (${deal.ownerSalesRepId})`}
              </p>
              <p className="mt-1 text-sm text-slate-600">
                {ownerDisplay?.email ?? deal.ownerSalesRepId}
              </p>
            </div>

            {(!matchingCollaborators ||
              matchingCollaborators.status === 'loading') && (
              <p
                aria-live="polite"
                className="rounded-xl border border-slate-200 px-4 py-5 text-sm text-slate-600"
                role="status"
              >
                Loading Deal collaborators…
              </p>
            )}
            {matchingCollaborators?.status === 'error' && (
              <div
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
                role="alert"
              >
                <span>{matchingCollaborators.message}</span>
                <button
                  className="rounded-md px-3 py-1.5 font-semibold underline underline-offset-2 focus:outline-none focus:ring-4 focus:ring-rose-200"
                  onClick={() =>
                    retryDealLifecycleAccess(deal, 'collaborators')
                  }
                  type="button"
                >
                  Retry collaborator list
                </button>
              </div>
            )}
            {matchingCollaborators?.status === 'loaded' &&
              visibleCollaborators.length === 0 && (
                <p className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-5 text-sm text-slate-600">
                  No Deal collaborators have been added.
                </p>
              )}
            {matchingCollaborators?.status === 'loaded' &&
              visibleCollaborators.length > 0 && (
                <ul className="space-y-3">
                  {visibleCollaborators.map((collaborator) => {
                    const salesRep = collaboratorDirectory.get(
                      collaborator.salesRepId.toLowerCase(),
                    )
                    const displayName =
                      salesRep?.name ??
                      `Sales Rep (${collaborator.salesRepId})`
                    const removing =
                      collaboratorPendingAction?.type === 'remove' &&
                      collaboratorPendingAction.salesRepId.toLowerCase() ===
                        collaborator.salesRepId.toLowerCase()

                    return (
                      <li
                        className="flex flex-col gap-3 rounded-xl border border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between"
                        key={collaborator.salesRepId}
                      >
                        <div className="min-w-0">
                          <p className="break-words text-sm font-semibold text-slate-900">
                            {displayName}
                          </p>
                          <p className="mt-1 break-all text-sm text-slate-600">
                            {salesRep?.email ?? 'Contact details unavailable'}
                          </p>
                          <p className="mt-2 text-sm text-slate-700">
                            <span className="font-semibold">
                              {collaborator.permission}
                            </span>
                            {' — '}
                            {collaborator.permission === 'VIEW'
                              ? 'Can view this Deal.'
                              : 'Can view and edit this Deal and use available stage transitions.'}
                          </p>
                        </div>
                        {canManageCollaborators && (
                          <button
                            aria-label={`Remove ${displayName} from this Deal`}
                            className="shrink-0 rounded-lg border border-rose-300 px-3 py-2 text-sm font-semibold text-rose-800 transition hover:bg-rose-50 focus:outline-none focus:ring-4 focus:ring-rose-100 disabled:cursor-not-allowed disabled:opacity-60"
                            disabled={
                              collaboratorPendingAction !== null ||
                              dealFormMode === 'edit' ||
                              dealFormPending ||
                              deletePending
                            }
                            onClick={() =>
                              void removeDealCollaborator(
                                deal,
                                collaborator,
                                displayName,
                              )
                            }
                            type="button"
                          >
                            {removing ? 'Removing…' : 'Remove'}
                          </button>
                        )}
                      </li>
                    )
                  })}
                </ul>
              )}

            {collaboratorError && (
              <p
                className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
                role="alert"
              >
                {collaboratorError}
              </p>
            )}
            {collaboratorSuccess && (
              <p
                aria-live="polite"
                className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
                role="status"
              >
                {collaboratorSuccess}
              </p>
            )}

            {canManageCollaborators && (
              <div className="mt-6 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:p-5">
                <h3 className="font-semibold text-slate-900">
                  Add a Deal collaborator
                </h3>
                <p className="mt-1 text-sm text-slate-600">
                  VIEW allows viewing the Deal. EDIT allows viewing, editing, and
                  available stage transitions. The Deal owner cannot be added here.
                </p>

                {matchingCollaboratorOptions?.status === 'error' && (
                  <div
                    className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-white px-4 py-3 text-sm text-rose-800"
                    role="alert"
                  >
                    <span>{matchingCollaboratorOptions.message}</span>
                    <button
                      className="rounded-md px-3 py-1.5 font-semibold underline underline-offset-2 focus:outline-none focus:ring-4 focus:ring-rose-200"
                      onClick={() => {
                        setDealCollaboratorOptions({
                          dealId: deal.id,
                          ownerSalesRepId: deal.ownerSalesRepId,
                          status: 'loading',
                        })
                        setDealCollaboratorOptionsRetry(
                          (attempt) => attempt + 1,
                        )
                        dealCollaboratorsHeadingRef.current?.focus()
                      }}
                      type="button"
                    >
                      Retry Sales Rep lookup
                    </button>
                  </div>
                )}

                {(!matchingCollaboratorOptions ||
                  matchingCollaboratorOptions.status === 'loading') && (
                  <p
                    aria-live="polite"
                    className="mt-4 text-sm text-slate-600"
                    role="status"
                  >
                    Loading eligible Sales Reps…
                  </p>
                )}

                {matchingCollaboratorOptions?.status === 'loaded' && (
                  <div className="mt-4 grid gap-4 sm:grid-cols-2">
                    <div>
                      <label
                        className="block text-sm font-medium text-slate-700"
                        htmlFor="deal-collaborator-sales-rep"
                      >
                        Sales Rep
                      </label>
                      <select
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 shadow-sm focus:border-blue-500 focus:outline-none focus:ring-4 focus:ring-blue-100 disabled:cursor-not-allowed disabled:bg-slate-100"
                        disabled={
                          collaboratorPendingAction !== null ||
                          dealFormMode === 'edit' ||
                          dealFormPending ||
                          deletePending ||
                          matchingCollaborators?.status !== 'loaded' ||
                          availableCollaboratorOptions.length === 0
                        }
                        id="deal-collaborator-sales-rep"
                        onChange={(event) => {
                          setNewCollaboratorSalesRepId(event.target.value)
                          setCollaboratorError('')
                        }}
                        value={newCollaboratorSalesRepId}
                      >
                        <option value="">Select a Sales Rep</option>
                        {availableCollaboratorOptions.map((salesRep) => (
                          <option key={salesRep.id} value={salesRep.id}>
                            {salesRep.name} ({salesRep.email})
                          </option>
                        ))}
                      </select>
                      {availableCollaboratorOptions.length === 0 && (
                        <p className="mt-2 text-sm text-slate-500">
                          No eligible Sales Reps are available to add.
                        </p>
                      )}
                    </div>
                    <div>
                      <label
                        className="block text-sm font-medium text-slate-700"
                        htmlFor="deal-collaborator-permission"
                      >
                        Permission
                      </label>
                      <select
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 shadow-sm focus:border-blue-500 focus:outline-none focus:ring-4 focus:ring-blue-100 disabled:cursor-not-allowed disabled:bg-slate-100"
                        disabled={collaboratorPendingAction !== null}
                        id="deal-collaborator-permission"
                        onChange={(event) => {
                          setNewCollaboratorPermission(
                            event.target.value === 'EDIT' ? 'EDIT' : 'VIEW',
                          )
                          setCollaboratorError('')
                        }}
                        value={newCollaboratorPermission}
                      >
                        <option value="VIEW">VIEW — view only</option>
                        <option value="EDIT">EDIT — view and edit</option>
                      </select>
                    </div>
                    <div className="sm:col-span-2 sm:flex sm:justify-end">
                      <button
                        className="w-full rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-800 focus:outline-none focus:ring-4 focus:ring-blue-200 disabled:cursor-not-allowed disabled:bg-blue-400 sm:w-auto"
                        disabled={
                          collaboratorPendingAction !== null ||
                          dealFormMode === 'edit' ||
                          dealFormPending ||
                          deletePending ||
                          matchingCollaborators?.status !== 'loaded' ||
                          availableCollaboratorOptions.length === 0 ||
                          !newCollaboratorSalesRepId
                        }
                        onClick={() => void addDealCollaborator(deal)}
                        type="button"
                      >
                        {collaboratorPendingAction?.type === 'add'
                          ? 'Adding collaborator…'
                          : 'Add collaborator'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>
        )}

        {dealFormMode === 'edit' && renderDealForm(deal)}

        {!deleteConfirmationOpen && (
          <dl className="mt-7 grid gap-x-6 gap-y-4 border-t border-slate-100 pt-6 sm:grid-cols-2">
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Deal title
              </dt>
              <dd className="mt-1 break-words text-sm text-slate-800">{deal.title}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Company
              </dt>
              <dd className="mt-1 break-words text-sm text-slate-800">{companyName}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Value
              </dt>
              <dd className="mt-1 text-sm text-slate-800">${deal.value}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Expected close date
              </dt>
              <dd className="mt-1 text-sm text-slate-800">
                <time dateTime={deal.expectedCloseDate}>
                  {formatExpectedCloseDate(deal.expectedCloseDate)} UTC
                </time>
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Stage
              </dt>
              <dd className="mt-1 text-sm text-slate-800">{deal.stage}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Owner Sales Rep ID
              </dt>
              <dd className="mt-1 break-all font-mono text-xs text-slate-800">
                {deal.ownerSalesRepId}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Created
              </dt>
              <dd className="mt-1 text-sm text-slate-800">
                <time dateTime={deal.createdAt}>{formatCompanyDate(deal.createdAt)}</time>
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Updated
              </dt>
              <dd className="mt-1 text-sm text-slate-800">
                <time dateTime={deal.updatedAt}>{formatCompanyDate(deal.updatedAt)}</time>
              </dd>
            </div>
          </dl>
        )}
      </article>
    )
  }

  if (selectedDealId) {
    const matchingDetail =
      dealDetail?.dealId === selectedDealId ? dealDetail : null
    return (
      <section aria-labelledby="deal-details-heading">
        <button
          className="mb-6 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 focus:outline-none focus:ring-4 focus:ring-blue-100 disabled:cursor-not-allowed disabled:opacity-60"
          disabled={
            dealFormPending || deletePending || lifecyclePendingAction !== null
          }
          onClick={returnToDealsList}
          type="button"
        >
          <span aria-hidden="true" className="mr-2">←</span>
          {view === 'pipeline' ? 'Back to Pipeline' : 'Back to Deals'}
        </button>
        <h1
          className="mb-6 break-words text-2xl font-bold tracking-tight text-slate-900 focus:outline-none sm:text-3xl"
          id="deal-details-heading"
          ref={dealDetailsHeadingRef}
          tabIndex={-1}
        >
          {matchingDetail?.status === 'loaded' ? matchingDetail.deal.title : 'Deal details'}
        </h1>
        {matchingDetail?.status === 'loading' && (
          <div
            aria-live="polite"
            className="rounded-xl border border-slate-200 bg-white px-6 py-10 text-center text-sm text-slate-600 shadow-sm"
            role="status"
          >
            Loading Deal details…
          </div>
        )}
        {matchingDetail?.status === 'error' && (
          <div
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
            role="alert"
          >
            <span>{matchingDetail.message}</span>
            <button
              className="rounded-md px-3 py-1.5 font-semibold underline underline-offset-2"
              onClick={retryDealDetails}
              type="button"
            >
              Retry
            </button>
          </div>
        )}
        {matchingDetail?.status === 'loaded' && renderDealDetails(matchingDetail.deal)}
        {!matchingDetail && (
          <div
            aria-live="polite"
            className="rounded-xl border border-slate-200 bg-white px-6 py-10 text-center text-sm text-slate-600 shadow-sm"
            role="status"
          >
            Loading Deal details…
          </div>
        )}
      </section>
    )
  }

  return (
    <section aria-labelledby="deals-heading">
      <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-blue-700">
            {view === 'pipeline' ? 'Sales workspace' : 'Directory'}
          </p>
          <h1
            className="mt-1 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl"
            id="deals-heading"
            ref={dealsHeadingRef}
            tabIndex={-1}
          >
            {view === 'pipeline' ? 'Pipeline' : 'Deals'}
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            {view === 'pipeline'
              ? 'Track accessible Deals across every lifecycle stage.'
              : 'Deals available to your account.'}
          </p>
        </div>
        <button
          aria-expanded={dealFormMode === 'create'}
          className="rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-800 focus:outline-none focus:ring-4 focus:ring-blue-200 disabled:cursor-not-allowed disabled:opacity-60"
          disabled={dealFormPending || bulkActionPending}
          onClick={dealFormMode === 'create' ? closeDealForm : openCreateDeal}
          ref={createDealButtonRef}
          type="button"
        >
          {dealFormMode === 'create' ? 'Close Deal form' : 'Create Deal'}
        </button>
      </div>

      {dealSuccess && (
        <p
          aria-live="polite"
          className="mb-6 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
          role="status"
        >
          {dealSuccess}
        </p>
      )}
      {deleteSuccess && (
        <p
          aria-live="polite"
          className="mb-6 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
          role="status"
        >
          {deleteSuccess}
        </p>
      )}

      {dealFormMode === 'create' && renderDealForm()}

      <section
        aria-label="Deal search and filters"
        className="mb-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
      >
        <form
          className="flex flex-wrap items-end gap-4"
          onSubmit={(event) => {
            event.preventDefault()
            setAppliedSearch(searchInput.trim())
            setPage(1)
          }}
        >
          <div className="min-w-[14rem] flex-1">
            <label
              className="block text-sm font-medium text-slate-700"
              htmlFor="deal-search"
            >
              Search Deals
            </label>
            <input
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm text-slate-900 shadow-sm focus:border-blue-500 focus:outline-none focus:ring-4 focus:ring-blue-100"
              disabled={bulkActionPending}
              id="deal-search"
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Title or Company"
              type="search"
              value={searchInput}
            />
          </div>
          <button
            className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 focus:outline-none focus:ring-4 focus:ring-blue-100"
            disabled={bulkActionPending}
            type="submit"
          >
            Search
          </button>
          <div>
            <label
              className="block text-sm font-medium text-slate-700"
              htmlFor="deal-company-filter"
            >
              Company
            </label>
            <select
              className="mt-1 min-w-44 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 shadow-sm focus:border-blue-500 focus:outline-none focus:ring-4 focus:ring-blue-100"
              disabled={bulkActionPending}
              id="deal-company-filter"
              onChange={(event) => {
                setCompanyFilter(event.target.value)
                setPage(1)
              }}
              value={companyFilter}
            >
              <option value="">All Companies</option>
              {companyOptions?.map((company) => (
                <option key={company.id} value={company.id}>
                  {company.name}{company.archivedAt ? ' (Archived)' : ''}
                </option>
              ))}
            </select>
          </div>
          {view === 'deals' && (
            <div>
              <label
                className="block text-sm font-medium text-slate-700"
                htmlFor="deal-stage-filter"
              >
                Stage
              </label>
              <select
                className="mt-1 min-w-40 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 shadow-sm focus:border-blue-500 focus:outline-none focus:ring-4 focus:ring-blue-100"
                disabled={bulkActionPending}
                id="deal-stage-filter"
                onChange={(event) => {
                  setStageFilter(event.target.value)
                  setPage(1)
                }}
                value={stageFilter}
              >
                <option value="">All stages</option>
                {DEAL_STAGE_VALUES.map((stage) => (
                  <option key={stage} value={stage}>{stage}</option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label
              className="block text-sm font-medium text-slate-700"
              htmlFor="deal-owner-filter"
            >
              Owner
            </label>
            <select
              className="mt-1 min-w-44 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 shadow-sm focus:border-blue-500 focus:outline-none focus:ring-4 focus:ring-blue-100"
              disabled={bulkActionPending}
              id="deal-owner-filter"
              onChange={(event) => {
                setOwnerFilter(event.target.value)
                setPage(1)
              }}
              value={ownerFilter}
            >
              <option value="">All owners</option>
              {isManager
                ? salesRepOptions?.map((salesRep) => (
                    <option key={salesRep.id} value={salesRep.id}>
                      {salesRep.name}
                    </option>
                  ))
                : knownOwnerIds.map((ownerId) => (
                    <option key={ownerId} value={ownerId}>
                      {ownerId === user.id ? 'You' : ownerId}
                    </option>
                  ))}
            </select>
          </div>
          <div>
            <label
              className="block text-sm font-medium text-slate-700"
              htmlFor="deal-sort-by"
            >
              Sort by
            </label>
            <select
              className="mt-1 min-w-44 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 shadow-sm focus:border-blue-500 focus:outline-none focus:ring-4 focus:ring-blue-100"
              disabled={bulkActionPending}
              id="deal-sort-by"
              onChange={(event) => {
                setSortBy(event.target.value as DealSortBy)
                setPage(1)
              }}
              value={sortBy}
            >
              <option value="updatedAt">Last updated</option>
              <option value="value">Value</option>
              <option value="expectedCloseDate">Expected close date</option>
            </select>
          </div>
          <div>
            <label
              className="block text-sm font-medium text-slate-700"
              htmlFor="deal-sort-order"
            >
              Order
            </label>
            <select
              className="mt-1 min-w-32 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 shadow-sm focus:border-blue-500 focus:outline-none focus:ring-4 focus:ring-blue-100"
              disabled={bulkActionPending}
              id="deal-sort-order"
              onChange={(event) => {
                setSortOrder(event.target.value as 'asc' | 'desc')
                setPage(1)
              }}
              value={sortOrder}
            >
              <option value="desc">Descending</option>
              <option value="asc">Ascending</option>
            </select>
          </div>
        </form>
        {(companyOptionsLoading || companyOptionsError) && (
          <div className="mt-4">
            {companyOptionsLoading && (
              <p aria-live="polite" className="text-sm text-slate-500" role="status">
                Loading Company filters…
              </p>
            )}
            {companyOptionsError && (
              <div
                className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800"
                role="alert"
              >
                <span>{companyOptionsError}</span>
                <button
                  className="font-semibold underline underline-offset-2"
                  onClick={retryCompanyOptions}
                  type="button"
                >
                  Retry Companies
                </button>
              </div>
            )}
          </div>
        )}
        {isManager && (salesRepOptionsLoading || salesRepOptionsError) && (
          <div className="mt-4">
            {salesRepOptionsLoading && (
              <p aria-live="polite" className="text-sm text-slate-500" role="status">
                Loading Owner filters…
              </p>
            )}
            {salesRepOptionsError && (
              <div
                className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800"
                role="alert"
              >
                <span>{salesRepOptionsError}</span>
                <button
                  className="font-semibold underline underline-offset-2"
                  onClick={retrySalesRepOptions}
                  type="button"
                >
                  Retry Sales Reps
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      {view === 'pipeline' ? (
        <div
          aria-label="Deal pipeline by stage"
          className="-mx-4 overflow-x-auto px-4 pb-4 sm:mx-0 sm:px-0"
          role="region"
          tabIndex={0}
        >
          <div className="flex min-w-max items-start gap-4">
            {PIPELINE_STAGES.map((stage) => {
              const column = pipelineColumns[stage]
              const columnMatches = column.queryKey === pipelineFilterQueryString
              const stageDeals = columnMatches ? column.deals : []
              const stageLoading = !columnMatches || column.loading
              const stageError = columnMatches ? column.error : ''
              const stagePagination = columnMatches ? column.pagination : null

              return (
                <section
                  aria-labelledby={`pipeline-stage-${stage}`}
                  className="w-[18rem] shrink-0 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:w-80"
                  key={stage}
                >
                  <div className="mb-4 flex items-start justify-between gap-3">
                    <h2
                      className="text-base font-semibold text-slate-900"
                      id={`pipeline-stage-${stage}`}
                    >
                      {stage}
                    </h2>
                    <span className="rounded-full bg-white px-2.5 py-1 text-xs font-semibold tabular-nums text-slate-600">
                      {stagePagination
                        ? `${stagePagination.total.toLocaleString()} Deals`
                        : stageLoading
                          ? 'Loading…'
                          : stageError
                            ? 'Unavailable'
                            : '0 Deals'}
                    </span>
                  </div>

                  {stageError && (
                    <div
                      className="mb-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"
                      role="alert"
                    >
                      <p>{stageError}</p>
                      <button
                        className="mt-2 font-semibold underline underline-offset-2 focus:outline-none focus:ring-2 focus:ring-rose-300"
                        disabled={stageLoading}
                        onClick={() => retryPipelineStage(stage)}
                        type="button"
                      >
                        Retry this stage
                      </button>
                    </div>
                  )}

                  {stageLoading && stageDeals.length === 0 && (
                    <p
                      aria-live="polite"
                      className="rounded-lg bg-white px-4 py-6 text-center text-sm text-slate-500"
                      role="status"
                    >
                      Loading {stage.toLowerCase()} Deals…
                    </p>
                  )}

                  {!stageLoading && !stageError && stageDeals.length === 0 && (
                    <p
                      aria-live="polite"
                      className="rounded-lg bg-white px-4 py-6 text-center text-sm text-slate-500"
                      role="status"
                    >
                      No Deals in this stage.
                    </p>
                  )}

                  {stageDeals.length > 0 && (
                    <>
                      <ul className="space-y-3">
                        {stageDeals.map((deal) => {
                          const ownerName =
                            salesRepOptions?.find(
                              (salesRep) =>
                                salesRep.id.toLowerCase() ===
                                deal.ownerSalesRepId.toLowerCase(),
                            )?.name ??
                            (deal.ownerSalesRepId.toLowerCase() ===
                            user.id.toLowerCase()
                              ? 'You'
                              : deal.ownerSalesRepId)

                          return (
                            <li key={deal.id}>
                              <button
                                className="w-full rounded-lg border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:border-blue-300 hover:shadow focus:outline-none focus:ring-4 focus:ring-blue-100"
                                onClick={() => selectDeal(deal)}
                                ref={(element) => {
                                  if (element) {
                                    dealListButtonRefs.current.set(deal.id, element)
                                  } else {
                                    dealListButtonRefs.current.delete(deal.id)
                                  }
                                }}
                                type="button"
                              >
                                <span className="block truncate text-sm font-semibold text-slate-900">
                                  {deal.title}
                                </span>
                                <span className="mt-1 block truncate text-xs text-slate-600">
                                  {deal.companyName ?? 'Company unavailable'}
                                </span>
                                <span className="mt-3 block text-base font-semibold tabular-nums text-slate-900">
                                  ${deal.value}
                                </span>
                                <span className="mt-3 block space-y-1 text-xs text-slate-500">
                                  <span className="block">Owner: {ownerName}</span>
                                  <span className="block">
                                    Expected close:{' '}
                                    <time dateTime={deal.expectedCloseDate}>
                                      {formatExpectedCloseDate(
                                        deal.expectedCloseDate,
                                      )}{' '}
                                      UTC
                                    </time>
                                  </span>
                                </span>
                              </button>
                            </li>
                          )
                        })}
                      </ul>
                      {stagePagination && (
                        <p className="mt-3 text-xs text-slate-500">
                          Showing {stageDeals.length.toLocaleString()} of{' '}
                          {stagePagination.total.toLocaleString()}
                        </p>
                      )}
                    </>
                  )}

                  {stageLoading && stageDeals.length > 0 && (
                    <p
                      aria-live="polite"
                      className="mt-3 text-sm text-slate-500"
                      role="status"
                    >
                      Loading more Deals…
                    </p>
                  )}

                  {stagePagination &&
                    stagePagination.page < stagePagination.totalPages &&
                    !stageLoading &&
                    !stageError && (
                      <button
                        className="mt-4 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-100 focus:outline-none focus:ring-4 focus:ring-blue-100 disabled:cursor-not-allowed disabled:opacity-60"
                        disabled={stageLoading}
                        onClick={() => retryPipelineStage(stage)}
                        type="button"
                      >
                        Load More Deals
                      </button>
                    )}
                </section>
              )
            })}
          </div>
        </div>
      ) : (
        <>
          {dealsError && (
            <div
              className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
              role="alert"
            >
              <span>{dealsError}</span>
              <button
                className="rounded-md px-3 py-1.5 font-semibold underline underline-offset-2"
                onClick={retryDeals}
                type="button"
              >
                Retry
              </button>
            </div>
          )}
          {dealsLoading && (
            <p
              aria-live="polite"
              className="mb-4 text-sm text-slate-500"
              role="status"
            >
              {deals ? 'Refreshing Deals…' : 'Loading Deals…'}
            </p>
          )}
          {pagination && (
            <p className="mb-3 text-sm text-slate-600">
              {pagination.total.toLocaleString()} total Deals
            </p>
          )}
          {view === 'deals' && (
            <section
              aria-labelledby="bulk-deal-actions-heading"
              className="mb-5 space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2
                    className="text-base font-semibold text-slate-900"
                    id="bulk-deal-actions-heading"
                  >
                    Bulk Deal actions
                  </h2>
                  <p aria-live="polite" className="mt-1 text-sm text-slate-600" role="status">
                    {currentSelectedDealIds.length} Deal
                    {currentSelectedDealIds.length === 1 ? '' : 's'} selected on
                    this page.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <label className="inline-flex items-center gap-2 text-sm font-medium text-slate-700">
                    <input
                      aria-label="Select all Deals on this page"
                      checked={allVisibleDealsSelected}
                      className="h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-500"
                      disabled={
                        !hasCurrentDealPage ||
                        (deals?.length ?? 0) === 0 ||
                        bulkActionPending
                      }
                      onChange={() => {
                        if (!deals || !hasCurrentDealPage) return
                        const visibleIds = new Set(
                          deals.map((deal) => deal.id.toLowerCase()),
                        )
                        const nextIds = allVisibleDealsSelected
                          ? currentSelectedDealIds.filter(
                              (dealId) => !visibleIds.has(dealId.toLowerCase()),
                            )
                          : uniqueDealIds([
                              ...currentSelectedDealIds,
                              ...deals.map((deal) => deal.id),
                            ])
                        setBulkSelection({
                          queryKey: bulkSelectionQueryKey,
                          dealIds: nextIds,
                        })
                        setBulkActionError('')
                        setBulkActionResult(null)
                        setBulkStageTarget('')
                      }}
                      type="checkbox"
                    />
                    Select all visible
                  </label>
                  <button
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 focus:outline-none focus:ring-4 focus:ring-blue-100 disabled:cursor-not-allowed disabled:opacity-50"
                    disabled={currentSelectedDealIds.length === 0 || bulkActionPending}
                    onClick={() => {
                      setBulkSelection({
                        queryKey: bulkSelectionQueryKey,
                        dealIds: [],
                      })
                      setBulkStageTarget('')
                      setBulkActionError('')
                      setBulkActionResult(null)
                    }}
                    type="button"
                  >
                    Clear selection
                  </button>
                </div>
              </div>

              <div className="flex flex-col gap-3 border-t border-slate-100 pt-4 sm:flex-row sm:items-end">
                {isManager && (
                  <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-end">
                    <div className="min-w-[14rem] flex-1">
                      <label
                        className="block text-sm font-medium text-slate-700"
                        htmlFor="bulk-deal-owner"
                      >
                        Reassign selected Deals to
                      </label>
                      <select
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 shadow-sm focus:border-blue-500 focus:outline-none focus:ring-4 focus:ring-blue-100 disabled:cursor-not-allowed disabled:opacity-60"
                        disabled={
                          currentSelectedDealIds.length === 0 ||
                          !hasCurrentDealPage ||
                          salesRepOptionsLoading ||
                          !salesRepOptions?.length ||
                          bulkActionPending
                        }
                        id="bulk-deal-owner"
                        onChange={(event) => setBulkOwnerSalesRepId(event.target.value)}
                        value={bulkOwnerSalesRepId}
                      >
                        <option value="">Select a Sales Rep</option>
                        {salesRepOptions?.map((salesRep) => (
                          <option key={salesRep.id} value={salesRep.id}>
                            {salesRep.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <button
                      className="rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-800 focus:outline-none focus:ring-4 focus:ring-blue-200 disabled:cursor-not-allowed disabled:opacity-50"
                      disabled={
                        currentSelectedDealIds.length === 0 ||
                        !bulkOwnerSalesRepId ||
                        !salesRepOptions?.some(
                          (salesRep) => salesRep.id === bulkOwnerSalesRepId,
                        ) ||
                        bulkActionPending
                      }
                      onClick={() =>
                        void runBulkOperation('reassign', bulkOwnerSalesRepId)
                      }
                      type="button"
                    >
                      {bulkActionPending ? 'Processing…' : 'Reassign Deals'}
                    </button>
                    {salesRepOptions?.length === 0 && (
                      <p className="text-sm text-slate-600">
                        No Sales Rep accounts are available to assign.
                      </p>
                    )}
                  </div>
                )}
                <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-end">
                  <div className="min-w-[14rem] flex-1">
                    <label
                      className="block text-sm font-medium text-slate-700"
                      htmlFor="bulk-deal-stage"
                    >
                      Advance selected Deals to
                    </label>
                    <select
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 shadow-sm focus:border-blue-500 focus:outline-none focus:ring-4 focus:ring-blue-100 disabled:cursor-not-allowed disabled:opacity-60"
                      disabled={
                        currentSelectedDealIds.length === 0 ||
                        commonForwardBulkStages.length === 0 ||
                        bulkActionPending
                      }
                      id="bulk-deal-stage"
                      onChange={(event) => {
                        const nextStage = DEAL_STAGE_VALUES.find(
                          (stage) => stage === event.target.value,
                        )
                        setBulkStageTarget(
                          nextStage &&
                            commonForwardBulkStages.some(
                              (stage) => stage === nextStage,
                            )
                            ? nextStage
                            : '',
                        )
                      }}
                      value={
                        commonForwardBulkStages.some(
                          (stage) => stage === bulkStageTarget,
                        )
                          ? bulkStageTarget
                          : ''
                      }
                    >
                      <option value="">Select a valid forward stage</option>
                      {commonForwardBulkStages.map((stage) => (
                        <option key={stage} value={stage}>{stage}</option>
                      ))}
                    </select>
                  </div>
                  <button
                    className="rounded-lg bg-slate-800 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-900 focus:outline-none focus:ring-4 focus:ring-slate-300 disabled:cursor-not-allowed disabled:opacity-50"
                    disabled={
                      currentSelectedDealIds.length === 0 ||
                      !commonForwardBulkStages.some(
                        (stage) => stage === bulkStageTarget,
                      ) ||
                      bulkActionPending
                    }
                    onClick={() =>
                      void runBulkOperation('stage', bulkStageTarget)
                    }
                    type="button"
                  >
                    {bulkActionPending ? 'Processing…' : 'Advance stage'}
                  </button>
                </div>
              </div>
              {currentSelectedDeals.length > 0 &&
                commonForwardBulkStages.length === 0 && (
                  <p className="text-sm text-slate-600">
                    The selected Deals do not share a valid forward stage. Select
                    Deals that can all advance to the same stage; closed Deals
                    cannot be advanced.
                  </p>
                )}

              {bulkActionPending && (
                <p aria-live="polite" className="text-sm text-slate-600" role="status">
                  Processing the selected Deals…
                </p>
              )}
              {bulkActionError && (
                <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800" role="alert">
                  {bulkActionError}
                </p>
              )}
              {currentBulkActionResult && (
                <div
                  aria-live="polite"
                  className={
                    currentBulkActionResult.summary.rejectionCount > 0
                      ? 'rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900'
                      : 'rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900'
                  }
                  role={
                    currentBulkActionResult.summary.rejectionCount > 0
                      ? 'alert'
                      : 'status'
                  }
                >
                  <p className="font-semibold">
                    {currentBulkActionResult.summary.successCount} succeeded;{' '}
                    {currentBulkActionResult.summary.rejectionCount} failed.
                    {currentBulkActionResult.summary.rejectionCount > 0 &&
                      ' Failed Deals remain selected.'}
                  </p>
                  <ul className="mt-2 space-y-1">
                    {currentBulkActionResult.results.map((result) => {
                      const dealTitle =
                        deals?.find(
                          (deal) =>
                            deal.id.toLowerCase() === result.dealId.toLowerCase(),
                        )?.title ?? `Deal ${result.dealId}`
                      return (
                        <li key={result.dealId}>
                          <span className="font-medium">{dealTitle}:</span>{' '}
                          {result.status === 'succeeded'
                            ? result.changed
                              ? 'Completed successfully.'
                              : 'No change was needed.'
                            : result.error.message}
                        </li>
                      )
                    })}
                  </ul>
                </div>
              )}
            </section>
          )}
          {deals && deals.length > 0 && (
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <ul className="divide-y divide-slate-100">
                {deals.map((deal) => (
                  <li className="p-4 sm:p-5" key={deal.id}>
                    <div className="flex items-start gap-3">
                      {view === 'deals' && (
                        <input
                          aria-label={`Select Deal ${deal.title}`}
                          checked={selectedDealIdSet.has(deal.id.toLowerCase())}
                          className="mt-1 h-4 w-4 shrink-0 rounded border-slate-300 text-blue-700 focus:ring-blue-500"
                          disabled={!hasCurrentDealPage || bulkActionPending}
                          onChange={(event) => {
                            setBulkSelection((current) => {
                              const selectedIds =
                                current.queryKey === bulkSelectionQueryKey
                                  ? current.dealIds
                                  : []
                              const nextIds = selectedIds.filter(
                                (dealId) =>
                                  dealId.toLowerCase() !== deal.id.toLowerCase(),
                              )
                              if (event.target.checked) nextIds.push(deal.id)
                              return {
                                queryKey: bulkSelectionQueryKey,
                                dealIds: uniqueDealIds(nextIds),
                              }
                            })
                            setBulkActionError('')
                            setBulkActionResult(null)
                            setBulkStageTarget('')
                          }}
                          type="checkbox"
                        />
                      )}
                      <button
                        aria-label={`View details for ${deal.title}`}
                        className="w-full min-w-0 rounded-lg text-left focus:outline-none focus:ring-4 focus:ring-blue-100"
                        onClick={() => selectDeal(deal)}
                        ref={(element) => {
                          if (element) dealListButtonRefs.current.set(deal.id, element)
                          else dealListButtonRefs.current.delete(deal.id)
                        }}
                        type="button"
                      >
                        <span className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                          <span className="min-w-0">
                            <span className="block truncate text-base font-semibold text-slate-900">
                              {deal.title}
                            </span>
                            <span className="mt-1 block truncate text-sm text-slate-600">
                              {deal.companyName ?? 'Company unavailable'}
                            </span>
                          </span>
                          <span className="shrink-0 text-sm font-semibold text-slate-800">
                            ${deal.value}
                          </span>
                        </span>
                        <span className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-xs text-slate-500">
                          <span>Stage: {deal.stage}</span>
                          <span>
                            Expected close:{' '}
                            <time dateTime={deal.expectedCloseDate}>
                              {formatExpectedCloseDate(deal.expectedCloseDate)} UTC
                            </time>
                          </span>
                          <span>Owner ID: {deal.ownerSalesRepId}</span>
                          <span>
                            Updated:{' '}
                            <time dateTime={deal.updatedAt}>
                              {formatCompanyDate(deal.updatedAt)}
                            </time>
                          </span>
                        </span>
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-4 py-4 sm:px-5">
                <div className="flex items-center gap-3">
                  <button
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 focus:outline-none focus:ring-4 focus:ring-blue-100 disabled:cursor-not-allowed disabled:opacity-50"
                    disabled={page <= 1 || dealsLoading || bulkActionPending}
                    onClick={() =>
                      setPage((current) => Math.max(1, current - 1))
                    }
                    type="button"
                  >
                    Previous
                  </button>
                  <span className="text-sm tabular-nums text-slate-600">
                    Page {pagination?.page ?? page} of{' '}
                    {pagination?.totalPages ?? 0}
                  </span>
                  <button
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 focus:outline-none focus:ring-4 focus:ring-blue-100 disabled:cursor-not-allowed disabled:opacity-50"
                    disabled={
                      dealsLoading ||
                      bulkActionPending ||
                      !pagination ||
                      pagination.page >= pagination.totalPages
                    }
                    onClick={() => setPage((current) => current + 1)}
                    type="button"
                  >
                    Next
                  </button>
                </div>
              </div>
            </div>
          )}
          {!dealsLoading && !dealsError && deals?.length === 0 && (
            <p
              aria-live="polite"
              className="rounded-xl border border-slate-200 bg-white px-6 py-10 text-center text-sm text-slate-600 shadow-sm"
              role="status"
            >
              No Deals match the current search and filters.
            </p>
          )}
          {!deals && !dealsLoading && !dealsError && (
            <p
              aria-live="polite"
              className="rounded-xl border border-slate-200 bg-white px-6 py-10 text-center text-sm text-slate-600 shadow-sm"
              role="status"
            >
              Deals are not available yet.
            </p>
          )}
        </>
      )}
    </section>
  )
}

type CollaboratorListState =
  | { status: 'loading' }
  | { status: 'loaded'; collaborators: SafeDealCollaborator[] }
  | { status: 'error'; message: string }

type CollaboratorOptionsState =
  | { status: 'loading' }
  | { status: 'loaded'; users: SalesRepOption[] }
  | { status: 'error'; message: string }

interface CollaboratorResourceCardBaseProps {
  user: SafeUser
  sessionToken: string | null
  salesRepDirectory: SalesRepOption[] | null
  onSessionExpired: () => void
  onOpenCompany: (companyId: string) => void
  onOpenDeal: (deal: SafeDealListItem) => void
  onResourceUnavailable: (kind: 'company' | 'deal', resourceId: string) => void
}

type CollaboratorResourceCardProps = CollaboratorResourceCardBaseProps &
  (
    | { kind: 'company'; resource: CompanyRecord }
    | { kind: 'deal'; resource: SafeDealListItem }
  )

function collaboratorRequestError(
  error: unknown,
  kind: 'company' | 'deal',
  action: 'list' | 'options' | 'add' | 'remove',
): string {
  if (error instanceof ApiError) {
    if (error.status === 403) {
      return action === 'list'
        ? 'You no longer have permission to view this collaborator list.'
        : 'Only Managers and resource owners can manage collaborators.'
    }
    if (error.status === 404) {
      return `This ${kind === 'company' ? 'Company' : 'Deal'} is no longer available to you.`
    }
    if (error.status === 409 && action === 'add') {
      return 'This Sales Rep is already a collaborator or owns this resource. Refresh the list and try again.'
    }
  }
  return getNetworkErrorMessage(
    error,
    action === 'list'
      ? 'Unable to load collaborators. Check your connection and try again.'
      : action === 'options'
        ? 'Unable to load eligible Sales Reps. Check your connection and try again.'
        : action === 'add'
          ? 'Unable to add this collaborator. Check your connection and try again.'
          : 'Unable to remove this collaborator. Check your connection and try again.',
  )
}

function resourceIsUnavailable(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    (error.status === 403 || error.status === 404)
  )
}

function CollaboratorResourceCard(props: CollaboratorResourceCardProps) {
  const { kind, resource, user, sessionToken, salesRepDirectory, onSessionExpired } =
    props
  const resourceId = resource.id
  const ownerSalesRepId = resource.ownerSalesRepId
  const isManager = user.role === 'MANAGER'
  const canManage = isManager || user.id.toLowerCase() === ownerSalesRepId.toLowerCase()
  const [collaboratorList, setCollaboratorList] =
    useState<CollaboratorListState>({ status: 'loading' })
  const [listRetry, setListRetry] = useState(0)
  const [optionsState, setOptionsState] =
    useState<CollaboratorOptionsState>({ status: 'loading' })
  const [optionsRetry, setOptionsRetry] = useState(0)
  const [addOpen, setAddOpen] = useState(false)
  const [selectedSalesRepId, setSelectedSalesRepId] = useState('')
  const [newPermission, setNewPermission] = useState<'VIEW' | 'EDIT'>('VIEW')
  const [pendingAction, setPendingAction] = useState<string | null>(null)
  const [actionError, setActionError] = useState('')
  const [actionSuccess, setActionSuccess] = useState('')
  const resourceHeadingRef = useRef<HTMLHeadingElement | null>(null)
  const addToggleRef = useRef<HTMLButtonElement | null>(null)
  const restoreAddFocusRef = useRef(false)
  const actionControllerRef = useRef<AbortController | null>(null)

  const displayName =
    kind === 'company' ? resource.name : resource.title
  const ownerOption = salesRepDirectory?.find(
    (option) => option.id.toLowerCase() === ownerSalesRepId.toLowerCase(),
  )
  const ownerIsCurrentUser =
    user.id.toLowerCase() === ownerSalesRepId.toLowerCase()
  const ownerName =
    ownerOption?.name ??
    (ownerIsCurrentUser ? user.name : `Sales Rep (${ownerSalesRepId})`)
  const ownerEmail = ownerOption?.email ?? (ownerIsCurrentUser ? user.email : null)
  const currentCollaborators =
    collaboratorList.status === 'loaded'
      ? collaboratorList.collaborators.filter(
          (collaborator) =>
            collaborator.salesRepId.toLowerCase() !== ownerSalesRepId.toLowerCase(),
        )
      : []
  const currentCollaboratorIds = new Set(
    currentCollaborators.map((collaborator) => collaborator.salesRepId.toLowerCase()),
  )
  const eligibleUsers =
    optionsState.status === 'loaded'
      ? optionsState.users.filter(
          (option) =>
            option.id.toLowerCase() !== ownerSalesRepId.toLowerCase() &&
            !currentCollaboratorIds.has(option.id.toLowerCase()),
        )
      : []

  useEffect(() => {
    if (
      collaboratorList.status !== 'loaded' ||
      optionsState.status !== 'loaded'
    ) {
      return
    }
    const availableUsers = optionsState.users.filter(
      (option) =>
        option.id.toLowerCase() !== ownerSalesRepId.toLowerCase() &&
        !collaboratorList.collaborators.some(
          (collaborator) =>
            collaborator.salesRepId.toLowerCase() === option.id.toLowerCase(),
        ),
    )
    setSelectedSalesRepId((current) =>
      availableUsers.some((option) => option.id === current)
        ? current
        : availableUsers[0]?.id ?? '',
    )
  }, [collaboratorList, optionsState, ownerSalesRepId])

  useEffect(() => {
    if (!sessionToken) {
      setCollaboratorList({
        status: 'error',
        message: 'Your session is unavailable. Sign in again to continue.',
      })
      return
    }

    let active = true
    const controller = new AbortController()
    setCollaboratorList({ status: 'loading' })
    const path = `/${kind === 'company' ? 'companies' : 'deals'}/${encodeURIComponent(resourceId)}/collaborators`

    void (async () => {
      try {
        const payload = await requestJson(path, {
          token: sessionToken,
          signal: controller.signal,
        })
        const validResponse =
          kind === 'company'
            ? isCompanyCollaboratorsResponse(payload)
              ? payload
              : null
            : isDealCollaboratorsResponse(payload)
              ? payload
              : null
        if (!validResponse) {
          throw new Error('The server returned an unexpected collaborators response.')
        }
        if (active && !controller.signal.aborted) {
          setCollaboratorList({
            status: 'loaded',
            collaborators: validResponse.collaborators,
          })
        }
      } catch (error) {
        if (!active || controller.signal.aborted) return
        if (error instanceof ApiError && error.status === 401) {
          onSessionExpired()
          return
        }
        if (resourceIsUnavailable(error)) {
          props.onResourceUnavailable(kind, resourceId)
        }
        setCollaboratorList({
          status: 'error',
          message: collaboratorRequestError(error, kind, 'list'),
        })
      }
    })()

    return () => {
      active = false
      controller.abort()
    }
  }, [kind, resourceId, ownerSalesRepId, sessionToken, listRetry, onSessionExpired])

  useEffect(() => {
    if (!addOpen || !canManage) return
    if (!sessionToken) {
      setOptionsState({
        status: 'error',
        message: 'Your session is unavailable. Sign in again to continue.',
      })
      return
    }

    let active = true
    const controller = new AbortController()
    setOptionsState({ status: 'loading' })
    const path = `/${kind === 'company' ? 'companies' : 'deals'}/${encodeURIComponent(resourceId)}/collaborator-options`

    void (async () => {
      try {
        const payload = await requestJson(path, {
          token: sessionToken,
          signal: controller.signal,
        })
        const validResponse =
          kind === 'company'
            ? isCompanyCollaboratorOptionsResponse(payload, ownerSalesRepId)
              ? payload
              : null
            : isDealCollaboratorOptionsResponse(payload, ownerSalesRepId)
              ? payload
              : null
        if (!validResponse) {
          throw new Error('The server returned unexpected eligible Sales Rep options.')
        }
        if (active && !controller.signal.aborted) {
          setOptionsState({ status: 'loaded', users: validResponse.users })
        }
      } catch (error) {
        if (!active || controller.signal.aborted) return
        if (error instanceof ApiError && error.status === 401) {
          onSessionExpired()
          return
        }
        if (resourceIsUnavailable(error)) {
          props.onResourceUnavailable(kind, resourceId)
        }
        setOptionsState({
          status: 'error',
          message: collaboratorRequestError(error, kind, 'options'),
        })
      }
    })()

    return () => {
      active = false
      controller.abort()
    }
  }, [
    addOpen,
    canManage,
    kind,
    resourceId,
    ownerSalesRepId,
    sessionToken,
    optionsRetry,
    onSessionExpired,
  ])

  useEffect(() => {
    if (!addOpen && restoreAddFocusRef.current) {
      restoreAddFocusRef.current = false
      addToggleRef.current?.focus()
    }
  }, [addOpen])

  useEffect(() => {
    actionControllerRef.current?.abort()
    actionControllerRef.current = null
    setPendingAction(null)
    return () => {
      actionControllerRef.current?.abort()
      actionControllerRef.current = null
    }
  }, [kind, resourceId, ownerSalesRepId, sessionToken])

  function closeAddForm() {
    restoreAddFocusRef.current = true
    setAddOpen(false)
    setActionError('')
  }

  async function addCollaborator(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (
      !canManage ||
      !sessionToken ||
      collaboratorList.status !== 'loaded' ||
      !selectedSalesRepId ||
      pendingAction !== null ||
      actionControllerRef.current
    ) {
      return
    }

    const normalizedSalesRepId = selectedSalesRepId.toLowerCase()
    if (
      normalizedSalesRepId === ownerSalesRepId.toLowerCase() ||
      currentCollaboratorIds.has(normalizedSalesRepId)
    ) {
      setActionError(
        'The resource owner cannot be added, and this Sales Rep is already a collaborator.',
      )
      return
    }

    const controller = new AbortController()
    actionControllerRef.current = controller
    setPendingAction('add')
    setActionError('')
    setActionSuccess('')
    try {
      const path = `/${kind === 'company' ? 'companies' : 'deals'}/${encodeURIComponent(resourceId)}/collaborators`
      const payload = await requestJson(path, {
        method: 'POST',
        expectedStatus: 201,
        token: sessionToken,
        signal: controller.signal,
        body: { salesRepId: selectedSalesRepId, permission: newPermission },
      })
      if (
        !isDealCollaboratorResponse(payload) ||
        payload.collaborator.salesRepId.toLowerCase() !== normalizedSalesRepId ||
        payload.collaborator.permission !== newPermission
      ) {
        throw new Error('The server returned an unexpected collaborator response.')
      }
      if (controller.signal.aborted || actionControllerRef.current !== controller) return
      setActionSuccess(`${displayName} collaborator added successfully.`)
      restoreAddFocusRef.current = true
      setAddOpen(false)
      setListRetry((attempt) => attempt + 1)
    } catch (error) {
      if (controller.signal.aborted) return
      if (error instanceof ApiError && error.status === 401) {
        onSessionExpired()
        return
      }
      if (resourceIsUnavailable(error)) {
        props.onResourceUnavailable(kind, resourceId)
      }
      setActionError(collaboratorRequestError(error, kind, 'add'))
    } finally {
      if (actionControllerRef.current === controller) {
        actionControllerRef.current = null
        setPendingAction(null)
      }
    }
  }

  async function removeCollaborator(collaborator: SafeDealCollaborator, name: string) {
    if (
      !canManage ||
      !sessionToken ||
      pendingAction !== null ||
      actionControllerRef.current
    ) {
      return
    }
    const resourceType = kind === 'company' ? 'Company' : 'Deal'
    if (
      !window.confirm(
        `Remove ${name} from ${resourceType} “${displayName}”?`,
      )
    ) {
      return
    }

    const controller = new AbortController()
    actionControllerRef.current = controller
    setPendingAction(`remove:${collaborator.salesRepId.toLowerCase()}`)
    setActionError('')
    setActionSuccess('')
    try {
      const path = `/${kind === 'company' ? 'companies' : 'deals'}/${encodeURIComponent(resourceId)}/collaborators/${encodeURIComponent(collaborator.salesRepId)}`
      await requestJson(path, {
        method: 'DELETE',
        expectedStatus: 204,
        token: sessionToken,
        signal: controller.signal,
      })
      if (controller.signal.aborted || actionControllerRef.current !== controller) return
      setActionSuccess(`${name} was removed from ${displayName}.`)
      setListRetry((attempt) => attempt + 1)
      resourceHeadingRef.current?.focus()
    } catch (error) {
      if (controller.signal.aborted) return
      if (error instanceof ApiError && error.status === 401) {
        onSessionExpired()
        return
      }
      if (resourceIsUnavailable(error)) {
        props.onResourceUnavailable(kind, resourceId)
      }
      setActionError(collaboratorRequestError(error, kind, 'remove'))
    } finally {
      if (actionControllerRef.current === controller) {
        actionControllerRef.current = null
        setPendingAction(null)
      }
    }
  }

  const ownerDisplay = ownerEmail ? `${ownerName} · ${ownerEmail}` : ownerName

  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <header className="flex flex-col gap-4 border-b border-slate-100 pb-5 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            {kind === 'company' ? 'Company' : 'Deal'}
            {kind === 'deal' && ` · ${resource.stage}`}
          </p>
          <h3
            className="mt-1 break-words text-lg font-semibold text-slate-900 focus:outline-none"
            ref={resourceHeadingRef}
            tabIndex={-1}
          >
            {displayName}
          </h3>
          {kind === 'deal' && (
            <p className="mt-1 break-words text-sm text-slate-600">
              {resource.companyName ?? 'Company name unavailable'}
            </p>
          )}
          {kind === 'company' && resource.archivedAt && (
            <span className="mt-2 inline-flex rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">
              Archived
            </span>
          )}
          <button
            className="mt-3 rounded-md font-semibold text-blue-700 underline underline-offset-2 hover:text-blue-800 focus:outline-none focus:ring-4 focus:ring-blue-100"
            onClick={() => {
              if (kind === 'company') props.onOpenCompany(resource.id)
              else props.onOpenDeal(resource)
            }}
            type="button"
          >
            Open {kind === 'company' ? 'Company' : 'Deal'} details
          </button>
        </div>
        <div className="rounded-xl border border-blue-100 bg-blue-50 px-4 py-3 sm:min-w-64">
          <p className="text-xs font-semibold uppercase tracking-wide text-blue-800">
            Owner · not a collaborator
          </p>
          <p className="mt-1 break-words text-sm font-semibold text-slate-900">
            {ownerDisplay}
          </p>
          {!ownerEmail && (
            <p className="mt-1 break-all font-mono text-xs text-slate-600">
              {ownerSalesRepId}
            </p>
          )}
        </div>
      </header>

      <div className="mt-5">
        <h4 className="font-semibold text-slate-900">Assigned collaborators</h4>
        {collaboratorList.status === 'loading' && (
          <p
            aria-live="polite"
            className="mt-3 rounded-xl border border-slate-200 px-4 py-5 text-sm text-slate-600"
            role="status"
          >
            Loading {kind} collaborators…
          </p>
        )}
        {collaboratorList.status === 'error' && (
          <div
            className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
            role="alert"
          >
            <span>{collaboratorList.message}</span>
            <button
              className="rounded-md px-3 py-1.5 font-semibold underline underline-offset-2 focus:outline-none focus:ring-4 focus:ring-rose-200"
              onClick={() => setListRetry((attempt) => attempt + 1)}
              type="button"
            >
              Retry
            </button>
          </div>
        )}
        {collaboratorList.status === 'loaded' && currentCollaborators.length === 0 && (
          <p className="mt-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-5 text-sm text-slate-600">
            No {kind} collaborators have been added. The owner is shown separately
            and is not a collaborator.
          </p>
        )}
        {collaboratorList.status === 'loaded' && currentCollaborators.length > 0 && (
          <ul className="mt-3 space-y-3">
            {currentCollaborators.map((collaborator) => {
              const directoryMatch = salesRepDirectory?.find(
                (option) =>
                  option.id.toLowerCase() === collaborator.salesRepId.toLowerCase(),
              )
              const isCurrentUser =
                user.id.toLowerCase() === collaborator.salesRepId.toLowerCase()
              const collaboratorName =
                directoryMatch?.name ??
                (isCurrentUser ? user.name : `Sales Rep (${collaborator.salesRepId})`)
              const collaboratorEmail =
                directoryMatch?.email ?? (isCurrentUser ? user.email : null)
              const removing =
                pendingAction === `remove:${collaborator.salesRepId.toLowerCase()}`

              return (
                <li
                  className="flex flex-col gap-3 rounded-xl border border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between"
                  key={collaborator.salesRepId}
                >
                  <div className="min-w-0">
                    <p className="break-words text-sm font-semibold text-slate-900">
                      {collaboratorName}
                    </p>
                    <p className="mt-1 break-all text-sm text-slate-600">
                      {collaboratorEmail ?? `Sales Rep ID: ${collaborator.salesRepId}`}
                    </p>
                    <p className="mt-2 text-sm text-slate-700">
                      <span className="font-semibold">{collaborator.permission}</span>
                      {' — '}
                      {kind === 'company'
                        ? collaborator.permission === 'VIEW'
                          ? 'Can view this Company.'
                          : 'Can view and edit ordinary Company fields, but cannot transfer ownership.'
                        : collaborator.permission === 'VIEW'
                          ? 'Can view this Deal.'
                          : 'Can view, edit ordinary Deal fields, and use permitted stage transitions; cannot transfer ownership or delete the Deal.'}
                    </p>
                  </div>
                  {canManage && (
                    <button
                      aria-label={`Remove ${collaboratorName} from this ${kind}`}
                      className="shrink-0 rounded-lg border border-rose-300 px-3 py-2 text-sm font-semibold text-rose-800 transition hover:bg-rose-50 focus:outline-none focus:ring-4 focus:ring-rose-100 disabled:cursor-not-allowed disabled:opacity-60"
                      disabled={pendingAction !== null}
                      onClick={() =>
                        void removeCollaborator(collaborator, collaboratorName)
                      }
                      type="button"
                    >
                      {removing ? 'Removing…' : 'Remove'}
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        )}

        {actionError && (
          <p
            className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
            role="alert"
          >
            {actionError}
          </p>
        )}
        {actionSuccess && (
          <p
            aria-live="polite"
            className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
            role="status"
          >
            {actionSuccess}
          </p>
        )}

        {canManage && (
          <div className="mt-5">
            <button
              aria-expanded={addOpen}
              className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 focus:outline-none focus:ring-4 focus:ring-blue-100 disabled:cursor-not-allowed disabled:opacity-60"
              disabled={pendingAction !== null}
              onClick={() => {
                if (addOpen) {
                  closeAddForm()
                } else {
                  setActionError('')
                  setActionSuccess('')
                  setAddOpen(true)
                }
              }}
              ref={addToggleRef}
              type="button"
            >
              {addOpen ? 'Cancel adding' : 'Add collaborator'}
            </button>
            {addOpen && (
              <form
                className="mt-4 grid gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2 sm:p-5"
                onSubmit={(event) => void addCollaborator(event)}
              >
                <div className="sm:col-span-2">
                  <h5 className="font-semibold text-slate-900">
                    Add a {kind === 'company' ? 'Company' : 'Deal'} collaborator
                  </h5>
                  <p className="mt-1 text-sm text-slate-600">
                    Company and Deal collaboration are independent. The owner and
                    existing collaborators are not eligible for addition.
                  </p>
                </div>
                {optionsState.status === 'loading' && (
                  <p
                    aria-live="polite"
                    className="sm:col-span-2 text-sm text-slate-600"
                    role="status"
                  >
                    Loading eligible Sales Reps…
                  </p>
                )}
                {optionsState.status === 'error' && (
                  <div
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-white px-4 py-3 text-sm text-rose-800 sm:col-span-2"
                    role="alert"
                  >
                    <span>{optionsState.message}</span>
                    <button
                      className="rounded-md px-3 py-1.5 font-semibold underline underline-offset-2 focus:outline-none focus:ring-4 focus:ring-rose-200"
                      onClick={() => setOptionsRetry((attempt) => attempt + 1)}
                      type="button"
                    >
                      Retry
                    </button>
                  </div>
                )}
                {optionsState.status === 'loaded' && (
                  <>
                    <div>
                      <label
                        className="mb-1.5 block text-sm font-medium text-slate-700"
                        htmlFor={`${kind}-${resourceId}-collaborator-sales-rep`}
                      >
                        Sales Rep
                      </label>
                      <select
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm focus:border-blue-500 focus:outline-none focus:ring-4 focus:ring-blue-100 disabled:cursor-not-allowed disabled:bg-slate-100"
                        disabled={
                          eligibleUsers.length === 0 ||
                          collaboratorList.status !== 'loaded' ||
                          pendingAction !== null
                        }
                        id={`${kind}-${resourceId}-collaborator-sales-rep`}
                        onChange={(event) => setSelectedSalesRepId(event.target.value)}
                        required
                        value={selectedSalesRepId}
                      >
                        {eligibleUsers.length === 0 ? (
                          <option value="">No eligible Sales Reps</option>
                        ) : (
                          eligibleUsers.map((option) => (
                            <option key={option.id} value={option.id}>
                              {option.name} · {option.email}
                            </option>
                          ))
                        )}
                      </select>
                    </div>
                    <div>
                      <label
                        className="mb-1.5 block text-sm font-medium text-slate-700"
                        htmlFor={`${kind}-${resourceId}-collaborator-permission`}
                      >
                        Permission
                      </label>
                      <select
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm focus:border-blue-500 focus:outline-none focus:ring-4 focus:ring-blue-100 disabled:cursor-not-allowed disabled:bg-slate-100"
                        disabled={pendingAction !== null}
                        id={`${kind}-${resourceId}-collaborator-permission`}
                        onChange={(event) => {
                          const permission = event.currentTarget.value
                          if (permission === 'VIEW' || permission === 'EDIT') {
                            setNewPermission(permission)
                          }
                        }}
                        value={newPermission}
                      >
                        <option value="VIEW">VIEW — read-only</option>
                        <option value="EDIT">EDIT — ordinary edits</option>
                      </select>
                    </div>
                    <p className="text-xs leading-5 text-slate-600 sm:col-span-2">
                      VIEW allows read access. EDIT allows ordinary edits; it does
                      not grant ownership transfer or deletion. Deal EDIT also
                      respects the lifecycle transition rules.
                    </p>
                    <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
                      <button
                        className="rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-800 focus:outline-none focus:ring-4 focus:ring-blue-200 disabled:cursor-not-allowed disabled:opacity-60"
                        disabled={
                          pendingAction !== null ||
                          !selectedSalesRepId ||
                          eligibleUsers.length === 0 ||
                          collaboratorList.status !== 'loaded'
                        }
                        type="submit"
                      >
                        {pendingAction === 'add' ? 'Adding…' : 'Add collaborator'}
                      </button>
                      {optionsState.status === 'loaded' &&
                        eligibleUsers.length === 0 && (
                          <span className="text-sm text-slate-600">
                            No eligible Sales Reps are available.
                          </span>
                        )}
                    </div>
                  </>
                )}
              </form>
            )}
          </div>
        )}
      </div>
    </article>
  )
}

interface CollaboratorsModuleProps {
  user: SafeUser
  sessionToken: string | null
  onSessionExpired: () => void
  onOpenCompany: (companyId: string) => void
  onOpenDeal: (deal: SafeDealListItem) => void
}

function CollaboratorsModule({
  user,
  sessionToken,
  onSessionExpired,
  onOpenCompany,
  onOpenDeal,
}: CollaboratorsModuleProps) {
  const [activeSection, setActiveSection] = useState<'company' | 'deal'>('company')
  const [companyResources, setCompanyResources] = useState<CompanyRecord[] | null>(null)
  const [companyLoading, setCompanyLoading] = useState(false)
  const [companyError, setCompanyError] = useState('')
  const [companyRetry, setCompanyRetry] = useState(0)
  const [visibleCompanyCount, setVisibleCompanyCount] = useState(25)
  const [dealResources, setDealResources] = useState<SafeDealListItem[] | null>(null)
  const [dealPagination, setDealPagination] = useState<DealsPagination | null>(null)
  const [dealLoading, setDealLoading] = useState(false)
  const [dealError, setDealError] = useState('')
  const [dealMoreLoading, setDealMoreLoading] = useState(false)
  const [dealMoreError, setDealMoreError] = useState('')
  const [dealRetry, setDealRetry] = useState(0)
  const [salesRepDirectory, setSalesRepDirectory] =
    useState<SalesRepOption[] | null>(null)
  const [directoryLoading, setDirectoryLoading] = useState(false)
  const [directoryError, setDirectoryError] = useState('')
  const [directoryRetry, setDirectoryRetry] = useState(0)
  const [resourceRefreshNotice, setResourceRefreshNotice] = useState('')
  const dealsGenerationRef = useRef(0)
  const dealsMoreControllerRef = useRef<AbortController | null>(null)
  const dealsMorePendingRef = useRef(false)
  const activeSectionRef = useRef(activeSection)
  activeSectionRef.current = activeSection

  const refreshUnavailableResource = useCallback(
    (kind: 'company' | 'deal', resourceId: string) => {
      setResourceRefreshNotice(
        `A ${kind === 'company' ? 'Company' : 'Deal'} is no longer accessible. The resource list is being refreshed.`,
      )
      if (kind === 'company') {
        setCompanyResources((current) =>
          current?.filter((company) => company.id !== resourceId) ?? current,
        )
        setCompanyLoading(true)
        setCompanyError('')
        setCompanyRetry((attempt) => attempt + 1)
      } else {
        setDealResources((current) =>
          current?.filter((deal) => deal.id !== resourceId) ?? current,
        )
        setDealLoading(true)
        setDealError('')
        setDealMoreError('')
        setDealRetry((attempt) => attempt + 1)
      }
    },
    [],
  )

  useEffect(() => {
    if (activeSection !== 'company') return
    if (!sessionToken) {
      setCompanyResources(null)
      setCompanyLoading(false)
      setCompanyError('Your session is unavailable. Sign in again to continue.')
      return
    }

    let active = true
    const controller = new AbortController()
    setCompanyResources(null)
    setCompanyLoading(true)
    setCompanyError('')
    setVisibleCompanyCount(25)

    void (async () => {
      try {
        const payload = await requestJson('/companies', {
          token: sessionToken,
          signal: controller.signal,
        })
        if (!isCompaniesResponse(payload)) {
          throw new Error('The server returned an unexpected Companies response.')
        }
        if (active && !controller.signal.aborted) {
          setCompanyResources(payload.companies)
          setResourceRefreshNotice('')
        }
      } catch (error) {
        if (!active || controller.signal.aborted) return
        if (error instanceof ApiError && error.status === 401) {
          onSessionExpired()
          return
        }
        setCompanyError(
          getNetworkErrorMessage(
            error,
            'Unable to load accessible Companies. Check your connection and try again.',
          ),
        )
      } finally {
        if (active) setCompanyLoading(false)
      }
    })()

    return () => {
      active = false
      controller.abort()
    }
  }, [activeSection, sessionToken, companyRetry, onSessionExpired])

  useEffect(() => {
    if (activeSection !== 'deal') return
    const generation = ++dealsGenerationRef.current
    if (!sessionToken) {
      setDealResources(null)
      setDealPagination(null)
      setDealLoading(false)
      setDealError('Your session is unavailable. Sign in again to continue.')
      return
    }

    let active = true
    const controller = new AbortController()
    setDealResources(null)
    setDealPagination(null)
    setDealLoading(true)
    setDealError('')
    setDealMoreError('')
    setDealMoreLoading(false)

    void (async () => {
      try {
        const params = new URLSearchParams({ page: '1', pageSize: '25' })
        const payload = await requestJson(`/deals?${params.toString()}`, {
          token: sessionToken,
          signal: controller.signal,
        })
        if (
          !isDealsResponse(payload) ||
          payload.pagination.page !== 1 ||
          payload.deals.length > payload.pagination.pageSize
        ) {
          throw new Error('The server returned an unexpected Deals response.')
        }
        if (
          active &&
          !controller.signal.aborted &&
          dealsGenerationRef.current === generation
        ) {
          setDealResources(payload.deals)
          setDealPagination(payload.pagination)
          setResourceRefreshNotice('')
        }
      } catch (error) {
        if (!active || controller.signal.aborted) return
        if (error instanceof ApiError && error.status === 401) {
          onSessionExpired()
          return
        }
        setDealError(
          getDealRequestErrorMessage(
            error,
            'Unable to load accessible Deals. Check your connection and try again.',
          ),
        )
      } finally {
        if (active && dealsGenerationRef.current === generation) {
          setDealLoading(false)
        }
      }
    })()

    return () => {
      active = false
      controller.abort()
      dealsMoreControllerRef.current?.abort()
      dealsMoreControllerRef.current = null
      dealsMorePendingRef.current = false
      dealsGenerationRef.current += 1
    }
  }, [activeSection, sessionToken, dealRetry, onSessionExpired])

  useEffect(() => {
    if (user.role !== 'MANAGER') {
      setSalesRepDirectory(null)
      setDirectoryLoading(false)
      setDirectoryError('')
      return
    }
    if (!sessionToken) {
      setSalesRepDirectory(null)
      setDirectoryLoading(false)
      setDirectoryError('Your session is unavailable. Sign in again to continue.')
      return
    }

    let active = true
    const controller = new AbortController()
    setSalesRepDirectory(null)
    setDirectoryLoading(true)
    setDirectoryError('')

    void (async () => {
      try {
        const payload = await requestJson('/users/sales-reps', {
          token: sessionToken,
          signal: controller.signal,
        })
        if (
          !isSalesRepOptionsResponse(payload) ||
          !hasUniqueSalesRepOptions(payload)
        ) {
          throw new Error('The server returned unexpected Sales Rep directory data.')
        }
        if (active && !controller.signal.aborted) {
          setSalesRepDirectory(payload.users)
        }
      } catch (error) {
        if (!active || controller.signal.aborted) return
        if (error instanceof ApiError && error.status === 401) {
          onSessionExpired()
          return
        }
        setDirectoryError(
          getNetworkErrorMessage(
            error,
            'Unable to load safe Sales Rep contact details. IDs will be shown instead.',
          ),
        )
      } finally {
        if (active) setDirectoryLoading(false)
      }
    })()

    return () => {
      active = false
      controller.abort()
    }
  }, [user.role, sessionToken, directoryRetry, onSessionExpired])

  async function loadMoreDeals() {
    if (
      !sessionToken ||
      !dealPagination ||
      !dealResources ||
      dealPagination.page >= dealPagination.totalPages ||
      dealsMorePendingRef.current ||
      activeSectionRef.current !== 'deal'
    ) {
      return
    }

    const generation = dealsGenerationRef.current
    const requestedPage = dealPagination.page + 1
    const controller = new AbortController()
    dealsMoreControllerRef.current = controller
    dealsMorePendingRef.current = true
    setDealMoreLoading(true)
    setDealMoreError('')
    try {
      const params = new URLSearchParams({
        page: String(requestedPage),
        pageSize: String(dealPagination.pageSize),
      })
      const payload = await requestJson(`/deals?${params.toString()}`, {
        token: sessionToken,
        signal: controller.signal,
      })
      if (
        !isDealsResponse(payload) ||
        payload.pagination.page !== requestedPage ||
        payload.pagination.pageSize !== dealPagination.pageSize ||
        payload.deals.length > payload.pagination.pageSize
      ) {
        throw new Error('The server returned an unexpected Deals page.')
      }
      if (
        controller.signal.aborted ||
        dealsGenerationRef.current !== generation ||
        activeSectionRef.current !== 'deal'
      ) {
        return
      }
      setDealResources((current) => {
        if (!current) return payload.deals
        const knownIds = new Set(current.map((deal) => deal.id))
        return [
          ...current,
          ...payload.deals.filter((deal) => !knownIds.has(deal.id)),
        ]
      })
      setDealPagination(payload.pagination)
    } catch (error) {
      if (controller.signal.aborted) return
      if (error instanceof ApiError && error.status === 401) {
        onSessionExpired()
      } else {
        setDealMoreError(
          getDealRequestErrorMessage(
            error,
            'Unable to load more Deals. Check your connection and try again.',
          ),
        )
      }
    } finally {
      if (dealsMoreControllerRef.current === controller) {
        dealsMoreControllerRef.current = null
        dealsMorePendingRef.current = false
        setDealMoreLoading(false)
      }
    }
  }

  const companyCount = companyResources?.length ?? 0
  const visibleCompanies =
    companyResources?.slice(0, visibleCompanyCount) ?? []

  return (
    <section aria-labelledby="collaborators-module-heading">
      <div className="mb-6">
        <h1
          className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl"
          id="collaborators-module-heading"
        >
          Collaborators
        </h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">
          Review Company and Deal memberships separately. Collaboration on one
          resource never grants access to the other.
        </p>
      </div>

      <div aria-label="Collaborator resource type" className="mb-6 flex flex-wrap gap-2">
        <button
          aria-pressed={activeSection === 'company'}
          className={`rounded-lg px-4 py-2.5 text-sm font-semibold focus:outline-none focus:ring-4 focus:ring-blue-100 ${
            activeSection === 'company'
              ? 'bg-blue-700 text-white'
              : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
          }`}
          onClick={() => {
            if (activeSection === 'company') return
            setCompanyResources(null)
            setCompanyError('')
            setCompanyLoading(true)
            setVisibleCompanyCount(25)
            setActiveSection('company')
          }}
          type="button"
        >
          Company Collaborators
        </button>
        <button
          aria-pressed={activeSection === 'deal'}
          className={`rounded-lg px-4 py-2.5 text-sm font-semibold focus:outline-none focus:ring-4 focus:ring-blue-100 ${
            activeSection === 'deal'
              ? 'bg-blue-700 text-white'
              : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
          }`}
          onClick={() => {
            if (activeSection === 'deal') return
            setDealResources(null)
            setDealPagination(null)
            setDealError('')
            setDealMoreError('')
            setDealLoading(true)
            setActiveSection('deal')
          }}
          type="button"
        >
          Deal Collaborators
        </button>
      </div>

      {user.role === 'MANAGER' && directoryError && (
        <div
          className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
          role="alert"
        >
          <span>
            {directoryError} Safe Sales Rep IDs will be used where names and emails
            are unavailable.
          </span>
          <button
            className="rounded-md px-3 py-1.5 font-semibold underline underline-offset-2 focus:outline-none focus:ring-4 focus:ring-amber-200"
            onClick={() => {
              setDirectoryError('')
              setDirectoryRetry((attempt) => attempt + 1)
            }}
            type="button"
          >
            Retry contact lookup
          </button>
        </div>
      )}
      {user.role === 'MANAGER' && directoryLoading && (
        <p aria-live="polite" className="sr-only" role="status">
          Loading safe Sales Rep contact details.
        </p>
      )}
      {resourceRefreshNotice && (
        <p
          aria-live="polite"
          className="mb-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
          role="status"
        >
          {resourceRefreshNotice}
        </p>
      )}

      {activeSection === 'company' ? (
        <section aria-labelledby="company-collaborators-heading">
          <div className="mb-4">
            <h2
              className="text-lg font-semibold text-slate-900"
              id="company-collaborators-heading"
            >
              Company Collaborators
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Active Companies visible to you are shown; Managers can also review
              archived Companies. Only Managers and each Company owner can manage
              membership.
            </p>
          </div>
          {companyLoading && (
            <p
              aria-live="polite"
              className="rounded-xl border border-slate-200 bg-white px-6 py-10 text-center text-sm text-slate-600 shadow-sm"
              role="status"
            >
              Loading accessible Companies…
            </p>
          )}
          {companyError && (
            <div
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
              role="alert"
            >
              <span>{companyError}</span>
              <button
                className="rounded-md px-3 py-1.5 font-semibold underline underline-offset-2 focus:outline-none focus:ring-4 focus:ring-rose-200"
                onClick={() => {
                  setCompanyResources(null)
                  setCompanyError('')
                  setCompanyLoading(true)
                  setCompanyRetry((attempt) => attempt + 1)
                }}
                type="button"
              >
                Retry
              </button>
            </div>
          )}
          {!companyLoading &&
            !companyError &&
            companyResources?.length === 0 && (
              <p
                aria-live="polite"
                className="rounded-xl border border-slate-200 bg-white px-6 py-10 text-center text-sm text-slate-600 shadow-sm"
                role="status"
              >
                No accessible Companies are available.
              </p>
            )}
          {!companyLoading &&
            !companyError &&
            visibleCompanies.length > 0 && (
              <>
                <div className="space-y-4">
                  {visibleCompanies.map((company) => (
                    <CollaboratorResourceCard
                      key={`${company.id}:${company.ownerSalesRepId}`}
                      kind="company"
                      onOpenCompany={onOpenCompany}
                      onOpenDeal={onOpenDeal}
                      onResourceUnavailable={refreshUnavailableResource}
                      onSessionExpired={onSessionExpired}
                      resource={company}
                      salesRepDirectory={salesRepDirectory}
                      sessionToken={sessionToken}
                      user={user}
                    />
                  ))}
                </div>
                {visibleCompanyCount < companyCount && (
                  <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
                    <p className="text-sm text-slate-600">
                      Showing {visibleCompanies.length} of {companyCount} Companies
                    </p>
                    <button
                      className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-4 focus:ring-blue-100"
                      onClick={() =>
                        setVisibleCompanyCount((count) => count + 25)
                      }
                      type="button"
                    >
                      Load more Companies
                    </button>
                  </div>
                )}
              </>
            )}
        </section>
      ) : (
        <section aria-labelledby="deal-collaborators-heading">
          <div className="mb-4">
            <h2
              className="text-lg font-semibold text-slate-900"
              id="deal-collaborators-heading"
            >
              Deal Collaborators
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Only Deals visible to you are listed. Managers and each Deal owner
              can manage membership; VIEW/EDIT collaborators can review it.
            </p>
          </div>
          {dealLoading && (
            <p
              aria-live="polite"
              className="rounded-xl border border-slate-200 bg-white px-6 py-10 text-center text-sm text-slate-600 shadow-sm"
              role="status"
            >
              Loading accessible Deals…
            </p>
          )}
          {dealError && (
            <div
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
              role="alert"
            >
              <span>{dealError}</span>
              <button
                className="rounded-md px-3 py-1.5 font-semibold underline underline-offset-2 focus:outline-none focus:ring-4 focus:ring-rose-200"
                onClick={() => {
                  setDealResources(null)
                  setDealPagination(null)
                  setDealError('')
                  setDealLoading(true)
                  setDealRetry((attempt) => attempt + 1)
                }}
                type="button"
              >
                Retry
              </button>
            </div>
          )}
          {!dealLoading && !dealError && dealResources?.length === 0 && (
            <p
              aria-live="polite"
              className="rounded-xl border border-slate-200 bg-white px-6 py-10 text-center text-sm text-slate-600 shadow-sm"
              role="status"
            >
              No accessible Deals are available.
            </p>
          )}
          {!dealLoading && !dealError && (dealResources?.length ?? 0) > 0 && (
            <>
              <p className="mb-4 text-sm text-slate-600">
                Showing {dealResources?.length ?? 0} of {dealPagination?.total ?? 0}{' '}
                Deals.
              </p>
              <div className="space-y-4">
                {dealResources?.map((deal) => (
                  <CollaboratorResourceCard
                    key={`${deal.id}:${deal.ownerSalesRepId}`}
                    kind="deal"
                    onOpenCompany={onOpenCompany}
                    onOpenDeal={onOpenDeal}
                    onResourceUnavailable={refreshUnavailableResource}
                    onSessionExpired={onSessionExpired}
                    resource={deal}
                    salesRepDirectory={salesRepDirectory}
                    sessionToken={sessionToken}
                    user={user}
                  />
                ))}
              </div>
              {dealMoreError && (
                <div
                  className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
                  role="alert"
                >
                  <span>{dealMoreError}</span>
                  <button
                    className="rounded-md px-3 py-1.5 font-semibold underline underline-offset-2 focus:outline-none focus:ring-4 focus:ring-rose-200"
                    onClick={() => void loadMoreDeals()}
                    type="button"
                  >
                    Retry Load More
                  </button>
                </div>
              )}
              {dealPagination &&
                dealPagination.page < dealPagination.totalPages && (
                  <button
                    className="mt-5 w-full rounded-lg border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-4 focus:ring-blue-100 disabled:cursor-not-allowed disabled:opacity-60"
                    disabled={dealMoreLoading}
                    onClick={() => void loadMoreDeals()}
                    type="button"
                  >
                    {dealMoreLoading ? 'Loading more Deals…' : 'Load more Deals'}
                  </button>
                )}
            </>
          )}
        </section>
      )}
    </section>
  )
}

function getActivityTypeLabel(type: DealActivityType): string {
  switch (type) {
    case 'DEAL_CREATED':
      return 'Deal created'
    case 'STAGE_CHANGED':
      return 'Stage changed'
    case 'STAGE_MOVED_BACK':
      return 'Stage moved back'
    case 'DEAL_REOPENED':
      return 'Deal reopened'
    case 'OWNER_REASSIGNED':
      return 'Owner reassigned'
    case 'NOTE_ADDED':
      return 'Note added'
  }
}

function getActivityRequestErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    switch (error.status) {
      case 400:
        return 'The activity filters are invalid. Adjust them and try again.'
      case 403:
        return 'You are no longer authorized to view this Deal activity.'
      case 404:
        return 'This Deal is no longer available.'
      case 409:
        return 'The activity list changed. Retry the request.'
      default:
        return error.message
    }
  }
  return getNetworkErrorMessage(
    error,
    'Unable to load activity. Check your connection and try again.',
  )
}

interface ActivityModuleProps {
  sessionToken: string | null
  onSessionExpired: () => void
  onOpenDeal: (deal: DealSelection) => void
}

function ActivityModule({
  sessionToken,
  onSessionExpired,
  onOpenDeal,
}: ActivityModuleProps) {
  const [typeFilter, setTypeFilter] = useState<DealActivityType | ''>('')
  const [searchInput, setSearchInput] = useState('')
  const [appliedSearch, setAppliedSearch] = useState('')
  const [page, setPage] = useState(1)
  const [retry, setRetry] = useState(0)
  const [listing, setListing] = useState<{
    queryKey: string
    activities: SafeDealActivityListItem[]
    pagination: DealsPagination
  } | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const [loadMoreError, setLoadMoreError] = useState('')
  const requestControllerRef = useRef<AbortController | null>(null)
  const requestGenerationRef = useRef(0)
  const loadMorePendingRef = useRef(false)
  const pageSize = 25
  const queryKey = JSON.stringify([typeFilter, appliedSearch])
  const currentListing = listing?.queryKey === queryKey ? listing : null

  useEffect(() => {
    requestControllerRef.current?.abort()
    const controller = new AbortController()
    requestControllerRef.current = controller
    const generation = ++requestGenerationRef.current
    const isFirstPage = page === 1

    if (isFirstPage) {
      loadMorePendingRef.current = false
      setLoading(true)
      setLoadingMore(false)
      setError('')
      setLoadMoreError('')
    } else {
      setLoadingMore(true)
      setLoadMoreError('')
    }

    if (!sessionToken) {
      setLoading(false)
      setLoadingMore(false)
      setError('Sign in to view Deal activity.')
      return () => controller.abort()
    }

    const params = new URLSearchParams({
      page: String(page),
      pageSize: String(pageSize),
    })
    if (typeFilter) params.set('type', typeFilter)
    if (appliedSearch) {
      if (/^[\da-f]{24}$/i.test(appliedSearch)) {
        params.set('dealId', appliedSearch)
      } else {
        params.set('search', appliedSearch)
      }
    }

    void (async () => {
      try {
        const payload = await requestJson(`/deals/activity?${params.toString()}`, {
          token: sessionToken,
          signal: controller.signal,
        })
        if (
          !isDealActivityResponse(payload) ||
          payload.pagination.page !== page ||
          payload.pagination.pageSize !== pageSize
        ) {
          throw new Error('The server returned an invalid activity response.')
        }
        if (
          controller.signal.aborted ||
          requestGenerationRef.current !== generation
        ) {
          return
        }

        if (isFirstPage) {
          setListing({
            queryKey,
            activities: payload.activities,
            pagination: payload.pagination,
          })
        } else {
          setListing((current) => {
            const existing =
              current?.queryKey === queryKey ? current.activities : []
            const byId = new Map<string, SafeDealActivityListItem>()
            for (const activity of existing) {
              byId.set(activity.id, activity)
            }
            for (const activity of payload.activities) {
              byId.set(activity.id, activity)
            }
            return {
              queryKey,
              activities: [...byId.values()],
              pagination: payload.pagination,
            }
          })
        }
      } catch (requestError) {
        if (
          controller.signal.aborted ||
          requestGenerationRef.current !== generation
        ) {
          return
        }
        if (requestError instanceof ApiError && requestError.status === 401) {
          onSessionExpired()
        }
        const message = getActivityRequestErrorMessage(requestError)
        if (isFirstPage) {
          setError(message)
        } else {
          setLoadMoreError(message)
        }
      } finally {
        if (
          !controller.signal.aborted &&
          requestGenerationRef.current === generation
        ) {
          if (isFirstPage) {
            setLoading(false)
          } else {
            setLoadingMore(false)
            loadMorePendingRef.current = false
          }
        }
      }
    })()

    return () => {
      controller.abort()
      if (requestControllerRef.current === controller) {
        requestControllerRef.current = null
      }
    }
  }, [
    appliedSearch,
    onSessionExpired,
    page,
    retry,
    sessionToken,
    typeFilter,
  ])

  function applySearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    loadMorePendingRef.current = false
    setPage(1)
    setAppliedSearch(searchInput.trim())
  }

  function changeTypeFilter(value: string) {
    loadMorePendingRef.current = false
    setPage(1)
    setTypeFilter(DEAL_ACTIVITY_TYPES.find((type) => type === value) ?? '')
  }

  function loadMore() {
    if (
      loadMorePendingRef.current ||
      loadingMore ||
      !currentListing ||
      currentListing.pagination.page >= currentListing.pagination.totalPages
    ) {
      return
    }
    loadMorePendingRef.current = true
    setPage((current) => current + 1)
  }

  function retryCurrentRequest() {
    setRetry((current) => current + 1)
  }

  const displayedActivities = currentListing?.activities ?? []

  return (
    <section aria-labelledby="activity-module-heading" className="space-y-6">
      <header>
        <p className="text-sm font-semibold text-blue-700">CRM workspace</p>
        <h1
          className="mt-1 text-2xl font-bold tracking-tight text-slate-900"
          id="activity-module-heading"
        >
          Activity
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          Deal events are shown oldest first. You only see activity for Deals you
          can access.
        </p>
      </header>

      <form
        className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end"
        onSubmit={applySearch}
      >
        <label className="block text-sm font-medium text-slate-700">
          Search Deal title or enter a full Deal ID
          <input
            autoComplete="off"
            className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-100"
            onChange={(event) => setSearchInput(event.currentTarget.value)}
            placeholder="Search Deal title or ID"
            type="search"
            value={searchInput}
          />
        </label>
        <button
          className="rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 focus:outline-none focus:ring-4 focus:ring-blue-200"
          type="submit"
        >
          Search
        </button>
        <label className="block text-sm font-medium text-slate-700 sm:col-span-2">
          Activity type
          <select
            className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-100 sm:max-w-sm"
            onChange={(event) => changeTypeFilter(event.currentTarget.value)}
            value={typeFilter}
          >
            <option value="">All activity types</option>
            {DEAL_ACTIVITY_TYPES.map((type) => (
              <option key={type} value={type}>
                {getActivityTypeLabel(type)}
              </option>
            ))}
          </select>
        </label>
      </form>

      {currentListing && !error && (
        <p aria-live="polite" className="text-sm text-slate-600" role="status">
          Showing {displayedActivities.length} of {currentListing.pagination.total}{' '}
          activities.
        </p>
      )}

      {loading && !currentListing && (
        <p
          aria-live="polite"
          className="rounded-xl border border-blue-100 bg-blue-50 px-4 py-3 text-sm text-blue-800"
          role="status"
        >
          Loading Deal activity…
        </p>
      )}

      {error && !currentListing && (
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
          role="alert"
        >
          <span>{error}</span>
          <button
            className="rounded-md px-3 py-1.5 font-semibold underline underline-offset-2 focus:outline-none focus:ring-4 focus:ring-rose-200"
            onClick={retryCurrentRequest}
            type="button"
          >
            Retry
          </button>
        </div>
      )}

      {!loading && !error && currentListing && displayedActivities.length === 0 && (
        <p
          aria-live="polite"
          className="rounded-xl border border-slate-200 bg-white px-6 py-10 text-center text-sm text-slate-600 shadow-sm"
          role="status"
        >
          No Deal activity matches these filters.
        </p>
      )}

      {displayedActivities.length > 0 && (
        <ol aria-label="Deal activity, oldest first" className="space-y-4">
          {displayedActivities.map((activity) => (
            <li
              className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
              key={activity.id}
            >
              <article aria-labelledby={`activity-heading-${activity.id}`}>
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold uppercase tracking-wide text-blue-700">
                      {getActivityTypeLabel(activity.type)}
                    </p>
                    <h2
                      className="mt-1 text-lg font-semibold text-slate-900"
                      id={`activity-heading-${activity.id}`}
                    >
                      <button
                        aria-label={`Open Deal: ${activity.dealTitle}`}
                        className="text-left underline decoration-blue-300 underline-offset-4 hover:text-blue-800 focus:outline-none focus:ring-4 focus:ring-blue-100"
                        onClick={() =>
                          onOpenDeal({
                            id: activity.dealId,
                            ownerSalesRepId: activity.ownerSalesRepId,
                            companyName: activity.companyName,
                          })
                        }
                        type="button"
                      >
                        {activity.dealTitle}
                      </button>
                    </h2>
                    <p className="mt-1 break-all text-xs text-slate-500">
                      Deal ID: {activity.dealId}
                    </p>
                  </div>
                  <time
                    className="shrink-0 text-sm text-slate-500"
                    dateTime={activity.createdAt}
                  >
                    {formatCompanyDate(activity.createdAt)}
                  </time>
                </div>

                <p className="mt-4 text-sm text-slate-600">
                  By{' '}
                  <span className="font-medium text-slate-800">
                    {activity.actor.name ?? `User ${activity.actor.id}`}
                  </span>
                </p>

                {(activity.type === 'STAGE_CHANGED' ||
                  activity.type === 'STAGE_MOVED_BACK' ||
                  activity.type === 'DEAL_REOPENED') && (
                  <p className="mt-3 text-sm text-slate-700">
                    Stage: {activity.fromStage ?? 'Not recorded'} to{' '}
                    {activity.toStage ?? 'Not recorded'}
                  </p>
                )}
                {activity.type === 'DEAL_CREATED' && activity.toStage && (
                  <p className="mt-3 text-sm text-slate-700">
                    Initial stage: {activity.toStage}
                  </p>
                )}
                {activity.type === 'STAGE_MOVED_BACK' && activity.reason && (
                  <p className="mt-2 whitespace-pre-wrap break-words text-sm text-slate-600">
                    Reason: {activity.reason}
                  </p>
                )}
                {activity.type === 'OWNER_REASSIGNED' && (
                  <p className="mt-3 break-all text-sm text-slate-700">
                    Owner: {activity.previousOwnerId ?? 'Not recorded'} to{' '}
                    {activity.newOwnerId ?? 'Not recorded'}
                  </p>
                )}
                {activity.type === 'NOTE_ADDED' && activity.note && (
                  <blockquote className="mt-3 whitespace-pre-wrap break-words rounded-lg bg-slate-50 px-4 py-3 text-sm text-slate-700">
                    {activity.note}
                  </blockquote>
                )}
              </article>
            </li>
          ))}
        </ol>
      )}

      {loadMoreError && (
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
          role="alert"
        >
          <span>{loadMoreError}</span>
          <button
            className="rounded-md px-3 py-1.5 font-semibold underline underline-offset-2 focus:outline-none focus:ring-4 focus:ring-rose-200"
            onClick={retryCurrentRequest}
            type="button"
          >
            Retry Load More
          </button>
        </div>
      )}

      {loadingMore && (
        <p aria-live="polite" className="text-center text-sm text-slate-600" role="status">
          Loading more activity…
        </p>
      )}

      {currentListing &&
        currentListing.pagination.page < currentListing.pagination.totalPages &&
        !loadMoreError && (
          <button
            className="w-full rounded-lg border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-4 focus:ring-blue-100 disabled:cursor-not-allowed disabled:opacity-60"
            disabled={loadingMore}
            onClick={loadMore}
            type="button"
          >
            {loadingMore ? 'Loading more activity…' : 'Load more activity'}
          </button>
        )}
    </section>
  )
}

interface DashboardViewProps {
  user: SafeUser
  sessionToken: string | null
  dashboard: DashboardResponse | null
  loading: boolean
  error: string
  pastDueAlerts: PastDueAlertsResponse | null
  alertsLoading: boolean
  alertsError: string
  dismissalError: string
  dismissingDealIds: ReadonlySet<string>
  alertsOpen: boolean
  onRetry: () => void
  onRetryAlerts: () => void
  onToggleAlerts: () => void
  onDismissAlert: (alert: PastDueAlert) => void
  onLogout: () => void
  onSessionExpired: () => void
}

const OPEN_DEALS_CSV_HEADER =
  'dealId,title,companyName,ownerSalesRepId,stage,value,stageWeightedValue,expectedCloseDate\r\n'

function getCsvDownloadFilename(contentDisposition: string | null): string {
  const encodedMatch = contentDisposition
    ? /(?:^|;)\s*filename\*\s*=\s*(?:UTF-8'')?([^;]+)/i.exec(contentDisposition)
    : null
  const filenameMatch = contentDisposition
    ? /(?:^|;)\s*filename\s*=\s*(?:"([^"]*)"|([^;]*))/i.exec(contentDisposition)
    : null
  let filename = (filenameMatch?.[1] ?? filenameMatch?.[2] ?? '').trim()

  if (encodedMatch) {
    const encodedFilename = encodedMatch[1].trim().replace(/^"|"$/g, '')
    try {
      filename = decodeURIComponent(encodedFilename)
    } catch {
      if (!filename) filename = encodedFilename
    }
  }

  const safeFilename = filename.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim()
  return safeFilename && safeFilename !== '.' && safeFilename !== '..'
    ? safeFilename
    : 'deals.csv'
}

interface ReportsModuleProps {
  dashboard: DashboardResponse | null
  loading: boolean
  error: string
  onRetry: () => void
  sessionToken: string | null
  onSessionExpired: () => void
}

function ReportsModule({
  dashboard,
  loading,
  error,
  onRetry,
  sessionToken,
  onSessionExpired,
}: ReportsModuleProps) {
  const [isDownloading, setIsDownloading] = useState(false)
  const [exportError, setExportError] = useState('')
  const [exportSuccess, setExportSuccess] = useState('')
  const exportControllerRef = useRef<AbortController | null>(null)
  const exportingRef = useRef(false)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      exportControllerRef.current?.abort()
      exportControllerRef.current = null
    }
  }, [])

  async function downloadOpenDealsCsv() {
    if (exportingRef.current || !sessionToken) return

    exportingRef.current = true
    const controller = new AbortController()
    exportControllerRef.current = controller
    setIsDownloading(true)
    setExportError('')
    setExportSuccess('')

    try {
      const response = await fetch(`${apiBaseUrl}/deals/export.csv`, {
        headers: {
          Accept: 'text/csv',
          Authorization: `Bearer ${sessionToken}`,
        },
        signal: controller.signal,
      })

      if (controller.signal.aborted || !mountedRef.current) return
      if (response.status === 401) {
        onSessionExpired()
        return
      }
      if (!response.ok) {
        let payload: unknown = null
        try {
          payload = await response.json()
        } catch {
          payload = null
        }
        const message =
          isRecord(payload) && typeof payload.error === 'string'
            ? payload.error
            : 'The CSV export could not be completed.'
        throw new ApiError(message, response.status)
      }

      const contentType = response.headers
        .get('content-type')
        ?.split(';', 1)[0]
        .trim()
        .toLowerCase()
      if (contentType !== 'text/csv') {
        throw new Error('The server returned an unexpected export format.')
      }

      const blob = await response.blob()
      if (controller.signal.aborted || !mountedRef.current) return
      const header = await blob.slice(0, OPEN_DEALS_CSV_HEADER.length).text()
      if (controller.signal.aborted || !mountedRef.current) return
      if (header !== OPEN_DEALS_CSV_HEADER) {
        throw new Error('The server returned an unexpected CSV report.')
      }

      const filename = getCsvDownloadFilename(
        response.headers.get('content-disposition'),
      )
      const objectUrl = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = objectUrl
      link.download = filename
      link.hidden = true
      try {
        document.body.appendChild(link)
        link.click()
      } finally {
        link.remove()
        window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000)
      }
      setExportSuccess(`CSV export downloaded as ${filename}.`)
    } catch (requestError) {
      if (controller.signal.aborted || !mountedRef.current) return
      if (requestError instanceof ApiError && requestError.status === 401) {
        onSessionExpired()
        return
      }
      setExportError(
        getNetworkErrorMessage(
          requestError,
          'Unable to download the open Deals report. Check your connection and try again.',
        ),
      )
    } finally {
      exportingRef.current = false
      if (exportControllerRef.current === controller) {
        exportControllerRef.current = null
      }
      if (mountedRef.current) setIsDownloading(false)
    }
  }

  return (
    <section aria-labelledby="reports-heading" className="space-y-6">
      <header>
        <p className="text-sm font-semibold text-blue-700">Reporting</p>
        <h1
          className="mt-1 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl"
          id="reports-heading"
        >
          Reports
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          Review your accessible open Deals and export the current report.
        </p>
      </header>

      <section
        aria-labelledby="reports-overview-heading"
        className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"
      >
        <h2 className="text-base font-semibold text-slate-900" id="reports-overview-heading">
          Reports overview
        </h2>
        <p className="mt-1 text-sm text-slate-500">
          Counts and exports follow the Deal access granted to your account.
        </p>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section
          aria-labelledby="open-deals-report-heading"
          className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2
                className="text-base font-semibold text-slate-900"
                id="open-deals-report-heading"
              >
                Open Deals
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                Open Deal count and downloadable CSV report.
              </p>
            </div>
            <div className="min-w-28 rounded-lg bg-blue-50 px-4 py-3 text-right">
              <p className="text-xs font-semibold uppercase tracking-wide text-blue-700">
                Total open
              </p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-blue-900">
                {dashboard ? dashboard.openDeals.count.toLocaleString() : '—'}
              </p>
            </div>
          </div>

          {loading && !dashboard && (
            <p aria-live="polite" className="mt-5 text-sm text-slate-600" role="status">
              Loading the open Deals report…
            </p>
          )}
          {loading && dashboard && (
            <p aria-live="polite" className="mt-5 text-sm text-slate-600" role="status">
              Refreshing the open Deals count…
            </p>
          )}
          {error && (
            <div
              className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
              role="alert"
            >
              <span>{error}</span>
              <button
                className="rounded-md px-2 py-1 font-semibold underline underline-offset-2"
                onClick={onRetry}
                type="button"
              >
                Retry count
              </button>
            </div>
          )}
          {!loading && !error && !dashboard && (
            <div className="mt-5 rounded-lg bg-slate-50 px-4 py-3 text-sm text-slate-600">
              The report count is not available.
              <button
                className="ml-2 font-semibold text-blue-700 underline underline-offset-2"
                onClick={onRetry}
                type="button"
              >
                Retry
              </button>
            </div>
          )}
          {dashboard && (
            <p className="mt-5 rounded-lg bg-slate-50 px-4 py-3 text-sm text-slate-600">
              {error
                ? 'Showing the last available count; the latest refresh failed.'
                : loading
                  ? 'Showing the last available count while the report refreshes.'
                  : dashboard.openDeals.count === 0
                    ? 'No open Deals are currently available to your account.'
                    : 'The count reflects open Deals currently available to your account.'}
            </p>
          )}

          <div className="mt-5 flex flex-wrap items-center gap-3">
            <button
              aria-busy={isDownloading}
              className="inline-flex items-center justify-center rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-800 focus:outline-none focus:ring-4 focus:ring-blue-100 disabled:cursor-not-allowed disabled:opacity-60"
              disabled={!sessionToken || isDownloading}
              onClick={() => void downloadOpenDealsCsv()}
              type="button"
            >
              {isDownloading
                ? 'Downloading…'
                : exportError
                  ? 'Retry CSV export'
                  : 'Export open Deals CSV'}
            </button>
            <p className="text-xs text-slate-500">
              Includes open Deals only. WON and LOST Deals are excluded.
            </p>
          </div>
          {!sessionToken && (
            <p className="mt-3 text-sm text-rose-700" role="alert">
              Your session is no longer available. Sign in again to export.
            </p>
          )}
          {!isDownloading && !exportSuccess && !exportError && sessionToken && (
            <p aria-live="polite" className="mt-3 text-sm text-slate-500" role="status">
              Ready to export the current open Deals report.
            </p>
          )}
          {isDownloading && (
            <p aria-live="polite" className="mt-3 text-sm text-slate-600" role="status">
              Preparing your CSV download…
            </p>
          )}
          {exportSuccess && (
            <p aria-live="polite" className="mt-3 text-sm text-emerald-700" role="status">
              {exportSuccess}
            </p>
          )}
          {exportError && (
            <p className="mt-3 text-sm text-rose-700" role="alert">
              {exportError}
            </p>
          )}
        </section>

        <section
          aria-labelledby="weighted-pipeline-heading"
          className="rounded-xl border border-violet-200 bg-white p-5 shadow-sm sm:p-6"
        >
          <p className="text-xs font-semibold uppercase tracking-wide text-violet-700">
            Project probability assumption
          </p>
          <h2
            className="mt-2 text-base font-semibold text-slate-900"
            id="weighted-pipeline-heading"
          >
            Weighted pipeline
          </h2>
          <p className="mt-2 text-sm leading-6 text-slate-600">
            Exact decimal total for visible open Deals, weighted by stage.
            Deal values remain Decimal128; scaled integer arithmetic avoids
            floating-point conversion. The probability mapping is a project
            assumption, not a percentage specified by the assignment.
          </p>
          <p className="mt-4 text-3xl font-bold tabular-nums text-violet-900">
            {dashboard ? `$${dashboard.weightedPipelineValue.value}` : '—'}
          </p>
          {dashboard?.openDeals.count === 0 && (
            <p className="mt-2 text-sm text-slate-500">
              No open Deals; weighted pipeline is zero.
            </p>
          )}
        </section>
      </div>
    </section>
  )
}

function DashboardView({
  user,
  sessionToken,
  dashboard,
  loading,
  error,
  pastDueAlerts,
  alertsLoading,
  alertsError,
  dismissalError,
  dismissingDealIds,
  alertsOpen,
  onRetry,
  onRetryAlerts,
  onToggleAlerts,
  onDismissAlert,
  onLogout,
  onSessionExpired,
}: DashboardViewProps) {
  const [activeModule, setActiveModule] = useState<AppModule>('dashboard')
  const [mobileNavigationOpen, setMobileNavigationOpen] = useState(false)
  const [initialCompanyId, setInitialCompanyId] = useState<string | null>(null)
  const [initialDeal, setInitialDeal] = useState<DealSelection | null>(null)
  const clearInitialCompany = useCallback(() => setInitialCompanyId(null), [])
  const clearInitialDeal = useCallback(() => setInitialDeal(null), [])
  const openCompanyDetails = useCallback((companyId: string) => {
    setInitialCompanyId(companyId)
    setInitialDeal(null)
    setActiveModule('companies')
    setMobileNavigationOpen(false)
  }, [])
  const openDealDetails = useCallback((deal: DealSelection) => {
    setInitialDeal(deal)
    setInitialCompanyId(null)
    setActiveModule('deals')
    setMobileNavigationOpen(false)
  }, [])
  const activeModuleLabel =
    APP_NAVIGATION.find((item) => item.id === activeModule)?.label ?? 'Dashboard'
  const stageCounts = OPEN_STAGES.map((stage) => ({
    stage,
    count: dashboard?.openDeals.byStage.find((row) => row.stage === stage)?.count ?? 0,
  }))
  const maxStageCount = Math.max(1, ...stageCounts.map((row) => row.count))
  const weeklyCounts = dashboard?.dealsWonPerWeek.map((row) => row.count) ?? []
  const maxWeeklyCount = Math.max(0, ...weeklyCounts)
  const hasNoActivity =
    dashboard !== null &&
    dashboard.openDeals.count === 0 &&
    dashboard.dealsWonThisMonth === 0 &&
    dashboard.dealsLostThisMonth === 0 &&
    weeklyCounts.every((count) => count === 0)

  function navigateToModule(module: AppModule) {
    setInitialCompanyId(null)
    setInitialDeal(null)
    if (module === 'reports' && activeModule !== 'reports' && sessionToken) {
      onRetry()
    }
    setActiveModule(module)
    setMobileNavigationOpen(false)
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-slate-200 bg-white lg:flex">
        <div className="flex h-20 items-center gap-3 border-b border-slate-200 px-6">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-700 text-sm font-bold text-white">
            SC
          </div>
          <div>
            <p className="font-semibold leading-5 text-slate-900">Sales CRM</p>
            <p className="text-xs text-slate-500">Sales workspace</p>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto px-4 py-6">
          <p className="mb-3 px-3 text-xs font-semibold uppercase tracking-wide text-slate-400">
            Workspace
          </p>
          <PrimaryNavigation
            activeModule={activeModule}
            onNavigate={navigateToModule}
          />
        </div>
        <div className="border-t border-slate-200 px-6 py-4">
          <p className="truncate text-sm font-semibold text-slate-800">{user.name}</p>
          <p className="mt-1 text-xs text-slate-500">
            {user.role === 'SALES_REP' ? 'Sales Rep' : 'Manager'}
          </p>
        </div>
      </aside>

      <div className="min-h-screen lg:pl-64">
        <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6 lg:px-8">
            <div className="flex min-w-0 items-center gap-3">
              <button
                aria-controls="mobile-primary-navigation"
                aria-expanded={mobileNavigationOpen}
                aria-label={mobileNavigationOpen ? 'Close navigation' : 'Open navigation'}
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-4 focus:ring-blue-100 lg:hidden"
                onClick={() => setMobileNavigationOpen((open) => !open)}
                type="button"
              >
                <svg
                  aria-hidden="true"
                  className="h-5 w-5"
                  fill="none"
                  focusable="false"
                  stroke="currentColor"
                  strokeLinecap="round"
                  strokeWidth="2"
                  viewBox="0 0 24 24"
                >
                  {mobileNavigationOpen ? (
                    <path d="m6 6 12 12M18 6 6 18" />
                  ) : (
                    <path d="M4 6h16M4 12h16M4 18h16" />
                  )}
                </svg>
              </button>
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-700 text-xs font-bold text-white lg:hidden">
                SC
              </div>
              <div className="min-w-0">
                <p className="truncate font-semibold leading-5 text-slate-900">Sales CRM</p>
                <p className="truncate text-xs text-slate-500">{activeModuleLabel}</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2 sm:gap-4">
              <button
                aria-controls="past-due-alert-panel"
                aria-expanded={alertsOpen}
                aria-label={`Past-due alerts, ${pastDueAlerts?.count ?? 0} alerts`}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 transition hover:border-slate-400 hover:bg-slate-50 focus:outline-none focus:ring-4 focus:ring-blue-100"
                onClick={onToggleAlerts}
                type="button"
              >
                <span>Past-due</span>
                <span className="inline-flex min-w-6 items-center justify-center rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold tabular-nums text-amber-900">
                  {pastDueAlerts?.count ?? 0}
                </span>
              </button>
              <div className="max-w-24 text-right sm:max-w-none">
                <p className="truncate text-xs font-semibold text-slate-800 sm:text-sm">
                  {user.name}
                </p>
                <p className="truncate text-[10px] text-slate-500 sm:text-xs">
                  {user.role === 'SALES_REP' ? 'Sales Rep' : 'Manager'}
                </p>
              </div>
              <button
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 transition hover:border-slate-400 hover:bg-slate-50 focus:outline-none focus:ring-4 focus:ring-blue-100"
                onClick={onLogout}
                type="button"
              >
                Log out
              </button>
            </div>
          </div>
          <div
            className="border-t border-slate-200 px-4 py-3 lg:hidden"
            hidden={!mobileNavigationOpen}
            id="mobile-primary-navigation"
          >
            <PrimaryNavigation
              activeModule={activeModule}
              onNavigate={navigateToModule}
            />
          </div>
        </header>

        <PastDueAlertPanel
          alertsError={alertsError}
          alertsLoading={alertsLoading}
          dismissalError={dismissalError}
          dismissingDealIds={dismissingDealIds}
          isOpen={alertsOpen}
          onClose={onToggleAlerts}
          onDismissAlert={onDismissAlert}
          onRetryAlerts={onRetryAlerts}
          pastDueAlerts={pastDueAlerts}
          user={user}
        />

        <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
          {activeModule === 'dashboard' ? (
            <>
              <div className="mb-7 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-blue-700">Overview</p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              Dashboard
            </h1>
            <p className="mt-2 text-sm text-slate-600">
              A snapshot of your pipeline and recent outcomes.
            </p>
          </div>
          {dashboard && (
            <p className="text-xs text-slate-500">
              Updated {dashboard.generatedAt} UTC
            </p>
          )}
              </div>

        {error && (
          <div
            className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
            role="alert"
          >
            <span>{error}</span>
            <button
              className="rounded-md px-3 py-1.5 font-semibold text-rose-900 underline underline-offset-2 hover:text-rose-700"
              onClick={onRetry}
              type="button"
            >
              Retry
            </button>
          </div>
        )}

        {!dashboard && !error && (
          <div
            aria-live="polite"
            className="rounded-xl border border-slate-200 bg-white px-6 py-10 text-center text-sm text-slate-600 shadow-sm"
            role="status"
          >
            {loading ? 'Loading dashboard…' : 'Preparing dashboard…'}
          </div>
        )}

        {dashboard && (
          <>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <MetricCard
                label="Open Deals"
                value={dashboard.openDeals.count.toLocaleString()}
                supportingText="Currently in your pipeline"
                accent="blue"
              />
              <MetricCard
                label="Weighted Pipeline Value"
                value={`$${dashboard.weightedPipelineValue.value}`}
                supportingText="Visible open Deals weighted by stage"
                accent="violet"
              />
              <MetricCard
                label="Deals Won This Month"
                value={dashboard.dealsWonThisMonth.toLocaleString()}
                supportingText="UTC calendar month"
                accent="emerald"
              />
              <MetricCard
                label="Deals Lost This Month"
                value={dashboard.dealsLostThisMonth.toLocaleString()}
                supportingText="UTC calendar month"
                accent="amber"
              />
            </div>

            {hasNoActivity && (
              <div className="mt-6 rounded-xl border border-blue-100 bg-blue-50 px-5 py-4 text-sm text-blue-900">
                No open Deals or recent wins and losses to report yet.
              </div>
            )}

            <div className="mt-6 grid gap-6 xl:grid-cols-2">
              <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
                <div className="mb-5">
                  <h2 className="text-base font-semibold text-slate-900">Open Deals by Stage</h2>
                  <p className="mt-1 text-sm text-slate-500">Distribution across open pipeline stages</p>
                </div>
                <div className="space-y-5">
                  {stageCounts.map(({ stage, count }) => (
                    <div key={stage}>
                      <div className="mb-2 flex items-center justify-between text-sm">
                        <span className="font-medium text-slate-700">{stage}</span>
                        <span className="tabular-nums text-slate-600">{count}</span>
                      </div>
                      <div
                        aria-label={`${stage}: ${count} Deals`}
                        className="h-2.5 overflow-hidden rounded-full bg-slate-100"
                        role="img"
                      >
                        <div
                          className="h-full rounded-full bg-blue-600"
                          style={{ width: `${(count / maxStageCount) * 100}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
                <div className="mb-5">
                  <h2 className="text-base font-semibold text-slate-900">Open Deals by Owner</h2>
                  <p className="mt-1 text-sm text-slate-500">Current Deal ownership</p>
                </div>
                {dashboard.openDeals.byOwner.length === 0 ? (
                  <p className="rounded-lg bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">
                    No owner totals to display.
                  </p>
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {dashboard.openDeals.byOwner.map((owner, index) => {
                      const ownerLabel =
                        owner.ownerSalesRepId === null
                          ? 'Unassigned'
                          : owner.ownerName ?? 'Unavailable'
                      return (
                        <li
                          className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0"
                          key={owner.ownerSalesRepId ?? `unassigned-${index}`}
                        >
                          <span className="truncate text-sm font-medium text-slate-700">
                            {ownerLabel}
                          </span>
                          <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold tabular-nums text-slate-700">
                            {owner.count}
                          </span>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </section>
            </div>

            <section className="mt-6 rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
              <div className="mb-6">
                <h2 className="text-base font-semibold text-slate-900">Deals Won per Week</h2>
                <p className="mt-1 text-sm text-slate-500">
                  Eight Monday-start weeks, including the current UTC week
                </p>
              </div>
              <div
                aria-label="Deals won per week"
                className="grid grid-cols-4 gap-3 sm:grid-cols-8 sm:gap-4"
                role="list"
              >
                {dashboard.dealsWonPerWeek.map((week) => {
                  const barHeight =
                    maxWeeklyCount === 0 ? 0 : (week.count / maxWeeklyCount) * 100
                  return (
                    <div
                      aria-label={`${week.weekStart}: ${week.count} Deals won`}
                      className="flex min-w-0 flex-col items-center"
                      key={week.weekStart}
                      role="listitem"
                    >
                      <span className="mb-2 text-xs font-semibold tabular-nums text-slate-700">
                        {week.count}
                      </span>
                      <div className="flex h-36 w-full items-end justify-center rounded-lg bg-slate-50 px-2">
                        <div
                          className={`w-full max-w-10 rounded-t-md ${
                            week.count === 0 ? 'bg-blue-100' : 'bg-blue-600'
                          }`}
                          style={{ height: `${barHeight}%` }}
                        />
                      </div>
                      <span className="mt-2 text-center text-[11px] leading-4 text-slate-500 sm:text-xs">
                        {week.weekStart}
                      </span>
                    </div>
                  )
                })}
              </div>
            </section>
          </>
        )}
            </>
          ) : activeModule === 'companies' ? (
            <CompaniesModule
              initialCompanyId={initialCompanyId}
              onInitialCompanyHandled={clearInitialCompany}
              onSessionExpired={onSessionExpired}
              sessionToken={sessionToken}
              user={user}
            />
          ) : activeModule === 'deals' ? (
            <DealsModule
              key="deals"
              onSessionExpired={onSessionExpired}
              initialDeal={initialDeal}
              onInitialDealHandled={clearInitialDeal}
              sessionToken={sessionToken}
              user={user}
              view="deals"
            />
          ) : activeModule === 'pipeline' ? (
            <DealsModule
              key="pipeline"
              onSessionExpired={onSessionExpired}
              initialDeal={null}
              onInitialDealHandled={clearInitialDeal}
              sessionToken={sessionToken}
              user={user}
              view="pipeline"
            />
          ) : activeModule === 'collaborators' ? (
            <CollaboratorsModule
              onOpenCompany={openCompanyDetails}
              onOpenDeal={openDealDetails}
              onSessionExpired={onSessionExpired}
              sessionToken={sessionToken}
              user={user}
            />
          ) : activeModule === 'activity' ? (
            <ActivityModule
              onOpenDeal={openDealDetails}
              onSessionExpired={onSessionExpired}
              sessionToken={sessionToken}
            />
          ) : activeModule === 'reports' ? (
            <ReportsModule
              dashboard={dashboard}
              error={error}
              loading={loading}
              onRetry={onRetry}
              onSessionExpired={onSessionExpired}
              sessionToken={sessionToken}
            />
          ) : (
            <ModulePlaceholder module={activeModule} />
          )}
        </main>
      </div>
    </div>
  )
}

interface MetricCardProps {
  label: string
  value: string
  supportingText: string
  accent: 'blue' | 'violet' | 'emerald' | 'amber'
}

function MetricCard({ label, value, supportingText, accent }: MetricCardProps) {
  const accentClasses = {
    blue: 'border-l-blue-600',
    violet: 'border-l-violet-600',
    emerald: 'border-l-emerald-600',
    amber: 'border-l-amber-500',
  }

  return (
    <article
      className={`min-w-0 rounded-xl border border-slate-200 border-l-4 ${accentClasses[accent]} bg-white p-5 shadow-sm`}
    >
      <p className="text-sm font-medium text-slate-600">{label}</p>
      <p className="mt-3 text-3xl font-bold tracking-tight text-slate-900">{value}</p>
      <p className="mt-2 text-xs leading-5 text-slate-500">{supportingText}</p>
    </article>
  )
}

function App() {
  const [authState, setAuthState] = useState<
    'checking' | 'anonymous' | 'restore-error' | 'authenticated'
  >('checking')
  const [sessionToken, setSessionToken] = useState<string | null>(null)
  const [user, setUser] = useState<SafeUser | null>(null)
  const [sessionExpired, setSessionExpired] = useState(false)
  const [sessionError, setSessionError] = useState('')
  const [sessionRetry, setSessionRetry] = useState(0)
  const [dashboard, setDashboard] = useState<DashboardResponse | null>(null)
  const [dashboardLoading, setDashboardLoading] = useState(false)
  const [dashboardError, setDashboardError] = useState('')
  const [dashboardRetry, setDashboardRetry] = useState(0)
  const [pastDueAlerts, setPastDueAlerts] = useState<PastDueAlertsResponse | null>(null)
  const [alertsLoading, setAlertsLoading] = useState(false)
  const [alertsError, setAlertsError] = useState('')
  const [dismissalError, setDismissalError] = useState('')
  const [dismissingDealIds, setDismissingDealIds] = useState<Set<string>>(() => new Set())
  const [alertsOpen, setAlertsOpen] = useState(false)
  const [alertsRetry, setAlertsRetry] = useState(0)
  const alertsRequestGenerationRef = useRef(0)
  const alertsSessionGenerationRef = useRef(0)
  const pendingAlertsRefreshRef = useRef(false)
  const alertsFetchControllerRef = useRef<AbortController | null>(null)
  const dismissalControllersRef = useRef(new Map<string, AbortController>())
  const dismissingDealIdsRef = useRef(new Set<string>())

  const clearPastDueAlerts = useCallback(() => {
    alertsSessionGenerationRef.current += 1
    alertsRequestGenerationRef.current += 1
    pendingAlertsRefreshRef.current = false
    alertsFetchControllerRef.current?.abort()
    alertsFetchControllerRef.current = null
    dismissalControllersRef.current.forEach((controller) => controller.abort())
    dismissalControllersRef.current.clear()
    dismissingDealIdsRef.current.clear()
    setPastDueAlerts(null)
    setAlertsLoading(false)
    setAlertsError('')
    setDismissalError('')
    setDismissingDealIds(new Set())
    setAlertsOpen(false)
  }, [])

  const expireSession = useCallback(() => {
    window.sessionStorage.removeItem(SESSION_TOKEN_KEY)
    setSessionToken(null)
    setUser(null)
    setDashboard(null)
    setDashboardError('')
    setSessionError('')
    setSessionExpired(true)
    clearPastDueAlerts()
    setAuthState('anonymous')
  }, [clearPastDueAlerts])

  useEffect(() => {
    let active = true
    const controller = new AbortController()
    const savedToken = window.sessionStorage.getItem(SESSION_TOKEN_KEY)

    setSessionExpired(false)
    setSessionError('')
    if (!savedToken) {
      setAuthState('anonymous')
      return () => {
        active = false
        controller.abort()
      }
    }

    setAuthState('checking')
    void (async () => {
      try {
        const payload = await requestJson('/auth/me', {
          token: savedToken,
          signal: controller.signal,
        })
        if (!isCurrentUserResponse(payload)) {
          throw new Error('The server returned an unexpected session response.')
        }
        if (!active) {
          return
        }
        setSessionToken(savedToken)
        setUser(payload.user)
        setAuthState('authenticated')
      } catch (error) {
        if (!active || controller.signal.aborted) {
          return
        }
        if (error instanceof ApiError && error.status === 401) {
          expireSession()
        } else {
          setSessionError(
            getNetworkErrorMessage(
              error,
              'Unable to verify your saved session. Check your connection and try again.',
            ),
          )
          setAuthState('restore-error')
        }
      }
    })()

    return () => {
      active = false
      controller.abort()
    }
  }, [expireSession, sessionRetry])

  useEffect(() => {
    if (authState !== 'authenticated' || !sessionToken) {
      setDashboard(null)
      setDashboardLoading(false)
      setDashboardError('')
      return
    }

    let active = true
    const controller = new AbortController()
    setDashboardLoading(true)
    setDashboardError('')

    void (async () => {
      try {
        const payload = await requestJson('/dashboard', {
          token: sessionToken,
          signal: controller.signal,
        })
        if (!isDashboardResponse(payload)) {
          throw new Error('The server returned an unexpected dashboard response.')
        }
        if (active) {
          setDashboard(payload)
        }
      } catch (error) {
        if (!active || controller.signal.aborted) {
          return
        }
        if (error instanceof ApiError && error.status === 401) {
          expireSession()
        } else {
          setDashboardError(
            getNetworkErrorMessage(
              error,
              'Unable to load dashboard data. Check your connection and try again.',
            ),
          )
        }
      } finally {
        if (active) {
          setDashboardLoading(false)
        }
      }
    })()

    return () => {
      active = false
      controller.abort()
    }
  }, [authState, sessionToken, dashboardRetry, expireSession])

  useEffect(() => {
    if (authState !== 'authenticated' || !sessionToken) {
      clearPastDueAlerts()
      return
    }

    const token = sessionToken
    let active = true
    const sessionGeneration = alertsSessionGenerationRef.current

    async function refreshAlerts() {
      if (dismissingDealIdsRef.current.size > 0) {
        pendingAlertsRefreshRef.current = true
        alertsRequestGenerationRef.current += 1
        alertsFetchControllerRef.current?.abort()
        alertsFetchControllerRef.current = null
        setAlertsLoading(false)
        return
      }

      pendingAlertsRefreshRef.current = false
      const requestGeneration = ++alertsRequestGenerationRef.current
      alertsFetchControllerRef.current?.abort()
      const controller = new AbortController()
      alertsFetchControllerRef.current = controller
      setAlertsLoading(true)
      setAlertsError('')

      try {
        const payload = await requestJson('/alerts/past-due', {
          token,
          signal: controller.signal,
        })
        if (!isPastDueAlertsResponse(payload)) {
          throw new Error('The server returned an unexpected past-due alerts response.')
        }
        if (
          active &&
          !controller.signal.aborted &&
          sessionGeneration === alertsSessionGenerationRef.current &&
          requestGeneration === alertsRequestGenerationRef.current
        ) {
          setPastDueAlerts(payload)
        }
      } catch (error) {
        if (
          !active ||
          controller.signal.aborted ||
          sessionGeneration !== alertsSessionGenerationRef.current ||
          requestGeneration !== alertsRequestGenerationRef.current
        ) {
          return
        }
        if (error instanceof ApiError && error.status === 401) {
          expireSession()
        } else {
          setAlertsError(
            getNetworkErrorMessage(
              error,
              'Unable to load past-due alerts. Check your connection and try again.',
            ),
          )
        }
      } finally {
        if (
          active &&
          sessionGeneration === alertsSessionGenerationRef.current &&
          requestGeneration === alertsRequestGenerationRef.current
        ) {
          setAlertsLoading(false)
          if (alertsFetchControllerRef.current === controller) {
            alertsFetchControllerRef.current = null
          }
        }
      }
    }

    void refreshAlerts()
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void refreshAlerts()
      }
    }
    document.addEventListener('visibilitychange', handleVisibilityChange)

    return () => {
      active = false
      alertsRequestGenerationRef.current += 1
      alertsFetchControllerRef.current?.abort()
      alertsFetchControllerRef.current = null
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [authState, sessionToken, alertsRetry, clearPastDueAlerts, expireSession])

  useEffect(() => {
    if (
      dismissingDealIds.size > 0 ||
      dismissingDealIdsRef.current.size > 0 ||
      !pendingAlertsRefreshRef.current ||
      authState !== 'authenticated' ||
      !sessionToken
    ) {
      return
    }

    pendingAlertsRefreshRef.current = false
    setAlertsRetry((attempt) => attempt + 1)
  }, [authState, dismissingDealIds, sessionToken])

  async function login(
    email: string,
    password: string,
    signal: AbortSignal,
  ): Promise<LoginResponse> {
    const payload = await requestJson('/auth/login', {
      method: 'POST',
      body: { email, password },
      signal,
    })
    if (!isLoginResponse(payload)) {
      throw new Error('The server returned an unexpected login response.')
    }
    return payload
  }

  async function register(
    name: string,
    email: string,
    password: string,
    signal: AbortSignal,
  ): Promise<void> {
    const payload = await requestJson('/auth/register', {
      method: 'POST',
      body: { name, email, password },
      signal,
    })
    if (!isRegistrationResponse(payload)) {
      throw new Error('The server returned an unexpected registration response.')
    }
  }

  function completeLogin(result: LoginResponse) {
    clearPastDueAlerts()
    window.sessionStorage.setItem(SESSION_TOKEN_KEY, result.token)
    setSessionExpired(false)
    setSessionError('')
    setDashboard(null)
    setUser(result.user)
    setSessionToken(result.token)
    setAuthState('authenticated')
  }

  function logout() {
    clearPastDueAlerts()
    window.sessionStorage.removeItem(SESSION_TOKEN_KEY)
    setSessionToken(null)
    setUser(null)
    setDashboard(null)
    setDashboardError('')
    setSessionError('')
    setSessionExpired(false)
    setAuthState('anonymous')
  }

  async function dismissAlert(alert: PastDueAlert) {
    if (
      authState !== 'authenticated' ||
      !sessionToken ||
      !user ||
      user.id !== alert.ownerSalesRepId ||
      dismissingDealIdsRef.current.has(alert.dealId)
    ) {
      return
    }

    const controller = new AbortController()
    const sessionGeneration = alertsSessionGenerationRef.current
    dismissingDealIdsRef.current.add(alert.dealId)
    dismissalControllersRef.current.set(alert.dealId, controller)
    setDismissingDealIds((current) => new Set(current).add(alert.dealId))
    setDismissalError('')

    try {
      await requestJson(
        `/alerts/past-due/${encodeURIComponent(alert.dealId)}/dismiss`,
        { method: 'POST', token: sessionToken, signal: controller.signal },
      )
      if (
        controller.signal.aborted ||
        sessionGeneration !== alertsSessionGenerationRef.current
      ) {
        return
      }

      alertsRequestGenerationRef.current += 1
      alertsFetchControllerRef.current?.abort()
      alertsFetchControllerRef.current = null
      setAlertsLoading(false)
      setPastDueAlerts((current) => {
        if (!current) {
          return current
        }
        const alerts = current.alerts.filter((item) => item.dealId !== alert.dealId)
        return { ...current, alerts, count: alerts.length }
      })
      setDismissalError('')
      setAlertsError('')
    } catch (error) {
      if (
        controller.signal.aborted ||
        sessionGeneration !== alertsSessionGenerationRef.current
      ) {
        return
      }
      if (error instanceof ApiError && error.status === 401) {
        expireSession()
        return
      }

      setDismissalError(getDismissalErrorMessage(error))
      if (
        error instanceof ApiError &&
        (error.status === 403 || error.status === 404 || error.status === 409)
      ) {
        pendingAlertsRefreshRef.current = true
      }
    } finally {
      if (dismissalControllersRef.current.get(alert.dealId) === controller) {
        dismissalControllersRef.current.delete(alert.dealId)
        dismissingDealIdsRef.current.delete(alert.dealId)
        setDismissingDealIds((current) => {
          const next = new Set(current)
          next.delete(alert.dealId)
          return next
        })
      }
    }
  }

  if (authState === 'checking') {
    return (
      <main
        aria-live="polite"
        className="flex min-h-screen items-center justify-center bg-slate-100 px-4 text-sm text-slate-600"
        role="status"
      >
        Restoring your session…
      </main>
    )
  }

  if (authState === 'restore-error') {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-100 px-4 py-10">
        <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-7 shadow-xl shadow-slate-200/60">
          <p className="text-sm font-semibold text-blue-700">Sales CRM</p>
          <h1 className="mt-3 text-xl font-bold text-slate-900">Session check unavailable</h1>
          <p className="mt-2 text-sm leading-6 text-slate-600">{sessionError}</p>
          <p className="mt-2 text-sm leading-6 text-slate-600">
            Your saved session has been kept. Retry when the service is available, or choose to
            sign in with another account.
          </p>
          <div className="mt-6 flex flex-col gap-3 sm:flex-row">
            <button
              className="rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 focus:outline-none focus:ring-4 focus:ring-blue-200"
              onClick={() => setSessionRetry((attempt) => attempt + 1)}
              type="button"
            >
              Retry session check
            </button>
            <button
              className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-4 focus:ring-blue-100"
              onClick={logout}
              type="button"
            >
              Sign in with another account
            </button>
          </div>
        </section>
      </main>
    )
  }

  if (authState === 'anonymous') {
    return (
      <LoginScreen
        onAuthenticated={completeLogin}
        onLogin={login}
        onRegister={register}
        sessionExpired={sessionExpired}
      />
    )
  }

  if (!user) {
    return null
  }

  return (
    <DashboardView
      dashboard={dashboard}
      error={dashboardError}
      loading={dashboardLoading}
      sessionToken={sessionToken}
      pastDueAlerts={pastDueAlerts}
      alertsLoading={alertsLoading}
      alertsError={alertsError}
      dismissalError={dismissalError}
      dismissingDealIds={dismissingDealIds}
      alertsOpen={alertsOpen}
      onDismissAlert={(alert) => void dismissAlert(alert)}
      onLogout={logout}
      onRetry={() => setDashboardRetry((attempt) => attempt + 1)}
      onRetryAlerts={() => setAlertsRetry((attempt) => attempt + 1)}
      onToggleAlerts={() => setAlertsOpen((open) => !open)}
      onSessionExpired={expireSession}
      user={user}
    />
  )
}

export default App
