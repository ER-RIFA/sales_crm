export const DEAL_STAGES = [
  'NEW',
  'QUALIFIED',
  'PROPOSAL',
  'NEGOTIATION',
  'WON',
  'LOST',
] as const

export type DealStage = (typeof DEAL_STAGES)[number]

export type DealStageTransitionError =
  | 'INVALID_STAGE'
  | 'SAME_STAGE'
  | 'CLOSED_STAGE'
  | 'NOT_ALLOWED'
  | 'REASON_REQUIRED'

export type DealStageTransitionResult =
  | { valid: true; direction: 'FORWARD' | 'BACKWARD' }
  | { valid: false; error: DealStageTransitionError }

type TransitionDirection = 'FORWARD' | 'BACKWARD'

export const DEAL_STAGE_TRANSITIONS: Record<
  DealStage,
  Partial<Record<DealStage, TransitionDirection>>
> = {
  NEW: { QUALIFIED: 'FORWARD' },
  QUALIFIED: { NEW: 'BACKWARD', PROPOSAL: 'FORWARD' },
  PROPOSAL: { QUALIFIED: 'BACKWARD', NEGOTIATION: 'FORWARD' },
  NEGOTIATION: {
    PROPOSAL: 'BACKWARD',
    WON: 'FORWARD',
    LOST: 'FORWARD',
  },
  WON: {},
  LOST: {},
}

function isDealStage(value: unknown): value is DealStage {
  return typeof value === 'string' && DEAL_STAGES.some((stage) => stage === value)
}

export function validateDealStageTransition(
  fromStage: unknown,
  toStage: unknown,
  reason?: unknown,
): DealStageTransitionResult {
  if (!isDealStage(fromStage) || !isDealStage(toStage)) {
    return { valid: false, error: 'INVALID_STAGE' }
  }

  if (fromStage === toStage) {
    return { valid: false, error: 'SAME_STAGE' }
  }

  if (fromStage === 'WON' || fromStage === 'LOST') {
    return { valid: false, error: 'CLOSED_STAGE' }
  }

  const direction = DEAL_STAGE_TRANSITIONS[fromStage][toStage]
  if (!direction) {
    return { valid: false, error: 'NOT_ALLOWED' }
  }

  if (direction === 'BACKWARD' && (typeof reason !== 'string' || reason.trim().length === 0)) {
    return { valid: false, error: 'REASON_REQUIRED' }
  }

  return { valid: true, direction }
}
