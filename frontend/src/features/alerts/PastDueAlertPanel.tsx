import { formatExpectedCloseDate } from '../../api/contracts'
import type { SafeUser, PastDueAlert, PastDueAlertsResponse } from '../../api/contracts'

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

export function PastDueAlertPanel({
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
