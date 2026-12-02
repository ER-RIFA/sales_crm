
import { OPEN_STAGES, formatInrDecimal, formatCompanyDate } from '../../api/contracts'
import type {
  DashboardResponse,
  PastDueAlert,
  PastDueAlertsResponse,
  SafeUser,
} from '../../api/contracts'
import { PastDueAlertList } from '../alerts/PastDueAlertList'
import {
  OwnerDonutChart,
  RadialScore,
  StageBarChart,
  WeeklyWinsAreaChart,
} from './DashboardCharts'
import { formatCompactInr } from './chartFormat'

interface DashboardPageProps {
  dashboard: DashboardResponse | null
  loading: boolean
  error: string
  onRetry: () => void
  role?: 'MANAGER' | 'SALES_REP'
  user: SafeUser
  pastDueAlerts: PastDueAlertsResponse | null
  alertsLoading: boolean
  alertsError: string
  dismissalError: string
  dismissingDealIds: ReadonlySet<string>
  onRetryAlerts: () => void
  onDismissAlert: (alert: PastDueAlert) => void
  onOpenDeal: (dealId: string) => void
}

interface MetricCardProps {
  label: string
  value: string
  supportingText: string
  wrapValue?: boolean
  meter?: { percent: number; caption: string; lead?: string; tone?: 'sage' | 'pebble' | 'soft' }
  segments?: Array<{ key: string; label: string; count: number }>
}

const SEGMENT_COLORS = ['bg-sage', 'bg-sage/75', 'bg-sage/50', 'bg-sage/30']

// Currency values keep their exact decimals; a zero fraction such as .0000 is
// dropped from the display, and a non-zero fraction is shown smaller.
function MetricValue({ value }: { value: string }) {
  const match = /^(.*?)(\.\d+)?$/.exec(value)
  const whole = match?.[1] ?? value
  const fraction = match?.[2] ?? ''
  const showFraction = /[1-9]/.test(fraction)

  return (
    <>
      {whole}
      {showFraction && <span className="text-[0.6em] text-pebble">{fraction}</span>}
    </>
  )
}

function MetricCard({
  label,
  value,
  supportingText,
  wrapValue = false,
  meter,
  segments,
}: MetricCardProps) {
  const segmentTotal = segments?.reduce((sum, segment) => sum + segment.count, 0) ?? 0

  return (
    <article className="flex min-w-0 flex-col rounded-xl border border-hairline bg-paper-white p-5 shadow-sm">
      <p className="text-sm text-graphite">{label}</p>
      <p
        className="mt-3 text-[28px] font-medium tabular-nums leading-tight tracking-tight text-ink-black"
        style={wrapValue ? { overflowWrap: 'anywhere' } : undefined}
        title={wrapValue ? value : undefined}
      >
        {wrapValue ? <MetricValue value={value} /> : value}
      </p>

      {meter && (
        <div className="mt-4">
          <div
            aria-hidden="true"
            className="h-1.5 overflow-hidden rounded-full bg-fog"
          >
            <div
              className={`h-full rounded-full ${
                meter.tone === 'pebble' ? 'bg-pebble' : meter.tone === 'soft' ? 'bg-sage/40' : 'bg-sage'
              }`}
              style={{ width: `${Math.max(0, Math.min(100, meter.percent))}%` }}
            />
          </div>
          <div className="mt-2 text-xs tabular-nums text-graphite">
            <span className="font-medium text-ink-black">
              {meter.lead ?? `${Math.round(meter.percent)}%`}
            </span>{' '}
            {meter.caption}
          </div>
        </div>
      )}

      {segments && segmentTotal > 0 && (
        <div className="mt-4">
          <div aria-hidden="true" className="flex h-1.5 gap-0.5 overflow-hidden rounded-full">
            {segments.map((segment, index) =>
              segment.count > 0 ? (
                <div
                  className={SEGMENT_COLORS[index % SEGMENT_COLORS.length]}
                  key={segment.key}
                  style={{ flexGrow: segment.count }}
                  title={`${segment.label}: ${segment.count}`}
                />
              ) : null,
            )}
          </div>
          <div className="mt-2 text-xs text-graphite">Split across {segments.length} stages</div>
        </div>
      )}

      <p className="mt-auto pt-4 text-xs leading-5 text-pebble">{supportingText}</p>
    </article>
  )
}

