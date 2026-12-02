import { formatExpectedCloseDate } from '../../api/contracts'
import type { PastDueAlert, SafeUser } from '../../api/contracts'

interface PastDueAlertListProps {
  alerts: PastDueAlert[]
  user: SafeUser
  dismissingDealIds: ReadonlySet<string>
  onDismissAlert: (alert: PastDueAlert) => void
  onOpenDeal?: (dealId: string) => void
}

export function PastDueAlertList({
  alerts,
  user,
  dismissingDealIds,
  onDismissAlert,
  onOpenDeal,
}: PastDueAlertListProps) {
  return (
    <ul className="divide-y divide-slate-100">
      {alerts.map((alert) => (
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
          <div className="flex shrink-0 flex-wrap gap-2">
            {onOpenDeal && (
              <button
                aria-label={`Open deal ${alert.title}`}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 transition hover:border-slate-400 hover:bg-slate-50 focus:outline-none focus:ring-4 focus:ring-blue-100"
                onClick={() => onOpenDeal(alert.dealId)}
                type="button"
              >
                Open deal
              </button>
            )}
            {user.id === alert.ownerSalesRepId && (
              <button
                aria-label={`Dismiss past-due alert for ${alert.title}`}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 transition hover:border-slate-400 hover:bg-slate-50 focus:outline-none focus:ring-4 focus:ring-blue-100 disabled:cursor-not-allowed disabled:opacity-60"
                disabled={dismissingDealIds.has(alert.dealId)}
                onClick={() => onDismissAlert(alert)}
                type="button"
              >
                {dismissingDealIds.has(alert.dealId) ? 'Dismissing…' : 'Dismiss'}
              </button>
            )}
          </div>
        </li>
      ))}
    </ul>
  )
}
