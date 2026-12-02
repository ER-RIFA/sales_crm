import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { ApiError, isCompaniesResponse, isSalesRepOptionsResponse, hasUniqueSalesRepOptions, isDealCollaboratorOptionsResponse, isDealsResponse, isDealCollaboratorsResponse, isCompanyCollaboratorsResponse, isDealCollaboratorResponse, isCompanyCollaboratorOptionsResponse, requestJson, getNetworkErrorMessage, getDealRequestErrorMessage } from '../../api/contracts'
import type { SafeUser, CompanyRecord, SafeDealListItem, DealsPagination, SafeDealCollaborator, SalesRepOption } from '../../api/contracts'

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
    (ownerIsCurrentUser ? user.name : ownerOption?.name ?? 'Sales Rep')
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
              Sales Rep owner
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
                (isCurrentUser
                  ? user.name
                  : directoryMatch?.name ?? 'Sales Rep')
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
                      {collaboratorEmail ?? 'Sales Rep'}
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

export function CollaboratorsModule({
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
