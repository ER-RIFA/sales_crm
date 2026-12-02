import type { PipelineStage, Types } from 'mongoose'
import { Deal } from '../models/Deal.ts'
import { DEAL_STAGES, type DealStage } from '../types/dealLifecycle.ts'
import type { UserRole } from '../models/User.ts'
import { addDealVisibilityStages } from './dealVisibility.ts'

export const STAGE_PROBABILITIES = {
  NEW: '0.10',
  QUALIFIED: '0.25',
  PROPOSAL: '0.50',
  NEGOTIATION: '0.75',
  WON: '1.00',
  LOST: '0.00',
} as const satisfies Record<DealStage, string>

interface ExactDecimal {
  coefficient: bigint
  scale: bigint
}

interface WeightedDealRow {
  value: Types.Decimal128
  stage?: unknown
}

// Decimal128 arithmetic can round valid 34-digit inputs.
// Keep coefficients and sums as BigInt.
function parseExactDecimal(value: string): ExactDecimal {
  const match = /^([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/.exec(value)
  if (!match || (match[2].length === 0 && (match[3]?.length ?? 0) === 0)) {
    throw new TypeError('Invalid finite decimal value.')
  }

  const fraction = match[3] ?? ''
  const digits = `${match[2] || '0'}${fraction}`.replace(/^0+(?=\d)/, '')
  const unsignedCoefficient = BigInt(digits)
  const coefficient = match[1] === '-' ? -unsignedCoefficient : unsignedCoefficient
  const exponent = BigInt(match[4] ?? '0')

  return {
    coefficient,
    scale: BigInt(fraction.length) - exponent,
  }
}

function zeroes(count: bigint): string {
  // Number conversion is only for output-string lengths; coefficients stay BigInt.
  if (count < 0n || count > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new RangeError('Decimal scale is outside the supported string range.')
  }
  return '0'.repeat(Number(count))
}

function formatExactDecimal(value: ExactDecimal): string {
  const negative = value.coefficient < 0n
  const digits = (negative ? -value.coefficient : value.coefficient).toString()
  const sign = negative ? '-' : ''

  if (value.scale <= 0n) {
    if (value.coefficient === 0n) {
      return '0'
    }
    return `${sign}${digits}${zeroes(-value.scale)}`
  }

  const decimalPosition = BigInt(digits.length) - value.scale
  if (decimalPosition <= 0n) {
    return `${sign}0.${zeroes(-decimalPosition)}${digits}`
  }

  const position = Number(decimalPosition)
  return `${sign}${digits.slice(0, position)}.${digits.slice(position)}`
}

const STAGE_PROBABILITY_DECIMALS = new Map(
  DEAL_STAGES.map((stage) => [
    stage,
    parseExactDecimal(STAGE_PROBABILITIES[stage]),
  ] as const),
)

function weightedParts(value: string, stage: unknown): ExactDecimal {
  const effectiveStage = DEAL_STAGES.find((candidate) => candidate === stage) ?? 'NEW'
  const probability = STAGE_PROBABILITY_DECIMALS.get(effectiveStage)
  if (!probability) {
    throw new Error(`Missing probability for Deal stage ${effectiveStage}.`)
  }

  const amount = parseExactDecimal(value)
  return {
    coefficient: amount.coefficient * probability.coefficient,
    scale: amount.scale + probability.scale,
  }
}

export function calculateWeightedDealValue(value: string, stage: unknown): string {
  return formatExactDecimal(weightedParts(value, stage))
}

class ExactDecimalTotal {
  private coefficient = 0n
  private scale = 0n
  private hasValues = false

  addExact(value: ExactDecimal): void {
    if (!this.hasValues) {
      this.coefficient = value.coefficient
      this.scale = value.scale
      this.hasValues = true
      return
    }

    if (value.scale > this.scale) {
      this.coefficient =
        this.coefficient * 10n ** (value.scale - this.scale) + value.coefficient
      this.scale = value.scale
      return
    }

    this.coefficient +=
      value.coefficient * 10n ** (this.scale - value.scale)
  }

  toString(minimumScale = 0): string {
    if (!this.hasValues) {
      return '0'
    }

    const requestedScale = BigInt(minimumScale)
    const scale = this.scale < requestedScale ? requestedScale : this.scale
    const coefficient =
      this.coefficient * 10n ** (scale - this.scale)
    return formatExactDecimal({ coefficient, scale })
  }
}

export class ExactWeightedTotal {
  private readonly accumulator = new ExactDecimalTotal()

  add(value: string, stage: unknown): void {
    this.accumulator.addExact(weightedParts(value, stage))
  }

  toString(): string {
    return this.accumulator.toString()
  }
}

export interface PipelineValueSummary {
  totalPipelineValue: string
  weightedPipelineValue: string
}

export async function getPipelineValueSummary(auth: {
  userId: string
  role: UserRole
}): Promise<PipelineValueSummary> {
  const pipeline: PipelineStage[] = []
  addDealVisibilityStages(pipeline, auth)
  pipeline.push(
    { $match: { stage: { $nin: ['WON', 'LOST'] } } },
    { $project: { _id: 0, value: 1, stage: 1 } },
  )

  const cursor = Deal.aggregate<WeightedDealRow>(pipeline)
    .allowDiskUse(true)
    .cursor({ batchSize: 100 })
  const unweightedTotal = new ExactDecimalTotal()
  const weightedTotal = new ExactWeightedTotal()
  try {
    for await (const deal of cursor) {
      const value = deal.value.toString()
      unweightedTotal.addExact(parseExactDecimal(value))
      weightedTotal.add(value, deal.stage)
    }
  } finally {
    await cursor.close()
  }
  return {
    totalPipelineValue: unweightedTotal.toString(4),
    weightedPipelineValue: weightedTotal.toString(),
  }
}

export async function getWeightedPipelineTotal(auth: {
  userId: string
  role: UserRole
}): Promise<string> {
  const summary = await getPipelineValueSummary(auth)
  return summary.weightedPipelineValue
}
