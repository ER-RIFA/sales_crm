import type { DealRecordStage } from '../../api/contracts'

export interface DealStageTransition {
  stage: DealRecordStage
  reasonRequired: boolean
}

export const DEAL_STAGE_TRANSITIONS: Record<
  DealRecordStage,
  readonly DealStageTransition[]
> = {
  NEW: [{ stage: 'QUALIFIED', reasonRequired: false }],
  QUALIFIED: [
    { stage: 'NEW', reasonRequired: true },
    { stage: 'PROPOSAL', reasonRequired: false },
  ],
  PROPOSAL: [
    { stage: 'QUALIFIED', reasonRequired: true },
    { stage: 'NEGOTIATION', reasonRequired: false },
  ],
  NEGOTIATION: [
    { stage: 'PROPOSAL', reasonRequired: true },
    { stage: 'WON', reasonRequired: false },
    { stage: 'LOST', reasonRequired: false },
  ],
  WON: [],
  LOST: [],
}
