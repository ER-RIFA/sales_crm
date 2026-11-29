import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react'

const apiBaseUrl = import.meta.env.VITE_API_BASE_URL || '/api'
const SESSION_TOKEN_KEY = 'sales-crm-token'
const OPEN_STAGES = ['NEW', 'QUALIFIED', 'PROPOSAL', 'NEGOTIATION'] as const

type UserRole = 'MANAGER' | 'SALES_REP'
type DealStage = (typeof OPEN_STAGES)[number]

interface SafeUser {
  id: string
  name: string
  email: string
  role: UserRole
  createdAt: string
  updatedAt: string
}

interface LoginResponse {
  token: string
  user: SafeUser
}

interface RegistrationResponse {
  user: SafeUser
}

interface DashboardResponse {
  generatedAt: string
  timezone: 'UTC'
  openDeals: {
    count: number
    byStage: Array<{ stage: DealStage; count: number }>
    byOwner: Array<{
      ownerSalesRepId: string | null
      ownerName: string | null
      count: number
    }>
  }
  weightedPipelineValue: {
    status: 'pending'
    value: null
    reason: string
  }
  dealsWonThisMonth: number
  dealsLostThisMonth: number
  dealsWonPerWeek: Array<{ weekStart: string; count: number }>
}

interface PastDueAlert {
  dealId: string
  title: string
  expectedCloseDate: string
  stage: DealStage
  ownerSalesRepId: string
}

interface PastDueAlertsResponse {
  generatedAt: string
  count: number
  alerts: PastDueAlert[]
}

interface ApiErrorDetail {
  field: string
  message: string
}

interface RequestOptions {
  method?: 'GET' | 'POST'
  token?: string
  body?: unknown
  signal?: AbortSignal
}

class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly details: ApiErrorDetail[] = [],
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isUnknownArray(value: unknown): value is unknown[] {
  return Array.isArray(value)
}

function isDealStage(value: unknown): value is DealStage {
  return OPEN_STAGES.some((stage) => stage === value)
}

function isSafeUser(value: unknown): value is SafeUser {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.name === 'string' &&
    typeof value.email === 'string' &&
    (value.role === 'MANAGER' || value.role === 'SALES_REP') &&
    typeof value.createdAt === 'string' &&
    typeof value.updatedAt === 'string'
  )
}

function isLoginResponse(value: unknown): value is LoginResponse {
  return isRecord(value) && typeof value.token === 'string' && isSafeUser(value.user)
}

function isRegistrationResponse(value: unknown): value is RegistrationResponse {
  return isRecord(value) && isSafeUser(value.user) && value.user.role === 'SALES_REP'
}

function isCurrentUserResponse(value: unknown): value is { user: SafeUser } {
  return isRecord(value) && isSafeUser(value.user)
}

function isApiErrorDetail(value: unknown): value is ApiErrorDetail {
  return (
    isRecord(value) &&
    typeof value.field === 'string' &&
    typeof value.message === 'string'
  )
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

function isDashboardResponse(value: unknown): value is DashboardResponse {
  if (!isRecord(value) || !isRecord(value.openDeals)) {
    return false
  }

  const openDeals = value.openDeals
  const byStage = openDeals.byStage
  const byOwner = openDeals.byOwner
  const dealsWonPerWeek = value.dealsWonPerWeek
  const weightedPipelineValue = value.weightedPipelineValue
  return (
    typeof value.generatedAt === 'string' &&
    value.timezone === 'UTC' &&
    isCount(openDeals.count) &&
    isUnknownArray(byStage) &&
    byStage.every(
      (row) =>
        isRecord(row) &&
        isDealStage(row.stage) &&
        isCount(row.count),
    ) &&
    isUnknownArray(byOwner) &&
    byOwner.every(
      (row) =>
        isRecord(row) &&
        (typeof row.ownerSalesRepId === 'string' || row.ownerSalesRepId === null) &&
        (typeof row.ownerName === 'string' || row.ownerName === null) &&
        isCount(row.count),
    ) &&
    isRecord(weightedPipelineValue) &&
    weightedPipelineValue.status === 'pending' &&
    weightedPipelineValue.value === null &&
    typeof weightedPipelineValue.reason === 'string' &&
    isCount(value.dealsWonThisMonth) &&
    isCount(value.dealsLostThisMonth) &&
    isUnknownArray(dealsWonPerWeek) &&
    dealsWonPerWeek.length === 8 &&
    dealsWonPerWeek.every(
      (row) =>
        isRecord(row) &&
        typeof row.weekStart === 'string' &&
        isCount(row.count),
    )
  )
}

function isPastDueAlert(value: unknown): value is PastDueAlert {
  return (
    isRecord(value) &&
    typeof value.dealId === 'string' &&
    value.dealId.length > 0 &&
    typeof value.title === 'string' &&
    typeof value.expectedCloseDate === 'string' &&
    Number.isFinite(Date.parse(value.expectedCloseDate)) &&
    isDealStage(value.stage) &&
    typeof value.ownerSalesRepId === 'string' &&
    value.ownerSalesRepId.length > 0
  )
}

function isPastDueAlertsResponse(value: unknown): value is PastDueAlertsResponse {
  if (!isRecord(value) || !isUnknownArray(value.alerts)) {
    return false
  }

  return (
    typeof value.generatedAt === 'string' &&
    Number.isFinite(Date.parse(value.generatedAt)) &&
    isCount(value.count) &&
    value.count === value.alerts.length &&
    value.alerts.every(isPastDueAlert)
  )
}

function formatExpectedCloseDate(value: string): string {
  return new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(value))
}

function getDismissalErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    switch (error.status) {
      case 400:
        return 'This alert request was invalid. Refresh the alert list and try again.'
      case 403:
        return 'You are no longer allowed to dismiss this alert.'
      case 404:
        return 'This Deal is no longer available.'
      case 409:
        return 'This alert may have changed. The alert list will refresh.'
      default:
        return error.message
    }
  }
  return getNetworkErrorMessage(
    error,
    'Unable to dismiss this alert. Check your connection and try again.',
  )
}

async function requestJson(path: string, options: RequestOptions = {}): Promise<unknown> {
  const headers = new Headers()
  if (options.body !== undefined) {
    headers.set('Content-Type', 'application/json')
  }
  if (options.token) {
    headers.set('Authorization', `Bearer ${options.token}`)
  }

  const response = await fetch(`${apiBaseUrl}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    signal: options.signal,
  })

  let payload: unknown = null
  try {
    payload = await response.json()
  } catch {
    payload = null
  }

  if (!response.ok) {
    const message =
      isRecord(payload) && typeof payload.error === 'string'
        ? payload.error
        : 'The request could not be completed.'
    const details =
      isRecord(payload) && Array.isArray(payload.details)
        ? payload.details.filter(isApiErrorDetail)
        : []
    throw new ApiError(message, response.status, details)
  }

  return payload
}

function getNetworkErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    return error.message
  }
  if (error instanceof Error && error.name !== 'TypeError') {
    return error.message
  }
  return fallback
}

interface LoginScreenProps {
  sessionExpired: boolean
  onLogin: (email: string, password: string, signal: AbortSignal) => Promise<LoginResponse>
  onRegister: (
    name: string,
    email: string,
    password: string,
    signal: AbortSignal,
  ) => Promise<void>
  onAuthenticated: (result: LoginResponse) => void
}

function LoginScreen({
  sessionExpired,
  onLogin,
  onRegister,
  onAuthenticated,
}: LoginScreenProps) {
  const [screen, setScreen] = useState<'login' | 'register'>('login')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [pending, setPending] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const [errorDetails, setErrorDetails] = useState<ApiErrorDetail[]>([])
  const [successMessage, setSuccessMessage] = useState('')
  const requestController = useRef<AbortController | null>(null)
  const isRegistering = screen === 'register'

  useEffect(
    () => () => {
      requestController.current?.abort()
    },
    [],
  )

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) {
      return
    }

    if (isRegistering) {
      const emailInput = event.currentTarget.elements.namedItem('email')
      const validationDetails: ApiErrorDetail[] = []
      const normalizedName = name.trim()

      if (!normalizedName) {
        validationDetails.push({ field: 'name', message: 'Enter your full name.' })
      } else if (normalizedName.length > 100) {
        validationDetails.push({
          field: 'name',
          message: 'Your name must be no more than 100 characters.',
        })
      }

      if (!email.trim()) {
        validationDetails.push({ field: 'email', message: 'Enter your email address.' })
      } else if (
        !(emailInput instanceof HTMLInputElement) ||
        !emailInput.validity.valid
      ) {
        validationDetails.push({ field: 'email', message: 'Enter a valid email address.' })
      }

      if (password.length < 8) {
        validationDetails.push({
          field: 'password',
          message: 'Password must be at least 8 characters.',
        })
      } else if (new TextEncoder().encode(password).byteLength > 72) {
        validationDetails.push({
          field: 'password',
          message: 'Password must be no more than 72 UTF-8 bytes.',
        })
      }

      if (!confirmPassword) {
        validationDetails.push({
          field: 'confirmPassword',
          message: 'Confirm your password.',
        })
      } else if (password !== confirmPassword) {
        validationDetails.push({
          field: 'confirmPassword',
          message: 'Passwords do not match.',
        })
      }

      if (validationDetails.length > 0) {
        setErrorMessage('Please correct the following details:')
        setErrorDetails(validationDetails)
        setSuccessMessage('')
        return
      }
    }

    requestController.current?.abort()
    const controller = new AbortController()
    requestController.current = controller
    setPending(true)
    setErrorMessage('')
    setErrorDetails([])
    setSuccessMessage('')

    try {
      if (isRegistering) {
        await onRegister(name.trim(), email.trim(), password, controller.signal)
        if (controller.signal.aborted) {
          return
        }
        setPassword('')
        setConfirmPassword('')
        setScreen('login')
        setSuccessMessage('Your account has been created. You can now sign in.')
      } else {
        const result = await onLogin(email, password, controller.signal)
        if (controller.signal.aborted) {
          return
        }
        setPassword('')
        onAuthenticated(result)
      }
    } catch (error) {
      if (controller.signal.aborted) {
        return
      }
      setErrorMessage(
        getNetworkErrorMessage(
          error,
          'Unable to connect to the server. Check your connection and try again.',
        ),
      )
      if (error instanceof ApiError) {
        setErrorDetails(error.details)
      }
    } finally {
      if (!controller.signal.aborted) {
        setPending(false)
      }
    }
  }

  function switchScreen(nextScreen: 'login' | 'register') {
    if (pending) {
      return
    }
    setScreen(nextScreen)
    setPassword('')
    setConfirmPassword('')
    setErrorMessage('')
    setErrorDetails([])
    setSuccessMessage('')
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-100 px-4 py-10 text-slate-900">
      <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-7 shadow-xl shadow-slate-200/60 sm:p-9">
        <div className="mb-8 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-700 text-sm font-bold text-white">
            SC
          </div>
          <div>
            <p className="text-sm font-semibold text-slate-900">Sales CRM</p>
            <p className="text-xs text-slate-500">Sales workspace</p>
          </div>
        </div>

        <h1 className="text-2xl font-bold tracking-tight">
          {isRegistering ? 'Create your account' : 'Welcome back'}
        </h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          {isRegistering
            ? 'Sign up for a Sales Rep account to get started.'
            : 'Sign in to view your pipeline and sales activity.'}
        </p>

        {sessionExpired && (
          <div
            className="mt-6 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
            role="status"
          >
            Your session has expired. Please sign in again.
          </div>
        )}

        {successMessage && (
          <div
            className="mt-6 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
            role="status"
          >
            {successMessage}
          </div>
        )}

        {errorMessage && (
          <div
            className="mt-6 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
            role="alert"
          >
            <p>{errorMessage}</p>
            {errorDetails.length > 0 && (
              <ul className="mt-2 list-inside list-disc space-y-1">
                {errorDetails.map((detail, index) => (
                  <li key={`${detail.field}-${index}`}>
                    {detail.field ? `${detail.field}: ` : ''}
                    {detail.message}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        <form
          className="mt-7 space-y-5"
          noValidate={isRegistering}
          onSubmit={submit}
        >
          {isRegistering && (
            <div>
              <label
                className="mb-1.5 block text-sm font-medium text-slate-700"
                htmlFor="name"
              >
                Full name
              </label>
              <input
                autoComplete="name"
                className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm outline-none transition focus:border-blue-600 focus:ring-4 focus:ring-blue-100 disabled:bg-slate-100"
                disabled={pending}
                id="name"
                maxLength={100}
                name="name"
                onChange={(event) => setName(event.target.value)}
                required
                type="text"
                value={name}
              />
            </div>
          )}
          <div>
            <label className="mb-1.5 block text-sm font-medium text-slate-700" htmlFor="email">
              Email
            </label>
            <input
              autoComplete="email"
              className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm outline-none transition focus:border-blue-600 focus:ring-4 focus:ring-blue-100 disabled:bg-slate-100"
              disabled={pending}
              id="email"
              name="email"
              onChange={(event) => setEmail(event.target.value)}
              required
              type="email"
              value={email}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-sm font-medium text-slate-700" htmlFor="password">
              Password
            </label>
            <input
              autoComplete={isRegistering ? 'new-password' : 'current-password'}
              className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm outline-none transition focus:border-blue-600 focus:ring-4 focus:ring-blue-100 disabled:bg-slate-100"
              disabled={pending}
              id="password"
              name="password"
              onChange={(event) => setPassword(event.target.value)}
              required
              type="password"
              value={password}
            />
          </div>
          {isRegistering && (
            <div>
              <label
                className="mb-1.5 block text-sm font-medium text-slate-700"
                htmlFor="confirm-password"
              >
                Confirm password
              </label>
              <input
                autoComplete="new-password"
                className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm outline-none transition focus:border-blue-600 focus:ring-4 focus:ring-blue-100 disabled:bg-slate-100"
                disabled={pending}
                id="confirm-password"
                name="confirmPassword"
                onChange={(event) => setConfirmPassword(event.target.value)}
                required
                type="password"
                value={confirmPassword}
              />
            </div>
          )}
          <button
            className="inline-flex w-full items-center justify-center rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-800 focus:outline-none focus:ring-4 focus:ring-blue-200 disabled:cursor-not-allowed disabled:bg-blue-400"
            disabled={pending}
            type="submit"
          >
            {pending
              ? isRegistering
                ? 'Creating account…'
                : 'Signing in…'
              : isRegistering
                ? 'Create account'
                : 'Sign in'}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-slate-600">
          {isRegistering ? 'Already have an account? ' : "Don't have an account? "}
          <button
            className="font-semibold text-blue-700 underline underline-offset-2 hover:text-blue-800 disabled:cursor-not-allowed disabled:opacity-60"
            disabled={pending}
            onClick={() => switchScreen(isRegistering ? 'login' : 'register')}
            type="button"
          >
            {isRegistering ? 'Sign in' : 'Sign up'}
          </button>
        </p>

        <p className="mt-6 text-center text-xs text-slate-500">
          Secure access to your sales workspace
        </p>
      </section>
    </main>
  )
}

type AppModule =
  | 'dashboard'
  | 'companies'
  | 'deals'
  | 'pipeline'
  | 'collaborators'
  | 'activity'
  | 'reports'

const APP_NAVIGATION: Array<{ id: AppModule; label: string }> = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'companies', label: 'Companies' },
  { id: 'deals', label: 'Deals' },
  { id: 'pipeline', label: 'Pipeline' },
  { id: 'collaborators', label: 'Collaborators' },
  { id: 'activity', label: 'Activity' },
  { id: 'reports', label: 'Reports' },
]

function AppModuleIcon({ module }: { module: AppModule }) {
  let contents: ReactNode = null
  switch (module) {
    case 'dashboard':
      contents = (
        <>
          <rect x="3" y="3" width="8" height="8" rx="1.5" />
          <rect x="13" y="3" width="8" height="5" rx="1.5" />
          <rect x="13" y="10" width="8" height="11" rx="1.5" />
          <rect x="3" y="13" width="8" height="8" rx="1.5" />
        </>
      )
      break
    case 'companies':
      contents = (
        <>
          <path d="M3 21h18M5 21V5l7-2v18M19 21V9l-7-2" />
          <path d="M8 7h1m-1 4h1m-1 4h1m6-2h1m-1 4h1" />
        </>
      )
      break
    case 'deals':
      contents = (
        <>
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <path d="M14 2v6h6M8 13h8m-8 4h8" />
        </>
      )
      break
    case 'pipeline':
      contents = (
        <>
          <path d="M3 5h18l-7 8v5l-4 3v-8z" />
          <path d="M7 8h10m-7 3h4" />
        </>
      )
      break
    case 'collaborators':
      contents = (
        <>
          <circle cx="9" cy="8" r="3" />
          <path d="M3 20v-1a6 6 0 0 1 12 0v1zM16 5.2a3 3 0 0 1 0 5.6m2 3.2a5 5 0 0 1 3 4.6V20h-3" />
        </>
      )
      break
    case 'activity':
      contents = <path d="M3 12h4l3-8 4 16 3-8h4" />
      break
    case 'reports':
      contents = (
        <>
          <path d="M4 20V10m8 10V4m8 16v-7" />
          <path d="M2 20h20" />
        </>
      )
      break
  }

  return (
    <svg
      aria-hidden="true"
      className="h-5 w-5 shrink-0"
      fill="none"
      focusable="false"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.8"
      viewBox="0 0 24 24"
    >
      {contents}
    </svg>
  )
}

function PrimaryNavigation({
  activeModule,
  onNavigate,
}: {
  activeModule: AppModule
  onNavigate: (module: AppModule) => void
}) {
  return (
    <nav aria-label="Primary navigation" className="space-y-1">
      {APP_NAVIGATION.map((item) => {
        const isActive = activeModule === item.id
        return (
          <button
            aria-current={isActive ? 'page' : undefined}
            className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition focus:outline-none focus:ring-4 focus:ring-blue-100 ${
              isActive
                ? 'bg-blue-50 text-blue-800'
                : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            }`}
            key={item.id}
            onClick={() => onNavigate(item.id)}
            type="button"
          >
            <AppModuleIcon module={item.id} />
            <span>{item.label}</span>
          </button>
        )
      })}
    </nav>
  )
}

