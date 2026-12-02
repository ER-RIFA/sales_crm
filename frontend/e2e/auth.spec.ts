
import { expect, test } from '@playwright/test'

type TestUser = {
  id: string
  name: string
  email: string
  role: 'MANAGER' | 'SALES_REP'
  createdAt: string
  updatedAt: string
}

const manager: TestUser = {
  id: '507f1f77bcf86cd799439011',
  name: 'Test Manager',
  email: 'manager@example.com',
  role: 'MANAGER',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

const salesRep: TestUser = {
  id: '507f1f77bcf86cd799439012',
  name: 'Test Sales Rep',
  email: 'salesrep@example.com',
  role: 'SALES_REP',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

const companyId = '507f1f77bcf86cd799439015'
const company = {
  id: companyId,
  name: 'Acme Research',
  industry: 'Technology',
  website: 'https://acme.example',
  ownerSalesRepId: salesRep.id,
  archivedAt: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}
const associatedDeal = {
  id: '507f1f77bcf86cd799439016',
  title: 'Research platform expansion',
  value: '12500.0000',
  expectedCloseDate: '2026-03-15T00:00:00.000Z',
  ownerSalesRepId: salesRep.id,
  companyId,
  stage: 'NEGOTIATION',
  stageBeforeClosure: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  companyName: company.name,
}

const dashboard = {
  generatedAt: '2026-01-01T00:00:00.000Z',
  timezone: 'UTC',
  openDeals: {
    count: 0,
    byStage: [
      { stage: 'NEW', count: 0 },
      { stage: 'QUALIFIED', count: 0 },
      { stage: 'PROPOSAL', count: 0 },
      { stage: 'NEGOTIATION', count: 0 },
    ],
    byOwner: [],
  },
  totalPipelineValue: { value: '0' },
  weightedPipelineValue: { value: '0' },
  dealsWonThisMonth: 0,
  dealsLostThisMonth: 0,
  dealsWonPerWeek: Array.from({ length: 8 }, (_, index) => ({
    weekStart: `2025-12-${String(index + 1).padStart(2, '0')}`,
    count: 0,
  })),
}

const salesRepDashboard = {
  ...dashboard,
  openDeals: {
    count: 2,
    byStage: [
      { stage: 'NEW', count: 1 },
      { stage: 'QUALIFIED', count: 0 },
      { stage: 'PROPOSAL', count: 1 },
      { stage: 'NEGOTIATION', count: 0 },
    ],
    byOwner: [
      { ownerSalesRepId: salesRep.id, ownerName: salesRep.name, count: 1 },
      {
        ownerSalesRepId: '507f1f77bcf86cd799439014',
        ownerName: 'Another Sales Rep',
        count: 1,
      },
    ],
  },
  totalPipelineValue: { value: '3201.0000' },
  weightedPipelineValue: { value: '800.2500' },
  dealsWonPerWeek: dashboard.dealsWonPerWeek.map((week, index) => ({
    ...week,
    count: index === 2 ? 2 : index === 4 ? 1 : 0,
  })),
}

const alerts = {
  generatedAt: '2026-01-01T00:00:00.000Z',
  count: 0,
  alerts: [],
}

const overdueDealId = '507f1f77bcf86cd799439013'
const overdueAlerts = {
  generatedAt: '2026-01-01T00:00:00.000Z',
  count: 1,
  alerts: [
    {
      dealId: overdueDealId,
      title: 'Northstar renewal',
      expectedCloseDate: '2025-12-15T00:00:00.000Z',
      stage: 'NEGOTIATION',
      ownerSalesRepId: salesRep.id,
    },
  ],
}

interface MockOptions {
  dashboardStatus?: number
  alertsStatus?: number
  dashboardData?: typeof dashboard | typeof salesRepDashboard
  pastDueAlerts?: typeof alerts | typeof overdueAlerts
}

async function mockAuthenticatedSession(
  page: import('@playwright/test').Page,
  user: TestUser,
  options: MockOptions = {},
) {
  await page.route('**/api/auth/login', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ token: 'test-token', user }),
    })
  })

  await page.route('**/api/dashboard', async (route) => {
    await route.fulfill({
      status: options.dashboardStatus ?? 200,
      contentType: 'application/json',
      body: JSON.stringify(
        options.dashboardStatus && options.dashboardStatus >= 400
          ? { error: 'Dashboard temporarily unavailable.' }
          : (options.dashboardData ?? dashboard),
      ),
    })
  })

  await page.route('**/api/alerts/past-due', async (route) => {
    await route.fulfill({
      status: options.alertsStatus ?? 200,
      contentType: 'application/json',
      body: JSON.stringify(
        options.alertsStatus && options.alertsStatus >= 400
          ? { error: 'Past-due alerts temporarily unavailable.' }
          : (options.pastDueAlerts ?? alerts),
      ),
    })
  })
}

test('unauthenticated users are redirected to login', async ({ page }) => {
  await page.goto('/companies')

  await expect(page).toHaveURL(/\/login$/)
  await expect(
    page.getByRole('heading', { name: 'Welcome back' }),
  ).toBeVisible()
})

