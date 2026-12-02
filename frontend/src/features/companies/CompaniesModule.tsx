import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { ApiError, isCompaniesResponse, isCompanyResponse, isDealsResponse, isSalesRepOptionsResponse, getSafeExternalUrl, isValidCompanyWebsite, formatCompanyDate, formatInrDecimal, requestJson, getNetworkErrorMessage } from '../../api/contracts'
import type { SafeUser, CompanyRecord, SafeDealListItem, SalesRepOption, CompanyCreationField, CompanyCreationFieldErrors, CompanyEditField, CompanyEditFieldErrors } from '../../api/contracts'

function CompanyProperties({
  company,
  salesRepDirectory,
  currentUser,
}: {
  company: CompanyRecord
  salesRepDirectory: SalesRepOption[] | null
  currentUser: SafeUser
}) {
  const websiteUrl = getSafeExternalUrl(company.website)
  const isArchived = company.archivedAt !== null
  const owner =
    salesRepDirectory?.find(
      (salesRep) =>
        salesRep.id.toLowerCase() === company.ownerSalesRepId.toLowerCase(),
    ) ??
    (company.ownerSalesRepId.toLowerCase() === currentUser.id.toLowerCase()
      ? { id: currentUser.id, name: currentUser.name, email: currentUser.email }
      : null)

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
          Owner
        </dt>
        <dd className="mt-1 break-words text-sm text-slate-800">
          {owner ? `${owner.name}${owner.email ? ` · ${owner.email}` : ''}` : 'Sales Rep'}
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

type CompanyDealsState =
  | { companyId: string; status: 'loading' }
  | { companyId: string; status: 'loaded'; deals: SafeDealListItem[]; total: number }
  | { companyId: string; status: 'error'; message: string }

type CompanyArchiveAction = 'archive' | 'restore'

interface CompaniesModuleProps {
  user: SafeUser
  sessionToken: string | null
  onSessionExpired: () => void
  initialCompanyId: string | null
  onInitialCompanyHandled: () => void
}

export function CompaniesModule({
  user,
  sessionToken,
  onSessionExpired,
  initialCompanyId,
  onInitialCompanyHandled,
}: CompaniesModuleProps) {
  const navigate = useNavigate()
  const location = useLocation()
  const isManager = user.role === 'MANAGER'
  const [companies, setCompanies] = useState<CompanyRecord[] | null>(null)
  const [companiesLoading, setCompaniesLoading] = useState(true)
  const [companiesError, setCompaniesError] = useState('')
  const [listRetry, setListRetry] = useState(0)
  const [selectedCompanyId, setSelectedCompanyId] = useState<string | null>(null)
  const [companyDetail, setCompanyDetail] = useState<CompanyDetailState | null>(null)
  const [detailRetry, setDetailRetry] = useState(0)
  const [companyDeals, setCompanyDeals] = useState<CompanyDealsState | null>(null)
  const [companyDealsRetry, setCompanyDealsRetry] = useState(0)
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

  const selectCompany = useCallback((companyId: string) => {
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
    const detailPath = `/companies/${encodeURIComponent(companyId)}`
    if (location.pathname !== detailPath) navigate(detailPath)
  }, [location.pathname, navigate])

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
  }, [initialCompanyId, onInitialCompanyHandled, selectCompany])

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
    let active = true
    const controller = new AbortController()

    if (!sessionToken) {
      return () => {
        active = false
        controller.abort()
      }
    }

    void (async () => {
      try {
        const query = new URLSearchParams({
          companyId,
          page: '1',
          pageSize: '100',
          sortBy: 'updatedAt',
          sortOrder: 'desc',
        })
        const payload = await requestJson(`/deals?${query}`, {
          token: sessionToken,
          signal: controller.signal,
        })
        if (
          !isDealsResponse(payload) ||
          payload.deals.some(
            (deal) => deal.companyId.toLowerCase() !== companyId.toLowerCase(),
          )
        ) {
          throw new Error('The server returned an unexpected Company deals response.')
        }
        if (active && !controller.signal.aborted) {
          setCompanyDeals({
            companyId,
            status: 'loaded',
            deals: payload.deals,
            total: payload.pagination.total,
          })
        }
      } catch (error) {
        if (!active || controller.signal.aborted) {
          return
        }
        if (error instanceof ApiError && error.status === 401) {
          onSessionExpired()
          return
        }
        setCompanyDeals({
          companyId,
          status: 'error',
          message: getNetworkErrorMessage(
            error,
            'Unable to load Company deals. Check your connection and try again.',
          ),
        })
      }
    })()

    return () => {
      active = false
      controller.abort()
    }
  }, [sessionToken, selectedCompanyId, companyDealsRetry, onSessionExpired])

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
      setCompanyDeals({ companyId, status: 'loading' })
      setCompanyDealsRetry((attempt) => attempt + 1)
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
    if (location.pathname !== '/companies') navigate('/companies')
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
              <CompanyProperties
                company={matchingDetail.company}
                currentUser={user}
                salesRepDirectory={salesRepOptions}
              />
            </div>

            <section
              aria-labelledby="company-deals-heading"
              className="mt-7 border-t border-slate-100 pt-6"
            >
              <div className="mb-4">
                <h2
                  className="text-lg font-semibold text-slate-900"
                  id="company-deals-heading"
                >
                  Deals for this Company
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  Showing deals available to your account.
                </p>
              </div>
              {selectedCompanyId && !sessionToken && (
                <p className="text-sm text-rose-700" role="alert">
                  Your session is unavailable. Sign in again to continue.
                </p>
              )}
              {selectedCompanyId &&
                sessionToken &&
                (companyDeals?.companyId !== selectedCompanyId ||
                  companyDeals.status === 'loading') && (
                  <p aria-live="polite" className="text-sm text-slate-600" role="status">
                    Loading Company deals…
                  </p>
                )}
              {sessionToken &&
                companyDeals?.companyId === selectedCompanyId &&
                companyDeals.status === 'error' && (
                  <div
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
                    role="alert"
                  >
                    <span>{companyDeals.message}</span>
                    <button
                      className="rounded-md px-3 py-1.5 font-semibold underline underline-offset-2 hover:text-rose-700 focus:outline-none focus:ring-4 focus:ring-rose-200"
                      onClick={() => {
                        setCompanyDeals({ companyId: selectedCompanyId, status: 'loading' })
                        setCompanyDealsRetry((attempt) => attempt + 1)
                      }}
                      type="button"
                    >
                      Retry
                    </button>
                  </div>
                )}
              {sessionToken &&
                companyDeals?.companyId === selectedCompanyId &&
                companyDeals.status === 'loaded' &&
                (companyDeals.deals.length === 0 ? (
                  <p className="rounded-lg bg-slate-50 px-4 py-3 text-sm text-slate-600" role="status">
                    No accessible deals are linked to this Company.
                  </p>
                ) : (
                  <>
                    <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200">
                      {companyDeals.deals.map((deal) => (
                        <li
                          className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                          key={deal.id}
                        >
                          <div className="min-w-0">
                            <p className="break-words text-sm font-semibold text-slate-900">
                              {deal.title}
                            </p>
                            <p className="mt-1 text-xs text-slate-600">
                              {deal.stage} · Expected close {formatCompanyDate(deal.expectedCloseDate)}
                            </p>
                          </div>
                          <p className="shrink-0 text-sm font-semibold tabular-nums text-slate-800">
                            {formatInrDecimal(deal.value)}
                          </p>
                        </li>
                      ))}
                    </ul>
                    {companyDeals.total > companyDeals.deals.length && (
                      <p className="mt-3 text-xs text-slate-500">
                        Showing {companyDeals.deals.length} of {companyDeals.total} accessible deals.
                      </p>
                    )}
                  </>
                ))}
            </section>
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
                <CompanyProperties
                  company={company}
                  currentUser={user}
                  salesRepDirectory={salesRepOptions}
                />
              </article>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