export function DashboardPage({
  dashboard,
  loading,
  error,
  onRetry,
  role = 'MANAGER',
  user,
  pastDueAlerts,
  alertsLoading,
  alertsError,
  dismissalError,
  dismissingDealIds,
  onRetryAlerts,
  onDismissAlert,
  onOpenDeal,
}: DashboardPageProps) {
  const isSalesRep = role === 'SALES_REP'

  const stageCounts = OPEN_STAGES.map((stage) => ({
    stage,
    count: dashboard?.openDeals.byStage.find((row) => row.stage === stage)?.count ?? 0,
  }))

  const weeklyCounts = dashboard?.dealsWonPerWeek.map((row) => row.count) ?? []
  const maxWeeklyCount = Math.max(0, ...weeklyCounts)

  const ownerRows = (dashboard?.openDeals.byOwner ?? []).map((owner, index) => ({
    key: owner.ownerSalesRepId ?? `unassigned-${index}`,
    count: owner.count,
    label:
      owner.ownerSalesRepId === null
        ? 'Unassigned'
        : isSalesRep && owner.ownerSalesRepId === user.id
          ? 'Owned by you'
          : isSalesRep
            ? `Shared by ${owner.ownerName ?? 'unavailable owner'}`
            : owner.ownerName ?? 'Unavailable',
  }))
  const ownerTotal = ownerRows.reduce((sum, row) => sum + row.count, 0)

  const closedThisMonth = dashboard
    ? dashboard.dealsWonThisMonth + dashboard.dealsLostThisMonth
    : 0
  const winRate = dashboard && closedThisMonth > 0
    ? (dashboard.dealsWonThisMonth / closedThisMonth) * 100
    : 0
  const totalPipelineAmount = Number(dashboard?.totalPipelineValue?.value ?? 0)
  const weightedPipelineAmount = Number(dashboard?.weightedPipelineValue.value ?? 0)
  const pipelineConfidence =
    totalPipelineAmount > 0 ? (weightedPipelineAmount / totalPipelineAmount) * 100 : 0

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
          <p className="text-sm font-semibold text-blue-700">
            {isSalesRep ? 'My Workspace' : 'Overview'}
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            {isSalesRep ? 'My Sales Dashboard' : 'Dashboard'}
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            {isSalesRep
              ? 'Track your accessible deals, pipeline and recent performance.'
              : 'A snapshot of your pipeline and recent outcomes.'}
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
          <div
            className={`grid gap-4 sm:grid-cols-2 ${
              dashboard.totalPipelineValue ? 'xl:grid-cols-5' : 'xl:grid-cols-4'
            }`}
          >
            <MetricCard
              label={isSalesRep ? 'Accessible Open Deals' : 'Open Deals'}
              value={dashboard.openDeals.count.toLocaleString()}
              segments={stageCounts.map(({ stage, count }) => ({ key: stage, label: stage, count }))}
              supportingText={
                isSalesRep
                  ? 'Deals you own or collaborate on'
                  : 'Currently in your pipeline'
              }
            />

            {dashboard.totalPipelineValue && (
              <MetricCard
                label="Total Pipeline Value"
                value={formatInrDecimal(dashboard.totalPipelineValue.value)}
                supportingText="Unweighted visible open Deals"
                meter={
                  dashboard.openDeals.count > 0
                    ? {
                        percent: 100,
                        lead: formatCompactInr(
                          String(totalPipelineAmount / dashboard.openDeals.count),
                        ),
                        caption: 'avg. per open Deal',
                        tone: 'soft',
                      }
                    : undefined
                }
                wrapValue
              />
            )}

            <MetricCard
              label="Weighted Pipeline Value"
              value={formatInrDecimal(dashboard.weightedPipelineValue.value)}
              supportingText="Visible open Deals weighted by stage"
              meter={
                totalPipelineAmount > 0
                  ? { percent: pipelineConfidence, caption: 'of total value' }
                  : undefined
              }
              wrapValue
            />

            <MetricCard
              label="Deals Won This Month"
              value={dashboard.dealsWonThisMonth.toLocaleString()}
              supportingText="UTC calendar month"
              meter={
                closedThisMonth > 0 ? { percent: winRate, caption: 'win rate' } : undefined
              }
            />

            <MetricCard
              label="Deals Lost This Month"
              value={dashboard.dealsLostThisMonth.toLocaleString()}
              supportingText="UTC calendar month"
              meter={
                closedThisMonth > 0
                  ? { percent: 100 - winRate, caption: 'of closed Deals', tone: 'pebble' }
                  : undefined
              }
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
                <h2 className="text-base font-semibold text-slate-900">
                  {isSalesRep ? 'Accessible deals by stage' : 'Open Deals by Stage'}
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  Distribution across open pipeline stages
                </p>
              </div>

              <StageBarChart data={stageCounts} total={dashboard.openDeals.count} />

              <ul aria-label="Open Deals by stage" className="sr-only">
                {stageCounts.map(({ stage, count }) => (
                  <li aria-label={`${stage}: ${count} Deals`} key={stage}>
                    {stage}: {count}
                  </li>
                ))}
              </ul>
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
              <div className="mb-5">
                <h2 className="text-base font-semibold text-slate-900">
                  {isSalesRep ? 'Accessible deals by owner' : 'Open Deals by Owner'}
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  {isSalesRep
                    ? 'Shared deals are grouped by their current owner.'
                    : 'Current Deal ownership'}
                </p>
              </div>

              {dashboard.openDeals.byOwner.length === 0 ? (
                <p className="rounded-lg bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">
                  No owner totals to display.
                </p>
              ) : (
                <OwnerDonutChart data={ownerRows} total={ownerTotal} />
              )}
            </section>
          </div>

          <section className="mt-6 rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
            <div className="mb-6">
              <h2 className="text-base font-semibold text-slate-900">
                Deals Won per Week
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                Eight Monday-start weeks, including the current UTC week
              </p>
            </div>

            {maxWeeklyCount === 0 ? (
              <div
                aria-label="No deals won in the last eight weeks"
                className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-6 text-center"
                role="status"
              >
                <p className="text-sm font-semibold text-slate-800">No deals won yet</p>
                <p className="mx-auto mt-1 max-w-md text-sm leading-6 text-slate-500">
                  Weekly wins will appear here once deals are closed successfully.
                </p>
                <ul
                  aria-label="Eight weekly periods"
                  className="mx-auto mt-5 grid max-w-4xl grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8"
                >
                  {dashboard.dealsWonPerWeek.map((week) => (
                    <li
                      className="rounded-md border border-slate-200 bg-white px-2 py-2 text-xs tabular-nums text-slate-500"
                      key={week.weekStart}
                    >
                      {week.weekStart}
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <>
                <WeeklyWinsAreaChart data={dashboard.dealsWonPerWeek} />
                <ul aria-label="Deals won per week" className="sr-only">
                  {dashboard.dealsWonPerWeek.map((week) => (
                    <li key={week.weekStart}>
                      Week of {week.weekStart}: {week.count} Deals won
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>

          <div
            className={`mt-6 grid gap-6 ${dashboard.totalPipelineValue ? 'xl:grid-cols-2' : ''}`}
          >
            <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
              <div className="mb-5">
                <h2 className="text-base font-semibold text-slate-900">Win Rate This Month</h2>
                <p className="mt-1 text-sm text-slate-500">
                  Won Deals as a share of Deals closed this UTC month
                </p>
              </div>

              {closedThisMonth === 0 ? (
                <p
                  className="rounded-lg bg-slate-50 px-4 py-6 text-center text-sm text-slate-500"
                  role="status"
                >
                  No Deals won or lost this month yet.
                </p>
              ) : (
                <div
                  aria-label={`Win rate ${Math.round(winRate)}%: ${dashboard.dealsWonThisMonth} won, ${dashboard.dealsLostThisMonth} lost`}
                  className="grid items-center gap-6 sm:grid-cols-[minmax(0,11rem)_minmax(0,1fr)]"
                  role="img"
                >
                  <RadialScore caption="win rate" percent={winRate} />
                  <dl className="divide-y divide-slate-100 text-sm">
                    <div className="flex items-center justify-between gap-4 pb-3">
                      <dt className="flex items-center gap-2.5 text-slate-700">
                        <span className="size-2.5 rounded-[3px] bg-sage" />
                        Won
                      </dt>
                      <dd className="font-medium tabular-nums text-ink-black">
                        {dashboard.dealsWonThisMonth.toLocaleString()}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-4 py-3">
                      <dt className="flex items-center gap-2.5 text-slate-700">
                        <span className="size-2.5 rounded-[3px] bg-linen" />
                        Lost
                      </dt>
                      <dd className="font-medium tabular-nums text-ink-black">
                        {dashboard.dealsLostThisMonth.toLocaleString()}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-4 pt-3">
                      <dt className="text-pebble">Closed this month</dt>
                      <dd className="tabular-nums text-graphite">
                        {closedThisMonth.toLocaleString()}
                      </dd>
                    </div>
                  </dl>
                </div>
              )}
            </section>

            {dashboard.totalPipelineValue && (
              <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
                <div className="mb-5">
                  <h2 className="text-base font-semibold text-slate-900">Pipeline Confidence</h2>
                  <p className="mt-1 text-sm text-slate-500">
                    How much of the open pipeline is expected to convert, by stage
                  </p>
                </div>

                {totalPipelineAmount <= 0 ? (
                  <p
                    className="rounded-lg bg-slate-50 px-4 py-6 text-center text-sm text-slate-500"
                    role="status"
                  >
                    No open pipeline value to weigh yet.
                  </p>
                ) : (
                  <div
                    aria-label={`Pipeline confidence ${Math.round(pipelineConfidence)}%`}
                    className="grid items-center gap-6 sm:grid-cols-[minmax(0,11rem)_minmax(0,1fr)]"
                    role="img"
                  >
                    <RadialScore caption="weighted" percent={pipelineConfidence} />
                    <div>
                      <dl className="divide-y divide-slate-100 text-sm">
                        <div className="flex items-center justify-between gap-4 pb-3">
                          <dt className="flex items-center gap-2.5 text-slate-700">
                            <span className="size-2.5 rounded-[3px] bg-sage" />
                            Weighted
                          </dt>
                          <dd className="font-medium tabular-nums text-ink-black">
                            {formatCompactInr(dashboard.weightedPipelineValue.value)}
                          </dd>
                        </div>
                        <div className="flex items-center justify-between gap-4 py-3">
                          <dt className="flex items-center gap-2.5 text-slate-700">
                            <span className="size-2.5 rounded-[3px] bg-linen" />
                            Total
                          </dt>
                          <dd className="font-medium tabular-nums text-ink-black">
                            {formatCompactInr(dashboard.totalPipelineValue.value)}
                          </dd>
                        </div>
                      </dl>
                      <p className="mt-3 border-t border-hairline pt-3 text-xs leading-5 text-pebble">
                        Stage probabilities are a project assumption; see Reports.
                      </p>
                    </div>
                  </div>
                )}
              </section>
            )}
          </div>
        </>
      )}

      {isSalesRep && (
        <section
          aria-labelledby="dashboard-overdue-heading"
          className="mt-6 rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"
        >
          <div className="mb-5">
            <h2
              className="text-base font-semibold text-slate-900"
              id="dashboard-overdue-heading"
            >
              Overdue deals
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Open deals past their expected close date.
            </p>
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
              {pastDueAlerts ? 'Refreshing overdue deals…' : 'Loading overdue deals…'}
            </p>
          )}

          {!pastDueAlerts && !alertsError && !alertsLoading && (
            <p className="text-sm text-slate-600" role="status">
              Overdue deal alerts are unavailable.
            </p>
          )}

          {pastDueAlerts?.alerts.length === 0 && (
            <p
              className="rounded-lg bg-slate-50 px-4 py-6 text-center text-sm text-slate-500"
              role="status"
            >
              No overdue deals.
            </p>
          )}

          {pastDueAlerts && pastDueAlerts.alerts.length > 0 && (
            <PastDueAlertList
              alerts={pastDueAlerts.alerts}
              dismissingDealIds={dismissingDealIds}
              onDismissAlert={onDismissAlert}
              onOpenDeal={onOpenDeal}
              user={user}
            />
          )}
        </section>
      )}
    </>
  )
}
