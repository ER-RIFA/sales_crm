export const DEAL_ACTIVITY_TYPES = [
  'DEAL_CREATED',
  'STAGE_CHANGED',
  'STAGE_MOVED_BACK',
  'DEAL_REOPENED',
  'OWNER_REASSIGNED',
  'NOTE_ADDED',
] as const

export type DealActivityType = (typeof DEAL_ACTIVITY_TYPES)[number]
