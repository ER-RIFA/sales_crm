import { OPEN_STAGES, formatInrDecimal, formatCompanyDate } from '../../api/contracts'
import type { DashboardResponse } from '../../api/contracts'

interface DashboardPageProps {
  dashboard: DashboardResponse | null
  loading: boolean
  error: string
  onRetry: () => void
}

interface MetricCardProps {
  label: string
  value: string
  supportingText: string
  accent: 'blue' | 'violet' | 'emerald' | 'amber'
}

function MetricCard({ label, value, supportingText }: MetricCardProps) {
  return (
    <article className="min-w-0 rounded-xl border border-hairline bg-paper-white p-5 shadow-sm">
      <p className="text-sm text-graphite">{label}</p>
      <p className="mt-3 text-[32px] font-medium tabular-nums leading-none text-ink-black">{value}</p>
      <p className="mt-3 text-xs leading-5 text-pebble">{supportingText}</p>
    </article>
  )
}

export function DashboardPage({ dashboard, loading, error, onRetry }: DashboardPageProps) {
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

  return (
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
              Updated {formatCompanyDate(dashboard.generatedAt)}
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
                value={dashboard ? formatInrDecimal(dashboard.weightedPipelineValue.value) : '—'}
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
  )
}