test('Manager can log in and access the dashboard', async ({ page }) => {
  await mockAuthenticatedSession(page, manager)

  await page.goto('/login')
  await page.getByLabel('Email').fill(manager.email)
  await page.getByLabel('Password').fill('test-password')
  await page.getByRole('button', { name: 'Sign in' }).click()

  await expect(page).toHaveURL('/')
  await expect(
    page.getByRole('banner').getByText('Test Manager'),
  ).toBeVisible()
  await expect(
    page.getByRole('navigation', { name: 'Primary navigation' }),
  ).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Open Deals by Stage' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Open Deals by Owner' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Deals Won per Week' })).toBeVisible()
  const weeklyWinsEmptyState = page.getByRole('status', {
    name: 'No deals won in the last eight weeks',
  })
  await expect(weeklyWinsEmptyState.getByText('No deals won yet')).toBeVisible()
  await expect(
    weeklyWinsEmptyState.getByRole('list', { name: 'Eight weekly periods' }).getByRole('listitem'),
  ).toHaveCount(8)
  await expect(page.getByRole('list', { name: 'Deals won per week' })).toHaveCount(0)
  await expect(page.getByText('Total Pipeline Value')).toBeVisible()
  await expect(page.getByText('Weighted Pipeline Value')).toBeVisible()
  await expect(page.getByText('Deals Won This Month')).toBeVisible()
  await expect(page.getByText('Deals Lost This Month')).toBeVisible()
})

test('pipeline currency values stay within KPI cards at desktop, tablet, and mobile widths', async ({ page }) => {
  const longCurrencyValue = '1234567890123.4567'
  await mockAuthenticatedSession(page, manager, {
    dashboardData: {
      ...dashboard,
      totalPipelineValue: { value: longCurrencyValue },
      weightedPipelineValue: { value: longCurrencyValue },
    },
  })

  await page.goto('/login')
  await page.getByLabel('Email').fill(manager.email)
  await page.getByLabel('Password').fill('test-password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page).toHaveURL('/')

  const labels = [
    'Open Deals',
    'Total Pipeline Value',
    'Weighted Pipeline Value',
    'Deals Won This Month',
    'Deals Lost This Month',
  ]
  const expectedCurrency = '₹12,34,56,78,90,123.4567'

  for (const viewport of [
    { width: 1440, height: 1000 },
    { width: 768, height: 1024 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport)

    for (const label of labels) {
      const card = page.getByText(label, { exact: true }).locator('..')
      await expect(card).toBeVisible()
      await expect(card).toHaveCount(1)
    }

    for (const label of ['Total Pipeline Value', 'Weighted Pipeline Value']) {
      const card = page.getByText(label, { exact: true }).locator('..')
      const value = card.locator('p').nth(1)
      await expect(value).toHaveText(expectedCurrency)
      const dimensions = await value.evaluate((element) => ({
        clientWidth: element.clientWidth,
        scrollWidth: element.scrollWidth,
        right: element.getBoundingClientRect().right,
        cardRight: element.closest('article')!.getBoundingClientRect().right,
      }))
      expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.clientWidth)
      expect(dimensions.right).toBeLessThanOrEqual(dimensions.cardRight)
    }
  }
})

test('Sales Rep can log in and access the dashboard', async ({ page }) => {
  await mockAuthenticatedSession(page, salesRep, { dashboardData: salesRepDashboard })

  await page.goto('/login')
  await page.getByLabel('Email').fill(salesRep.email)
  await page.getByLabel('Password').fill('test-password')
  await page.getByRole('button', { name: 'Sign in' }).click()

  await expect(page).toHaveURL('/')
  await expect(
    page.getByRole('banner').getByText('Test Sales Rep'),
  ).toBeVisible()
  await expect(
    page.getByRole('navigation', { name: 'Primary navigation' }),
  ).toBeVisible()
  await expect(
    page.getByRole('heading', { name: 'My Sales Dashboard', level: 1 }),
  ).toBeVisible()
  await expect(
    page.getByRole('heading', { name: 'Accessible deals by stage' }),
  ).toBeVisible()
  await expect(
    page.getByRole('heading', { name: 'Accessible deals by owner' }),
  ).toBeVisible()
  await expect(page.getByText('Accessible Open Deals')).toBeVisible()
  await expect(page.getByRole('list', { name: 'Deals won per week' }).getByRole('listitem')).toHaveCount(8)
  await expect(page.getByText('Owned by you')).toBeVisible()
  await expect(page.getByText('Shared by Another Sales Rep')).toBeVisible()
  await expect(page.locator('[aria-label="QUALIFIED: 0 Deals"] > div')).toHaveCSS(
    'width',
    '0px',
  )
  await expect(page.locator('[aria-label="QUALIFIED: 0 Deals"]')).toHaveCSS(
    'background-color',
    'rgb(246, 246, 246)',
  )
})

test('Company details show deals accessible to the signed-in user', async ({ page }) => {
  await mockAuthenticatedSession(page, manager)
  await page.route('**/api/auth/me', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ user: manager }),
    })
  })
  await page.route('**/api/users/sales-reps', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ users: [] }),
    })
  })
  await page.route('**/api/companies**', async (route) => {
    const path = new URL(route.request().url()).pathname
    const body = path.endsWith('/collaborators')
      ? { collaborators: [] }
      : path.endsWith('/collaborator-options')
        ? { users: [] }
        : path.endsWith(companyId)
          ? { company }
          : { companies: [company] }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(body),
    })
  })
  await page.route('**/api/deals**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        deals: [associatedDeal],
        pagination: { page: 1, pageSize: 100, total: 1, totalPages: 1 },
      }),
    })
  })

  await page.goto('/login')
  await page.getByLabel('Email').fill(manager.email)
  await page.getByLabel('Password').fill('test-password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page).toHaveURL('/')
  await page.goto(`/companies/${companyId}`)

  await expect(page.getByRole('heading', { name: company.name, level: 1 })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Deals for this Company' })).toBeVisible()
  await expect(page.getByText(associatedDeal.title)).toBeVisible()
  await expect(page.getByText(/NEGOTIATION/)).toBeVisible()
  await expect(page.getByText('₹12,500.0000')).toBeVisible()
})

