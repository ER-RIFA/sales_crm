import { useEffect, useRef, useState } from 'react'
import { Outlet, useLocation, useNavigate } from 'react-router-dom'
import type { SafeUser, PastDueAlert, PastDueAlertsResponse } from '../api/contracts'
import { PastDueAlertPanel } from '../features/alerts/PastDueAlertPanel'
import { APP_NAVIGATION, type AppModule } from './navigation'
import { PrimaryNavigation } from './PrimaryNavigation'

interface WorkspaceLayoutProps {
  user: SafeUser
  sessionToken: string | null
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
  onOpenDeal: (dealId: string) => void
  onLogout: () => void
}

export function WorkspaceLayout({
  user,
  sessionToken,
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
  onOpenDeal,
  onLogout,
}: WorkspaceLayoutProps) {
  const [mobileNavigationOpen, setMobileNavigationOpen] = useState(false)
  const location = useLocation()
  const navigate = useNavigate()
  const activeModule: AppModule = location.pathname.startsWith('/companies')
    ? 'companies'
    : location.pathname.startsWith('/deals')
      ? 'deals'
      : location.pathname === '/pipeline'
        ? 'pipeline'
        : location.pathname === '/collaborators'
          ? 'collaborators'
          : location.pathname === '/activity'
            ? 'activity'
            : location.pathname === '/reports'
              ? 'reports'
              : 'dashboard'
  const activeModuleLabel =
    APP_NAVIGATION.find((item) => item.id === activeModule)?.label ?? 'Dashboard'
  const previousModuleRef = useRef(activeModule)
  const onRetryRef = useRef(onRetry)

  useEffect(() => {
    onRetryRef.current = onRetry
  }, [onRetry])

  useEffect(() => {
    if (activeModule === 'reports' && previousModuleRef.current !== 'reports' && sessionToken) {
      onRetryRef.current()
    }
    previousModuleRef.current = activeModule
  }, [activeModule, sessionToken])

  function navigateToModule(module: AppModule) {
    const destinations: Record<AppModule, string> = {
      dashboard: '/',
      companies: '/companies',
      deals: '/deals',
      pipeline: '/pipeline',
      collaborators: '/collaborators',
      activity: '/activity',
      reports: '/reports',
    }
    navigate(destinations[module])
    setMobileNavigationOpen(false)
  }

  return (
    <div className="min-h-screen bg-paper-white text-ink-black">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-hairline bg-paper-white lg:flex">
        <div className="flex h-20 items-center gap-3 border-b border-hairline px-6">
          <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-warm-charcoal text-sm font-medium text-paper-white">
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
          onOpenDeal={onOpenDeal}
          onRetryAlerts={onRetryAlerts}
          pastDueAlerts={pastDueAlerts}
          user={user}
        />

        <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
          <Outlet />
        </main>
      </div>
    </div>
  )
}