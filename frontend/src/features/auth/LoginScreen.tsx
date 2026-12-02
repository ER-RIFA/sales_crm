import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { ApiError, getNetworkErrorMessage } from '../../api/contracts'
import type { LoginResponse, ApiErrorDetail } from '../../api/contracts'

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

export function LoginScreen({
  sessionExpired,
  onLogin,
  onRegister,
  onAuthenticated,
}: LoginScreenProps) {
  const location = useLocation()
  const navigate = useNavigate()
  const registrationComplete =
    typeof location.state === 'object' &&
    location.state !== null &&
    'accountCreated' in location.state &&
    location.state.accountCreated === true
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [pending, setPending] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const [errorDetails, setErrorDetails] = useState<ApiErrorDetail[]>([])
  const [successMessage, setSuccessMessage] = useState('')
  const currentSuccessMessage = registrationComplete
    ? 'Your account has been created. You can now sign in.'
    : successMessage
  const requestController = useRef<AbortController | null>(null)
  const isRegistering = location.pathname === '/register'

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
        navigate('/login', { replace: true, state: { accountCreated: true } })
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
    navigate(nextScreen === 'register' ? '/register' : '/login')
    setPassword('')
    setConfirmPassword('')
    setErrorMessage('')
    setErrorDetails([])
    setSuccessMessage('')
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-fog px-4 py-10 text-ink-black">
      <section className="w-full max-w-md rounded-xl border border-hairline bg-paper-white p-7 shadow-sm sm:p-9">
        <div className="mb-8 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-warm-charcoal text-sm font-medium text-paper-white">
            SC
          </div>
          <div>
            <p className="text-sm font-medium text-ink-black">Sales CRM</p>
            <p className="text-xs text-graphite">Sales workspace</p>
          </div>
        </div>

        <h1 className="text-[32px]">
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

        {currentSuccessMessage && (
          <div
            className="mt-6 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
            role="status"
          >
            {currentSuccessMessage}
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
