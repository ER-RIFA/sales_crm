import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loginSchema, registerSchema } from '../src/validators/authValidators.ts'
import { createCompanySchema, updateCompanySchema } from '../src/validators/companyValidators.ts'
import {
  addDealNoteSchema,
  createDealSchema,
  listDealActivityQuerySchema,
  listDealsQuerySchema,
  transitionDealStageSchema,
  updateDealSchema,
} from '../src/validators/dealValidators.ts'

const companyId = '507f1f77bcf86cd799439011'

test('auth schemas enforce sensible name and email bounds while preserving password limits', () => {
  assert.equal(registerSchema.safeParse({
    name: 'R'.repeat(100),
    email: `${'a'.repeat(242)}@example.com`,
    password: 'valid-password',
  }).success, true)
  assert.equal(registerSchema.safeParse({
    name: 'R'.repeat(101),
    email: 'rep@example.com',
    password: 'valid-password',
  }).success, false)
  assert.equal(registerSchema.safeParse({
    name: 'Rep',
    email: `${'a'.repeat(243)}@example.com`,
    password: 'valid-password',
  }).success, false)
  assert.equal(loginSchema.safeParse({
    email: `${'a'.repeat(243)}@example.com`,
    password: 'valid-password',
  }).success, false)
  assert.equal(loginSchema.safeParse({
    email: 'rep@example.com',
    password: 'x'.repeat(73),
  }).success, false)
})

test('Company create and update schemas reject overlong user-controlled text', () => {
  const websiteAtLimit = `https://example.com/${'a'.repeat(2028)}`
  const validCompany = {
    name: 'N'.repeat(200),
    industry: 'I'.repeat(100),
    website: websiteAtLimit,
  }
  assert.equal(createCompanySchema.safeParse(validCompany).success, true)
  assert.equal(createCompanySchema.safeParse({
    ...validCompany,
    name: `${validCompany.name}x`,
  }).success, false)
  assert.equal(updateCompanySchema.safeParse({ industry: 'I'.repeat(101) }).success, false)
  assert.equal(
    updateCompanySchema.safeParse({ website: `${websiteAtLimit}a` }).success,
    false,
  )
})

test('Deal schemas reject negative values on create and update without losing decimal strings', () => {
  const validDeal = {
    title: 'T'.repeat(200),
    value: '9999999999999999999999999999999999',
    expectedCloseDate: '2030-10-25T00:00:00.000Z',
    companyId,
  }
  const parsed = createDealSchema.safeParse(validDeal)
  assert.equal(parsed.success, true)
  if (parsed.success) {
    assert.equal(parsed.data.value, validDeal.value)
  }

  assert.equal(createDealSchema.safeParse({ ...validDeal, value: '-0.01' }).success, false)
  assert.equal(updateDealSchema.safeParse({ value: '-1.0000' }).success, false)
  assert.equal(updateDealSchema.safeParse({ title: 'T'.repeat(201) }).success, false)
  assert.equal(updateDealSchema.safeParse({ expectedCloseDate: 'not-a-date' }).success, false)
  assert.equal(updateDealSchema.safeParse({ companyId: 'not-an-object-id' }).success, false)
  assert.equal(updateDealSchema.safeParse({}).success, false)
})

test('stage changes and list queries validate enums, lengths and numeric ranges', () => {
  assert.equal(transitionDealStageSchema.safeParse({ stage: 'UNKNOWN' }).success, false)
  assert.equal(transitionDealStageSchema.safeParse({
    stage: 'QUALIFIED',
    reason: 'r'.repeat(2001),
  }).success, false)
  assert.equal(listDealsQuerySchema.safeParse({ search: 's'.repeat(101) }).success, false)
  assert.equal(listDealsQuerySchema.safeParse({ page: '9007199254740992' }).success, false)
  assert.equal(listDealsQuerySchema.safeParse({ pageSize: '101' }).success, false)
  assert.equal(listDealsQuerySchema.safeParse({ page: '1', pageSize: '100' }).success, true)
  assert.equal(addDealNoteSchema.safeParse({ note: 'n'.repeat(5000) }).success, true)
  assert.equal(addDealNoteSchema.safeParse({ note: 'n'.repeat(5001) }).success, false)
  assert.equal(listDealActivityQuerySchema.safeParse({ search: 's'.repeat(101) }).success, false)
})