function ModulePlaceholder({ module }: { module: Exclude<AppModule, 'dashboard'> }) {
  const moduleInfo = APP_NAVIGATION.find((item) => item.id === module)
  const title = moduleInfo?.label ?? 'Workspace'

  return (
    <section
      aria-labelledby="module-placeholder-heading"
      className="rounded-2xl border border-slate-200 bg-white px-6 py-12 text-center shadow-sm sm:px-10"
    >
      <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-50 text-blue-700">
        <AppModuleIcon module={module} />
      </div>
      <p className="mt-6 text-sm font-semibold text-blue-700">CRM workspace</p>
      <h1
        className="mt-2 text-2xl font-bold tracking-tight text-slate-900"
        id="module-placeholder-heading"
      >
        {title}
      </h1>
      <p className="mx-auto mt-3 max-w-lg text-sm leading-6 text-slate-600">
        The {title.toLowerCase()} module is being implemented and is not functional yet.
      </p>
    </section>
  )
}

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

function PastDueAlertPanel({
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

interface DashboardViewProps {
  user: SafeUser
  dashboard: DashboardResponse | null
  loading: boolean
  error: string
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
  onLogout: () => void
}

function DashboardView({
  user,
  dashboard,
  loading,
  error,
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
  onLogout,
}: DashboardViewProps) {
  const [activeModule, setActiveModule] = useState<AppModule>('dashboard')
  const [mobileNavigationOpen, setMobileNavigationOpen] = useState(false)
  const activeModuleLabel =
    APP_NAVIGATION.find((item) => item.id === activeModule)?.label ?? 'Dashboard'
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

  function navigateToModule(module: AppModule) {
    setActiveModule(module)
    setMobileNavigationOpen(false)
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-slate-200 bg-white lg:flex">
        <div className="flex h-20 items-center gap-3 border-b border-slate-200 px-6">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-700 text-sm font-bold text-white">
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
          onRetryAlerts={onRetryAlerts}
          pastDueAlerts={pastDueAlerts}
          user={user}
        />

        <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
          {activeModule === 'dashboard' ? (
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
              Updated {dashboard.generatedAt} UTC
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
                value="Pending"
                supportingText={dashboard.weightedPipelineValue.reason}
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
          ) : (
            <ModulePlaceholder module={activeModule} />
          )}
        </main>
      </div>
    </div>
  )
}

interface MetricCardProps {
  label: string
  value: string
  supportingText: string
  accent: 'blue' | 'violet' | 'emerald' | 'amber'
}

function MetricCard({ label, value, supportingText, accent }: MetricCardProps) {
  const accentClasses = {
    blue: 'border-l-blue-600',
    violet: 'border-l-violet-600',
    emerald: 'border-l-emerald-600',
    amber: 'border-l-amber-500',
  }

  return (
    <article
      className={`min-w-0 rounded-xl border border-slate-200 border-l-4 ${accentClasses[accent]} bg-white p-5 shadow-sm`}
    >
      <p className="text-sm font-medium text-slate-600">{label}</p>
      <p className="mt-3 text-3xl font-bold tracking-tight text-slate-900">{value}</p>
      <p className="mt-2 text-xs leading-5 text-slate-500">{supportingText}</p>
    </article>
  )
}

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
          token: sessionToken,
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

  if (authState === 'anonymous') {
    return (
      <LoginScreen
        onAuthenticated={completeLogin}
        onLogin={login}
        onRegister={register}
        sessionExpired={sessionExpired}
      />
    )
  }

  if (!user) {
    return null
  }

  return (
    <DashboardView
      dashboard={dashboard}
      error={dashboardError}
      loading={dashboardLoading}
      pastDueAlerts={pastDueAlerts}
      alertsLoading={alertsLoading}
      alertsError={alertsError}
      dismissalError={dismissalError}
      dismissingDealIds={dismissingDealIds}
      alertsOpen={alertsOpen}
      onDismissAlert={(alert) => void dismissAlert(alert)}
      onLogout={logout}
      onRetry={() => setDashboardRetry((attempt) => attempt + 1)}
      onRetryAlerts={() => setAlertsRetry((attempt) => attempt + 1)}
      onToggleAlerts={() => setAlertsOpen((open) => !open)}
      user={user}
    />
  )
}

export default App
