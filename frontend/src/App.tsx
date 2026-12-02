import { useCallback, useEffect, useRef, useState } from 'react'
import { SESSION_TOKEN_KEY, ApiError, isLoginResponse, isRegistrationResponse, isCurrentUserResponse, isDashboardResponse, isPastDueAlertsResponse, getDismissalErrorMessage, requestJson, getNetworkErrorMessage } from './api/contracts'
import type { SafeUser, LoginResponse, DashboardResponse, PastDueAlert, PastDueAlertsResponse } from './api/contracts'
import { AppRoutes } from './routes/AppRoutes'

function App() {
  const [authState, setAuthState] = useState<
    'checking' | 'anonymous' | 'restore-error' | 'authenticated'
  >('checking')
  const [sessionToken, setSessionToken] = useState<string | null>(null)
  const [user, setUser] = useState<SafeUser | null>(null)
  const [sessionExpired, setSessionExpired] = useState(false)
  const [sessionError, setSessionError] = useState('')
  const [sessionRetry, setSessionRetry] = useState(0)
  const [dashboard, setDashboard] = useState<DashboardResponse | null>(null)
  const [dashboardLoading, setDashboardLoading] = useState(false)
  const [dashboardError, setDashboardError] = useState('')
  const [dashboardRetry, setDashboardRetry] = useState(0)
  const [pastDueAlerts, setPastDueAlerts] = useState<PastDueAlertsResponse | null>(null)
  const [alertsLoading, setAlertsLoading] = useState(false)
  const [alertsError, setAlertsError] = useState('')
  const [dismissalError, setDismissalError] = useState('')
  const [dismissingDealIds, setDismissingDealIds] = useState<Set<string>>(() => new Set())
  const [alertsOpen, setAlertsOpen] = useState(false)
  const [alertsRetry, setAlertsRetry] = useState(0)
  const alertsRequestGenerationRef = useRef(0)
  const alertsSessionGenerationRef = useRef(0)
  const pendingAlertsRefreshRef = useRef(false)
  const alertsFetchControllerRef = useRef<AbortController | null>(null)
  const dismissalControllersRef = useRef(new Map<string, AbortController>())
  const dismissingDealIdsRef = useRef(new Set<string>())

  const clearPastDueAlerts = useCallback(() => {
    alertsSessionGenerationRef.current += 1
    alertsRequestGenerationRef.current += 1
    pendingAlertsRefreshRef.current = false
    alertsFetchControllerRef.current?.abort()
    alertsFetchControllerRef.current = null
    dismissalControllersRef.current.forEach((controller) => controller.abort())
    dismissalControllersRef.current.clear()
    dismissingDealIdsRef.current.clear()
    setPastDueAlerts(null)
    setAlertsLoading(false)
    setAlertsError('')
    setDismissalError('')
    setDismissingDealIds(new Set())
    setAlertsOpen(false)
  }, [])

  const expireSession = useCallback(() => {
    window.sessionStorage.removeItem(SESSION_TOKEN_KEY)
    setSessionToken(null)
    setUser(null)
    setDashboard(null)
    setDashboardError('')
    setSessionError('')
    setSessionExpired(true)
    clearPastDueAlerts()
    setAuthState('anonymous')
  }, [clearPastDueAlerts])

  useEffect(() => {
    let active = true
    const controller = new AbortController()
    const savedToken = window.sessionStorage.getItem(SESSION_TOKEN_KEY)

    setSessionExpired(false)
    setSessionError('')
    if (!savedToken) {
      setAuthState('anonymous')
      return () => {
        active = false
        controller.abort()
      }
    }

    setAuthState('checking')
    void (async () => {
      try {
        const payload = await requestJson('/auth/me', {
          token: savedToken,
          signal: controller.signal,
        })
        if (!isCurrentUserResponse(payload)) {
          throw new Error('The server returned an unexpected session response.')
        }
        if (!active) {
          return
        }
        setSessionToken(savedToken)
        setUser(payload.user)
        setAuthState('authenticated')
      } catch (error) {
        if (!active || controller.signal.aborted) {
          return
        }
        if (error instanceof ApiError && error.status === 401) {
          expireSession()
        } else {
          setSessionError(
            getNetworkErrorMessage(
              error,
              'Unable to verify your saved session. Check your connection and try again.',
            ),
          )
          setAuthState('restore-error')
        }
      }
    })()

    return () => {
      active = false
      controller.abort()
    }
  }, [expireSession, sessionRetry])

  useEffect(() => {
    if (authState !== 'authenticated' || !sessionToken) {
      setDashboard(null)
      setDashboardLoading(false)
      setDashboardError('')
      return
    }

    let active = true
    const controller = new AbortController()
    setDashboardLoading(true)
    setDashboardError('')

    void (async () => {
      try {
        const payload = await requestJson('/dashboard', {
          token: sessionToken,
          signal: controller.signal,
        })
        if (!isDashboardResponse(payload)) {
          throw new Error('The server returned an unexpected dashboard response.')
        }
        if (active) {
          setDashboard(payload)
        }
      } catch (error) {
        if (!active || controller.signal.aborted) {
          return
        }
        if (error instanceof ApiError && error.status === 401) {
          expireSession()
        } else {
          setDashboardError(
            getNetworkErrorMessage(
              error,
              'Unable to load dashboard data. Check your connection and try again.',
            ),
          )
        }
      } finally {
        if (active) {
          setDashboardLoading(false)
        }
      }
    })()

    return () => {
      active = false
      controller.abort()
    }
  }, [authState, sessionToken, dashboardRetry, expireSession])

  useEffect(() => {
    if (authState !== 'authenticated' || !sessionToken) {
      clearPastDueAlerts()
      return
    }

    const token = sessionToken
    let active = true
    const sessionGeneration = alertsSessionGenerationRef.current

    async function refreshAlerts() {
      if (dismissingDealIdsRef.current.size > 0) {
        pendingAlertsRefreshRef.current = true
        alertsRequestGenerationRef.current += 1
        alertsFetchControllerRef.current?.abort()
        alertsFetchControllerRef.current = null
        setAlertsLoading(false)
        return
      }

      pendingAlertsRefreshRef.current = false
      const requestGeneration = ++alertsRequestGenerationRef.current
      alertsFetchControllerRef.current?.abort()
      const controller = new AbortController()
      alertsFetchControllerRef.current = controller
      setAlertsLoading(true)
      setAlertsError('')

      try {
        const payload = await requestJson('/alerts/past-due', {
          token,
          signal: controller.signal,
        })
        if (!isPastDueAlertsResponse(payload)) {
          throw new Error('The server returned an unexpected past-due alerts response.')
        }
        if (
          active &&
          !controller.signal.aborted &&
          sessionGeneration === alertsSessionGenerationRef.current &&
          requestGeneration === alertsRequestGenerationRef.current
        ) {
          setPastDueAlerts(payload)
        }
      } catch (error) {
        if (
          !active ||
          controller.signal.aborted ||
          sessionGeneration !== alertsSessionGenerationRef.current ||
          requestGeneration !== alertsRequestGenerationRef.current
        ) {
          return
        }
        if (error instanceof ApiError && error.status === 401) {
          expireSession()
        } else {
          setAlertsError(
            getNetworkErrorMessage(
              error,
              'Unable to load past-due alerts. Check your connection and try again.',
            ),
          )
        }
      } finally {
        if (
          active &&
          sessionGeneration === alertsSessionGenerationRef.current &&
          requestGeneration === alertsRequestGenerationRef.current
        ) {
          setAlertsLoading(false)
          if (alertsFetchControllerRef.current === controller) {
            alertsFetchControllerRef.current = null
          }
        }
      }
    }

    void refreshAlerts()
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void refreshAlerts()
      }
    }
    document.addEventListener('visibilitychange', handleVisibilityChange)

    return () => {
      active = false
      alertsRequestGenerationRef.current += 1
      alertsFetchControllerRef.current?.abort()
      alertsFetchControllerRef.current = null
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [authState, sessionToken, alertsRetry, clearPastDueAlerts, expireSession])

  useEffect(() => {
    if (
      dismissingDealIds.size > 0 ||
      dismissingDealIdsRef.current.size > 0 ||
      !pendingAlertsRefreshRef.current ||
      authState !== 'authenticated' ||
      !sessionToken
    ) {
      return
    }

    pendingAlertsRefreshRef.current = false
    setAlertsRetry((attempt) => attempt + 1)
  }, [authState, dismissingDealIds, sessionToken])

  async function login(
    email: string,
    password: string,
    signal: AbortSignal,
  ): Promise<LoginResponse> {
    const payload = await requestJson('/auth/login', {
      method: 'POST',
      body: { email, password },
      signal,
    })
    if (!isLoginResponse(payload)) {
      throw new Error('The server returned an unexpected login response.')
    }
    return payload
  }

  async function register(
    name: string,
    email: string,
    password: string,
    signal: AbortSignal,
  ): Promise<void> {
    const payload = await requestJson('/auth/register', {
      method: 'POST',
      body: { name, email, password },
      signal,
    })
    if (!isRegistrationResponse(payload)) {
      throw new Error('The server returned an unexpected registration response.')
    }
  }

  function completeLogin(result: LoginResponse) {
    clearPastDueAlerts()
    window.sessionStorage.setItem(SESSION_TOKEN_KEY, result.token)
    setSessionExpired(false)
    setSessionError('')
    setDashboard(null)
    setUser(result.user)
    setSessionToken(result.token)
    setAuthState('authenticated')
  }

  function logout() {
    clearPastDueAlerts()
    window.sessionStorage.removeItem(SESSION_TOKEN_KEY)
    setSessionToken(null)
    setUser(null)
    setDashboard(null)
    setDashboardError('')
    setSessionError('')
    setSessionExpired(false)
    setAuthState('anonymous')
  }

  async function dismissAlert(alert: PastDueAlert) {
    if (
      authState !== 'authenticated' ||
      !sessionToken ||
      !user ||
      user.id !== alert.ownerSalesRepId ||
      dismissingDealIdsRef.current.has(alert.dealId)
    ) {
      return
    }

    const controller = new AbortController()
    const sessionGeneration = alertsSessionGenerationRef.current
    dismissingDealIdsRef.current.add(alert.dealId)
    dismissalControllersRef.current.set(alert.dealId, controller)
    setDismissingDealIds((current) => new Set(current).add(alert.dealId))
    setDismissalError('')

    try {
      await requestJson(
        `/alerts/past-due/${encodeURIComponent(alert.dealId)}/dismiss`,
        { method: 'POST', token: sessionToken, signal: controller.signal },
      )
      if (
        controller.signal.aborted ||
        sessionGeneration !== alertsSessionGenerationRef.current
      ) {
        return
      }

      alertsRequestGenerationRef.current += 1
      alertsFetchControllerRef.current?.abort()
      alertsFetchControllerRef.current = null
      setAlertsLoading(false)
      setPastDueAlerts((current) => {
        if (!current) {
          return current
        }
        const alerts = current.alerts.filter((item) => item.dealId !== alert.dealId)
        return { ...current, alerts, count: alerts.length }
      })
      setDismissalError('')
      setAlertsError('')
    } catch (error) {
      if (
        controller.signal.aborted ||
        sessionGeneration !== alertsSessionGenerationRef.current
      ) {
        return
      }
      if (error instanceof ApiError && error.status === 401) {
        expireSession()
        return
      }

      setDismissalError(getDismissalErrorMessage(error))
      if (
        error instanceof ApiError &&
        (error.status === 403 || error.status === 404 || error.status === 409)
      ) {
        pendingAlertsRefreshRef.current = true
      }
    } finally {
      if (dismissalControllersRef.current.get(alert.dealId) === controller) {
        dismissalControllersRef.current.delete(alert.dealId)
        dismissingDealIdsRef.current.delete(alert.dealId)
        setDismissingDealIds((current) => {
          const next = new Set(current)
          next.delete(alert.dealId)
          return next
        })
      }
    }
  }

  if (authState === 'checking') {
    return (
      <main
        aria-live="polite"
        className="flex min-h-screen items-center justify-center bg-slate-100 px-4 text-sm text-slate-600"
        role="status"
      >
        Restoring your session…
      </main>
    )
  }

  if (authState === 'restore-error') {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-100 px-4 py-10">
        <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-7 shadow-xl shadow-slate-200/60">
          <p className="text-sm font-semibold text-blue-700">Sales CRM</p>
          <h1 className="mt-3 text-xl font-bold text-slate-900">Session check unavailable</h1>
          <p className="mt-2 text-sm leading-6 text-slate-600">{sessionError}</p>
          <p className="mt-2 text-sm leading-6 text-slate-600">
            Your saved session has been kept. Retry when the service is available, or choose to
            sign in with another account.
          </p>
          <div className="mt-6 flex flex-col gap-3 sm:flex-row">
            <button
              className="rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 focus:outline-none focus:ring-4 focus:ring-blue-200"
              onClick={() => setSessionRetry((attempt) => attempt + 1)}
              type="button"
            >
              Retry session check
            </button>
            <button
              className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-4 focus:ring-blue-100"
              onClick={logout}
              type="button"
            >
              Sign in with another account
            </button>
          </div>
        </section>
      </main>
    )
  }

  return (
    <AppRoutes
      alertsError={alertsError}
      alertsLoading={alertsLoading}
      alertsOpen={alertsOpen}
      dashboard={dashboard}
      dashboardError={dashboardError}
      dashboardLoading={dashboardLoading}
      dismissingDealIds={dismissingDealIds}
      dismissalError={dismissalError}
      isAuthenticated={authState === 'authenticated'}
      onAuthenticated={completeLogin}
      onDismissAlert={(alert) => void dismissAlert(alert)}
      onLogin={login}
      onLogout={logout}
      onRegister={register}
      onRetryAlerts={() => setAlertsRetry((attempt) => attempt + 1)}
      onRetryDashboard={() => setDashboardRetry((attempt) => attempt + 1)}
      onSessionExpired={expireSession}
      onToggleAlerts={() => setAlertsOpen((open) => !open)}
      pastDueAlerts={pastDueAlerts}
      sessionExpired={sessionExpired}
      sessionToken={sessionToken}
      user={user}
    />
  )
}

export default App
