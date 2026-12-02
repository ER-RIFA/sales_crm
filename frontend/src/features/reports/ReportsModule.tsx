import { useEffect, useRef, useState } from 'react'
import { apiBaseUrl, ApiError, isRecord, formatInrDecimal, getNetworkErrorMessage } from '../../api/contracts'
import type { DashboardResponse } from '../../api/contracts'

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

export function ReportsModule({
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
            {dashboard ? formatInrDecimal(dashboard.weightedPipelineValue.value) : '—'}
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