test('Sales Rep dashboard shows overdue deal details and opens the deal', async ({ page }) => {
  await mockAuthenticatedSession(page, salesRep, { pastDueAlerts: overdueAlerts })
  await page.route('**/api/deals**', async (route) => {
    const path = new URL(route.request().url()).pathname
    const isDealDetail = path === `/api/deals/${overdueDealId}`
    await route.fulfill({
      status: isDealDetail ? 404 : 200,
      contentType: 'application/json',
      body: JSON.stringify(
        isDealDetail
          ? { error: 'Deal details are not part of this test.' }
          : {
              deals: [],
              pagination: { page: 1, pageSize: 25, total: 0, totalPages: 0 },
            },
      ),
    })
  })
  await page.route('**/api/companies', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ companies: [] }),
    })
  })

  await page.goto('/login')
  await page.getByLabel('Email').fill(salesRep.email)
  await page.getByLabel('Password').fill('test-password')
  await page.getByRole('button', { name: 'Sign in' }).click()

  const alertPanel = page.locator('#past-due-alert-panel')
  await page.getByRole('button', { name: 'Past-due alerts, 1 alerts' }).click()
  await expect(alertPanel).toBeVisible()
  await alertPanel.getByRole('button', { name: 'Open deal Northstar renewal' }).click()
  await expect(page).toHaveURL(`/deals/${overdueDealId}`)

  await page.goBack()
  await expect(page).toHaveURL('/')

  const overdueSection = page.getByRole('region', { name: 'Overdue deals' })
  await expect(overdueSection.getByText('Northstar renewal')).toBeVisible()
  await expect(overdueSection.getByText(/Expected close:/)).toBeVisible()
  await expect(overdueSection.getByText('Stage: NEGOTIATION')).toBeVisible()

  await overdueSection.getByRole('button', { name: 'Open deal Northstar renewal' }).click()
  await expect(page).toHaveURL(`/deals/${overdueDealId}`)
})

test('Sales Rep can dismiss an overdue alert from the dashboard', async ({ page }) => {
  let dismissalRequests = 0
  await mockAuthenticatedSession(page, salesRep, { pastDueAlerts: overdueAlerts })
  await page.route('**/api/alerts/past-due/*/dismiss', async (route) => {
    dismissalRequests += 1
    await route.fulfill({ status: 204 })
  })

  await page.goto('/login')
  await page.getByLabel('Email').fill(salesRep.email)
  await page.getByLabel('Password').fill('test-password')
  await page.getByRole('button', { name: 'Sign in' }).click()

  const overdueSection = page.getByRole('region', { name: 'Overdue deals' })
  await overdueSection
    .getByRole('button', { name: 'Dismiss past-due alert for Northstar renewal' })
    .click()

  await expect(overdueSection.getByText('No overdue deals.')).toBeVisible()
  expect(dismissalRequests).toBe(1)
})

test('Sales Rep dashboard renders empty overdue state and dashboard errors', async ({ page }) => {
  await mockAuthenticatedSession(page, salesRep, {
    dashboardStatus: 503,
    alertsStatus: 503,
  })

  await page.goto('/login')
  await page.getByLabel('Email').fill(salesRep.email)
  await page.getByLabel('Password').fill('test-password')
  await page.getByRole('button', { name: 'Sign in' }).click()

  await expect(
    page.getByRole('alert').filter({ hasText: 'Dashboard temporarily unavailable.' }),
  ).toBeVisible()
  await expect(
    page.getByRole('alert').filter({ hasText: 'Past-due alerts temporarily unavailable.' }),
  ).toBeVisible()

  await page.route('**/api/dashboard', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(dashboard),
    })
  })
  await page.route('**/api/alerts/past-due', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(alerts),
    })
  })
  await page.getByRole('button', { name: 'Retry', exact: true }).click()
  await page.getByRole('button', { name: 'Retry alerts' }).click()

  await expect(page.getByText('No overdue deals.')).toBeVisible()
})
