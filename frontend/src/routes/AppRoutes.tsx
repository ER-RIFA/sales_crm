
import { useCallback, useMemo } from 'react'
import { Navigate, Route, Routes, useNavigate, useParams } from 'react-router-dom'
import type {
  DashboardResponse,
  DealSelection,
  LoginResponse,
  PastDueAlert,
  PastDueAlertsResponse,
  SafeUser,
} from '../api/contracts'
import { ActivityModule } from '../features/activity/ActivityModule'
import { CompaniesModule } from '../features/companies/CompaniesModule'
import { CollaboratorsModule } from '../features/collaborators/CollaboratorsModule'
import { DashboardPage } from '../features/dashboard/DashboardPage'
import { DealsModule } from '../features/deals/DealsModule'
import { LoginScreen } from '../features/auth/LoginScreen'
import { ReportsModule } from '../features/reports/ReportsModule'
import { WorkspaceLayout } from '../layouts/WorkspaceLayout'
import { ProtectedRoute } from './ProtectedRoute'

const noOperation = () => {}

interface AppRoutesProps {
  isAuthenticated: boolean
  user: SafeUser | null
  sessionToken: string | null
  sessionExpired: boolean
  dashboard: DashboardResponse | null
  dashboardLoading: boolean
  dashboardError: string
  pastDueAlerts: PastDueAlertsResponse | null
  alertsLoading: boolean
  alertsError: string
  dismissalError: string
  dismissingDealIds: ReadonlySet<string>
  alertsOpen: boolean
  onLogin: (email: string, password: string, signal: AbortSignal) => Promise<LoginResponse>
  onRegister: (
    name: string,
    email: string,
    password: string,
    signal: AbortSignal,
  ) => Promise<void>
  onAuthenticated: (result: LoginResponse) => void
  onLogout: () => void
  onRetryDashboard: () => void
  onRetryAlerts: () => void
  onToggleAlerts: () => void
  onDismissAlert: (alert: PastDueAlert) => void
  onSessionExpired: () => void
}

interface CompanyRouteProps {
  user: SafeUser
  sessionToken: string | null
  onSessionExpired: () => void
}

function CompanyRoute({ user, sessionToken, onSessionExpired }: CompanyRouteProps) {
  const { id } = useParams()

  return (
    <CompaniesModule
      initialCompanyId={id ?? null}
      onInitialCompanyHandled={noOperation}
      onSessionExpired={onSessionExpired}
      sessionToken={sessionToken}
      user={user}
    />
  )
}

interface DealRouteProps {
  user: SafeUser
  sessionToken: string | null
  onSessionExpired: () => void
  view: 'deals' | 'pipeline'
}

function DealRoute({ user, sessionToken, onSessionExpired, view }: DealRouteProps) {
  const { id } = useParams()

  const initialDeal = useMemo(
    () => (id ? { id, ownerSalesRepId: '', companyName: null } : null),
    [id],
  )

  return (
    <DealsModule
      initialDeal={initialDeal}
      onInitialDealHandled={noOperation}
      onSessionExpired={onSessionExpired}
      sessionToken={sessionToken}
      user={user}
      view={view}
    />
  )
}

