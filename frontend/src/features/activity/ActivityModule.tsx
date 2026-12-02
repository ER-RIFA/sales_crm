import { useEffect, useRef, useState, type FormEvent } from 'react'
import { DEAL_ACTIVITY_TYPES, ApiError, isDealActivityResponse, formatCompanyDate, requestJson, getNetworkErrorMessage } from '../../api/contracts'
import type { DealSelection, DealActivityType, SafeDealActivityListItem, DealsPagination } from '../../api/contracts'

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

export function ActivityModule({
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
                    {activity.actor.name ?? 'CRM user'}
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
                  <p className="mt-3 text-sm text-slate-700">
                    Owner reassigned
                    {activity.previousOwnerId ? ' from the previous owner' : ''}
                    {activity.newOwnerId ? ' to the new owner' : ''}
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
