import { expect, test, type Page } from '@playwright/test'

type PipelineStage =
  | 'NEW'
  | 'QUALIFIED'
  | 'PROPOSAL'
  | 'NEGOTIATION'
  | 'WON'
  | 'LOST'

const salesRep = {
  id: '507f1f77bcf86cd799439012',
  name: 'Pipeline Sales Rep',
  email: 'pipeline@example.com',
  role: 'SALES_REP' as const,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

const testDealId = '507f1f77bcf86cd799439013'
const testCompanyId = '507f1f77bcf86cd799439014'

function createDeal(stage: PipelineStage) {
  return {
    id: testDealId,
    title: 'Northstar renewal',
    value: '125000.50',
    expectedCloseDate: '2026-12-15T00:00:00.000Z',
    ownerSalesRepId: salesRep.id,
    companyId: testCompanyId,
    companyName: 'Northstar',
    stage,
    stageBeforeClosure: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  }
}

interface PipelineMockOptions {
  initialStage?: PipelineStage
  stageUpdateStatus?: number
}

async function openPipeline(
  page: Page,
  options: PipelineMockOptions = {},
) {
  let currentStage = options.initialStage ?? 'NEW'
  const stageUpdateRequests: Array<{ stage: string; reason?: string }> = []

  await page.route('**/api/auth/login', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ token: 'test-token', user: salesRep }),
    })
  })
  await page.route('**/api/dashboard', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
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
        weightedPipelineValue: { value: '0' },
        dealsWonThisMonth: 0,
        dealsLostThisMonth: 0,
        dealsWonPerWeek: Array.from({ length: 8 }, (_, index) => ({
          weekStart: `2025-12-${String(index + 1).padStart(2, '0')}`,
          count: 0,
        })),
      }),
    })
  })
  await page.route('**/api/alerts/past-due', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        generatedAt: '2026-01-01T00:00:00.000Z',
        count: 0,
        alerts: [],
      }),
    })
  })
  await page.route('**/api/companies**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ companies: [] }),
    })
  })
  await page.route('**/api/deals**', async (route) => {
    const url = new URL(route.request().url())
    const path = url.pathname

    if (route.request().method() === 'PATCH' && path.endsWith('/stage')) {
      const request = route.request().postDataJSON() as {
        stage: string
        reason?: string
      }
      stageUpdateRequests.push(request)
      const status = options.stageUpdateStatus ?? 200
      if (status >= 400) {
        await route.fulfill({
          status,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'You do not have permission to change this Deal stage.' }),
        })
        return
      }
      currentStage = request.stage as PipelineStage
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          deal: {
            ...createDeal(currentStage),
            companyName: undefined,
          },
        }),
      })
      return
    }

    if (path === '/api/deals') {
      const stage = url.searchParams.get('stage') as PipelineStage | null
      const deals = stage === currentStage ? [createDeal(currentStage)] : []
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          deals,
          pagination: {
            page: Number(url.searchParams.get('page') ?? 1),
            pageSize: Number(url.searchParams.get('pageSize') ?? 25),
            total: deals.length,
            totalPages: deals.length > 0 ? 1 : 0,
          },
        }),
      })
      return
    }

    await route.fulfill({
      status: 404,
      contentType: 'application/json',
      body: JSON.stringify({ error: 'Deal not found.' }),
    })
  })

  await page.goto('/login')
  await page.getByLabel('Email').fill(salesRep.email)
  await page.getByLabel('Password').fill('test-password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page).toHaveURL('/')
  await page
    .getByRole('navigation', { name: 'Primary navigation' })
    .getByRole('button', { name: 'Pipeline' })
    .click()
  await expect(page.getByRole('heading', { name: 'Pipeline', level: 1 })).toBeVisible()

  return { stageUpdateRequests }
}

