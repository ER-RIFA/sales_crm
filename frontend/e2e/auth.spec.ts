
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

const dashboard = {
  generatedAt: '2026-01-01T00:00:00.000Z',
  timezone: 'UTC',
  openDeals: {
    count: 0,
    byStage: [],
    byOwner: [],
  },
  weightedPipelineValue: { value: '0' },
  dealsWonThisMonth: 0,
  dealsLostThisMonth: 0,
  dealsWonPerWeek: Array.from({ length: 8 }, (_, index) => ({
    weekStart: `2025-12-${String(index + 1).padStart(2, '0')}`,
    count: 0,
  })),
}

const alerts = {
  generatedAt: '2026-01-01T00:00:00.000Z',
  count: 0,
  alerts: [],
}

async function mockAuthenticatedSession(
  page: import('@playwright/test').Page,
  user: TestUser,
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
})

test('Sales Rep can log in and access the dashboard', async ({ page }) => {
  await mockAuthenticatedSession(page, salesRep)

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
})