export function AppRoutes(props: AppRoutesProps) {
  const navigate = useNavigate()

  const openCompany = useCallback(
    (companyId: string) => navigate(`/companies/${encodeURIComponent(companyId)}`),
    [navigate],
  )

  const openDeal = useCallback(
    (deal: DealSelection) => navigate(`/deals/${encodeURIComponent(deal.id)}`),
    [navigate],
  )

  const openDealById = useCallback(
    (dealId: string) => navigate(`/deals/${encodeURIComponent(dealId)}`),
    [navigate],
  )

  const user = props.user

  if (!props.isAuthenticated || !user) {
    return (
      <Routes>
        <Route
          element={
            <LoginScreen
              onAuthenticated={props.onAuthenticated}
              onLogin={props.onLogin}
              onRegister={props.onRegister}
              sessionExpired={props.sessionExpired}
            />
          }
          path="/login"
        />
        <Route
          element={
            <LoginScreen
              onAuthenticated={props.onAuthenticated}
              onLogin={props.onLogin}
              onRegister={props.onRegister}
              sessionExpired={props.sessionExpired}
            />
          }
          path="/register"
        />
        <Route element={<Navigate replace to="/login" />} path="*" />
      </Routes>
    )
  }

  return (
    <Routes>
      <Route element={<Navigate replace to="/" />} path="/login" />
      <Route element={<Navigate replace to="/" />} path="/register" />

      <Route
        element={
          <ProtectedRoute isAuthenticated={props.isAuthenticated && user !== null} />
        }
      >
        <Route
          element={
            <WorkspaceLayout
              alertsError={props.alertsError}
              alertsLoading={props.alertsLoading}
              alertsOpen={props.alertsOpen}
              dismissalError={props.dismissalError}
              dismissingDealIds={props.dismissingDealIds}
              onDismissAlert={props.onDismissAlert}
              onOpenDeal={openDealById}
              onLogout={props.onLogout}
              onRetry={props.onRetryDashboard}
              onRetryAlerts={props.onRetryAlerts}
              onToggleAlerts={props.onToggleAlerts}
              pastDueAlerts={props.pastDueAlerts}
              sessionToken={props.sessionToken}
              user={user}
            />
          }
        >
          <Route
            element={
              <DashboardPage
                dashboard={props.dashboard}
                error={props.dashboardError}
                loading={props.dashboardLoading}
                onRetry={props.onRetryDashboard}
                role={user.role}
                user={user}
                pastDueAlerts={props.pastDueAlerts}
                alertsLoading={props.alertsLoading}
                alertsError={props.alertsError}
                dismissalError={props.dismissalError}
                dismissingDealIds={props.dismissingDealIds}
                onRetryAlerts={props.onRetryAlerts}
                onDismissAlert={props.onDismissAlert}
                onOpenDeal={openDealById}
              />
            }
            index
          />

          <Route
            element={
              <CompanyRoute
                onSessionExpired={props.onSessionExpired}
                sessionToken={props.sessionToken}
                user={user}
              />
            }
            path="companies"
          />

          <Route
            element={
              <CompanyRoute
                onSessionExpired={props.onSessionExpired}
                sessionToken={props.sessionToken}
                user={user}
              />
            }
            path="companies/:id"
          />

          <Route
            element={
              <DealRoute
                onSessionExpired={props.onSessionExpired}
                sessionToken={props.sessionToken}
                user={user}
                view="deals"
              />
            }
            path="deals"
          />

          <Route
            element={
              <DealRoute
                onSessionExpired={props.onSessionExpired}
                sessionToken={props.sessionToken}
                user={user}
                view="deals"
              />
            }
            path="deals/:id"
          />

          <Route
            element={
              <DealRoute
                onSessionExpired={props.onSessionExpired}
                sessionToken={props.sessionToken}
                user={user}
                view="pipeline"
              />
            }
            path="pipeline"
          />

          <Route
            element={
              <CollaboratorsModule
                onOpenCompany={openCompany}
                onOpenDeal={openDeal}
                onSessionExpired={props.onSessionExpired}
                sessionToken={props.sessionToken}
                user={user}
              />
            }
            path="collaborators"
          />

          <Route
            element={
              <ActivityModule
                onOpenDeal={openDeal}
                onSessionExpired={props.onSessionExpired}
                sessionToken={props.sessionToken}
              />
            }
            path="activity"
          />

          <Route
            element={
              <ReportsModule
                dashboard={props.dashboard}
                error={props.dashboardError}
                loading={props.dashboardLoading}
                onRetry={props.onRetryDashboard}
                onSessionExpired={props.onSessionExpired}
                sessionToken={props.sessionToken}
              />
            }
            path="reports"
          />

          <Route element={<Navigate replace to="/" />} path="*" />
        </Route>
      </Route>
    </Routes>
  )
}