test('pipeline renders stages and allows a valid drag-and-drop move', async ({ page }) => {
  const { stageUpdateRequests } = await openPipeline(page)
  const pipeline = page.getByRole('region', { name: 'Deal pipeline by stage' })
  const newColumn = pipeline.getByRole('region', { name: 'NEW' })
  const qualifiedColumn = pipeline.getByRole('region', { name: 'QUALIFIED' })
  const dealCard = newColumn.getByRole('button', {
    name: 'Open Northstar renewal, currently in NEW',
  })

  await expect(dealCard).toBeVisible()
  await expect(qualifiedColumn.getByText('No Deals in this stage.')).toBeVisible()
  await expect(pipeline.getByRole('heading', { name: 'LOST' })).toBeVisible()

  await dealCard.dragTo(qualifiedColumn)

  await expect(
    qualifiedColumn.getByRole('button', {
      name: 'Open Northstar renewal, currently in QUALIFIED',
    }),
  ).toBeVisible()
  await expect(
    page.getByRole('status').filter({ hasText: 'Northstar renewal moved to QUALIFIED.' }),
  ).toBeVisible()
  expect(stageUpdateRequests).toEqual([{ stage: 'QUALIFIED' }])
})

test('a rejected stage move leaves the Deal in its original column', async ({ page }) => {
  await openPipeline(page, { stageUpdateStatus: 403 })
  const pipeline = page.getByRole('region', { name: 'Deal pipeline by stage' })
  const newColumn = pipeline.getByRole('region', { name: 'NEW' })
  const qualifiedColumn = pipeline.getByRole('region', { name: 'QUALIFIED' })

  await newColumn
    .getByRole('button', { name: 'Open Northstar renewal, currently in NEW' })
    .dragTo(qualifiedColumn)

  await expect(
    page.getByRole('alert').filter({
      hasText: 'You do not have permission to change this Deal',
    }),
  ).toBeVisible()
  await expect(
    newColumn.getByRole('button', {
      name: 'Open Northstar renewal, currently in NEW',
    }),
  ).toBeVisible()
  await expect(
    qualifiedColumn.getByRole('button', {
      name: /Open Northstar renewal/,
    }),
  ).toHaveCount(0)
})

test('accessible stage controls require a reason for moving a Deal backward', async ({ page }) => {
  const { stageUpdateRequests } = await openPipeline(page, {
    initialStage: 'QUALIFIED',
  })
  const qualifiedColumn = page
    .getByRole('region', { name: 'Deal pipeline by stage' })
    .getByRole('region', { name: 'QUALIFIED' })

  await qualifiedColumn.getByRole('button', { name: 'Move stage' }).click()
  await page
    .getByLabel('Move Northstar renewal to')
    .selectOption('NEW')
  await qualifiedColumn.getByRole('button', { name: 'Continue' }).click()

  await expect(page.getByRole('heading', { name: 'Confirm stage change' })).toBeVisible()
  await page
    .getByLabel('Reason for moving backward')
    .fill('Revisit the qualification criteria.')
  await page.getByRole('button', { name: 'Confirm NEW' }).click()

  await expect(
    page
      .getByRole('region', { name: 'NEW' })
      .getByRole('button', {
        name: 'Open Northstar renewal, currently in NEW',
      }),
  ).toBeVisible()
  expect(stageUpdateRequests).toEqual([
    { stage: 'NEW', reason: 'Revisit the qualification criteria.' },
  ])
})

test('mobile stage controls confirm a Deal closure before updating it', async ({ page }) => {
  const { stageUpdateRequests } = await openPipeline(page, {
    initialStage: 'NEGOTIATION',
  })
  await page.setViewportSize({ width: 390, height: 844 })
  const negotiationColumn = page
    .getByRole('region', { name: 'Deal pipeline by stage' })
    .getByRole('region', { name: 'NEGOTIATION' })

  await negotiationColumn.getByRole('button', { name: 'Move stage' }).click()
  await page
    .getByLabel('Move Northstar renewal to')
    .selectOption('WON')
  await negotiationColumn.getByRole('button', { name: 'Continue' }).click()

  await expect(page.getByText('This closes the Deal. Only a Manager can reopen it.')).toBeVisible()
  await page.getByRole('button', { name: 'Confirm WON' }).click()
  await expect(
    page
      .getByRole('region', { name: 'WON' })
      .getByRole('button', {
        name: 'Open Northstar renewal, currently in WON',
      }),
  ).toBeVisible()
  expect(stageUpdateRequests).toEqual([{ stage: 'WON' }])
})
