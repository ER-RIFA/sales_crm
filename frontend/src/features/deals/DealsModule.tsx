import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { OPEN_STAGES, PIPELINE_STAGES, createPipelineColumns, ApiError, isDealStage, isCompaniesResponse, isSalesRepOptionsResponse, hasUniqueSalesRepOptions, isDealCollaboratorOptionsResponse, isDealsResponse, isBulkDealResult, uniqueDealIds, isDealResponse, isDealCollaboratorsResponse, isDealCollaboratorResponse, formatExpectedCloseDate, formatInrDecimal, formatCompanyDate, requestJson, getDealRequestErrorMessage, getDealDateInputValue, toUtcDealDateTime } from '../../api/contracts'
import type { SafeUser, CompanyRecord, DealRecordStage, SafeDeal, SafeDealListItem, DealSelection, DealsPagination, BulkDealResult, SafeDealCollaborator, DealCollaboratorsState, DealCollaboratorOptionsState, SalesRepOption } from '../../api/contracts'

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

export function DealsModule({
  user,
  sessionToken,
  onSessionExpired,
  view,
  initialDeal,
  onInitialDealHandled,
}: DealsModuleProps) {
  const navigate = useNavigate()
  const location = useLocation()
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

  const selectDeal = useCallback((deal: DealSelection) => {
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
    const detailPath = `/deals/${encodeURIComponent(deal.id)}`
    if (location.pathname !== detailPath) navigate(detailPath)
  }, [location.pathname, navigate])

  useEffect(() => {
    if (view !== 'deals' || !initialDeal) return
    selectDeal(initialDeal)
    onInitialDealHandled()
  }, [view, initialDeal, onInitialDealHandled, selectDeal])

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
    if (location.pathname !== '/deals') navigate('/deals')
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
      navigate('/deals')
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
                        {salesRepOptions?.find(
                          (salesRep) =>
                            salesRep.id.toLowerCase() ===
                            editingDeal.ownerSalesRepId.toLowerCase(),
                        )?.name ??
                          (editingDeal.ownerSalesRepId.toLowerCase() === user.id.toLowerCase()
                            ? user.name
                            : 'Current owner')}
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
                  salesRepOptions?.find(
                    (salesRep) =>
                      salesRep.id.toLowerCase() === deal.ownerSalesRepId.toLowerCase(),
                  )?.name ?? 'Sales Rep'}
              </p>
              <p className="mt-1 text-sm text-slate-600">
                {ownerDisplay?.email ?? 'Sales Rep'}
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
                      salesRepOptions?.find(
                        (salesRep) =>
                          salesRep.id.toLowerCase() === collaborator.salesRepId.toLowerCase(),
                      )?.name ?? 'Sales Rep'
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
              <dd className="mt-1 text-sm text-slate-800">{formatInrDecimal(deal.value)}</dd>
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
                Owner
              </dt>
              <dd className="mt-1 break-words text-sm text-slate-800">
                {salesRepOptions?.find(
                  (salesRep) =>
                    salesRep.id.toLowerCase() === deal.ownerSalesRepId.toLowerCase(),
                )?.name ??
                  (deal.ownerSalesRepId.toLowerCase() === user.id.toLowerCase()
                    ? user.name
                    : 'Sales Rep')}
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
                                  {formatInrDecimal(deal.value)}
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
                        )?.title ?? 'Deal'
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
                            {formatInrDecimal(deal.value)}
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
                          <span>
                            Owner:{' '}
                            {salesRepOptions?.find(
                              (salesRep) =>
                                salesRep.id.toLowerCase() ===
                                deal.ownerSalesRepId.toLowerCase(),
                            )?.name ??
                              (deal.ownerSalesRepId.toLowerCase() === user.id.toLowerCase()
                                ? 'You'
                                : 'Sales Rep')}
                          </span>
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
