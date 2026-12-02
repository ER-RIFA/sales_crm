import {
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
} from 'react'
import {
  formatExpectedCloseDate,
  formatInrDecimal,
} from '../../api/contracts'
import type {
  DealRecordStage,
  DealSelection,
  PipelineColumnState,
  SafeDealListItem,
} from '../../api/contracts'
import { DEAL_STAGE_TRANSITIONS } from './dealStageTransitions'

interface PipelineBoardProps {
  columns: Record<DealRecordStage, PipelineColumnState>
  queryKey: string
  stages: readonly DealRecordStage[]
  movingDealId: string | null
  moveError: string
  moveSuccess: string
  getOwnerName: (deal: SafeDealListItem) => string
  onOpenDeal: (deal: DealSelection) => void
  onDealCardRef: (dealId: string, element: HTMLButtonElement | null) => void
  onRetryStage: (stage: DealRecordStage) => void
  onMoveDeal: (
    deal: SafeDealListItem,
    stage: DealRecordStage,
    reason?: string,
  ) => Promise<boolean>
}

interface DraggedDeal {
  deal: SafeDealListItem
}

interface PendingTransition {
  deal: SafeDealListItem
  stage: DealRecordStage
  reasonRequired: boolean
  closing: boolean
}

export function PipelineBoard({
  columns,
  queryKey,
  stages,
  movingDealId,
  moveError,
  moveSuccess,
  getOwnerName,
  onOpenDeal,
  onDealCardRef,
  onRetryStage,
  onMoveDeal,
}: PipelineBoardProps) {
  const [draggedDealId, setDraggedDealId] = useState<string | null>(null)
  const [dropTargetStage, setDropTargetStage] = useState<DealRecordStage | null>(null)
  const [moveEditorDealId, setMoveEditorDealId] = useState<string | null>(null)
  const [selectedMove, setSelectedMove] = useState<{
    dealId: string
    stage: DealRecordStage | ''
  } | null>(null)
  const [pendingTransition, setPendingTransition] =
    useState<PendingTransition | null>(null)
  const [transitionReason, setTransitionReason] = useState('')
  const [interactionError, setInteractionError] = useState('')
  const draggedDealRef = useRef<DraggedDeal | null>(null)
  const moveSuccessRef = useRef<HTMLParagraphElement | null>(null)
  const suppressClickRef = useRef(false)
  const suppressClickTimerRef = useRef<number | null>(null)

  useEffect(() => {
    if (moveSuccess) moveSuccessRef.current?.focus()
  }, [moveSuccess])

  useEffect(
    () => () => {
      if (suppressClickTimerRef.current !== null) {
        window.clearTimeout(suppressClickTimerRef.current)
      }
    },
    [],
  )

  function getColumn(stage: DealRecordStage) {
    const column = columns[stage]
    const columnMatches = column.queryKey === queryKey
    return {
      deals: columnMatches ? column.deals : [],
      loading: !columnMatches || column.loading,
      error: columnMatches ? column.error : '',
      pagination: columnMatches ? column.pagination : null,
    }
  }

  function getTransition(deal: SafeDealListItem, target: DealRecordStage) {
    return DEAL_STAGE_TRANSITIONS[deal.stage].find(
      (transition) => transition.stage === target,
    )
  }

  function beginMove(deal: SafeDealListItem, target: DealRecordStage) {
    if (movingDealId) return

    const transition = getTransition(deal, target)
    if (!transition) {
      setInteractionError(
        `${deal.title} cannot move directly from ${deal.stage} to ${target}.`,
      )
      return
    }

    setInteractionError('')
    setMoveEditorDealId(null)
    setSelectedMove(null)
    if (
      transition.reasonRequired ||
      target === 'WON' ||
      target === 'LOST'
    ) {
      setTransitionReason('')
      setPendingTransition({
        deal,
        stage: target,
        reasonRequired: transition.reasonRequired,
        closing: target === 'WON' || target === 'LOST',
      })
      return
    }

    void onMoveDeal(deal, target)
  }

  function handleDragStart(
    event: DragEvent<HTMLButtonElement>,
    deal: SafeDealListItem,
  ) {
    if (movingDealId || DEAL_STAGE_TRANSITIONS[deal.stage].length === 0) {
      event.preventDefault()
      return
    }

    draggedDealRef.current = { deal }
    setDraggedDealId(deal.id)
    setInteractionError('')
    suppressClickRef.current = true
    if (suppressClickTimerRef.current !== null) {
      window.clearTimeout(suppressClickTimerRef.current)
    }
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', deal.id)
  }

  function handleDragEnd() {
    draggedDealRef.current = null
    setDraggedDealId(null)
    setDropTargetStage(null)
    suppressClickTimerRef.current = window.setTimeout(() => {
      suppressClickRef.current = false
      suppressClickTimerRef.current = null
    }, 250)
  }

  function handleDragOver(
    event: DragEvent<HTMLElement>,
    stage: DealRecordStage,
  ) {
    const dragged = draggedDealRef.current
    if (!dragged) return

    event.preventDefault()
    const canMove = Boolean(getTransition(dragged.deal, stage))
    event.dataTransfer.dropEffect = canMove ? 'move' : 'none'
    setDropTargetStage(canMove ? stage : null)
  }

  function handleDragLeave(
    event: DragEvent<HTMLElement>,
    stage: DealRecordStage,
  ) {
    const nextTarget = event.relatedTarget
    if (
      dropTargetStage === stage &&
      (!(nextTarget instanceof Node) || !event.currentTarget.contains(nextTarget))
    ) {
      setDropTargetStage(null)
    }
  }

  function handleDrop(
    event: DragEvent<HTMLElement>,
    targetStage: DealRecordStage,
  ) {
    event.preventDefault()
    const dragged = draggedDealRef.current
    setDropTargetStage(null)
    if (
      !dragged ||
      event.dataTransfer.getData('text/plain') !== dragged.deal.id
    ) {
      return
    }
    beginMove(dragged.deal, targetStage)
  }

  function submitSelectedMove(
    event: FormEvent<HTMLFormElement>,
    deal: SafeDealListItem,
  ) {
    event.preventDefault()
    const selectedStage =
      selectedMove?.dealId === deal.id ? selectedMove.stage : ''
    const target = DEAL_STAGE_TRANSITIONS[deal.stage].find(
      (transition) => transition.stage === selectedStage,
    )?.stage
    if (!target) return
    beginMove(deal, target)
  }

  async function submitPendingTransition(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!pendingTransition || movingDealId) return

    const reason = transitionReason.trim()
    if (pendingTransition.reasonRequired && !reason) {
      setInteractionError('Enter a reason for moving the Deal to an earlier stage.')
      return
    }

    const moved = await onMoveDeal(
      pendingTransition.deal,
      pendingTransition.stage,
      pendingTransition.reasonRequired ? reason : undefined,
    )
    if (moved) {
      setPendingTransition(null)
      setTransitionReason('')
      setInteractionError('')
    }
  }

  function cancelPendingTransition() {
    if (movingDealId) return
    setPendingTransition(null)
    setTransitionReason('')
    setInteractionError('')
  }

  return (
    <>
      {(moveError || interactionError) && (
        <p
          className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
          id={
            pendingTransition && interactionError
              ? 'pipeline-transition-error'
              : undefined
          }
          role="alert"
        >
          {interactionError || moveError}
        </p>
      )}
      {moveSuccess && (
        <p
          aria-live="polite"
          className="mb-4 rounded-lg border border-sage bg-mint-wash px-4 py-3 text-sm text-ink-black"
          ref={moveSuccessRef}
          role="status"
          tabIndex={-1}
        >
          {moveSuccess}
        </p>
      )}

      {pendingTransition && (
        <section
          aria-labelledby="pipeline-transition-heading"
          className="mb-5 rounded-xl border border-sage bg-white p-4 sm:p-5"
        >
          <h2
            className="font-light text-xl text-slate-900"
            id="pipeline-transition-heading"
          >
            Confirm stage change
          </h2>
          <p className="mt-2 text-sm text-slate-600">
            Move <strong>{pendingTransition.deal.title}</strong> from{' '}
            {pendingTransition.deal.stage} to {pendingTransition.stage}?
          </p>
          {pendingTransition.closing && (
            <p className="mt-2 text-sm text-slate-600">
              This closes the Deal. Only a Manager can reopen it.
            </p>
          )}
          <form className="mt-4 space-y-4" onSubmit={submitPendingTransition}>
            {pendingTransition.reasonRequired && (
              <div>
                <label
                  className="block text-sm font-medium text-slate-700"
                  htmlFor="pipeline-transition-reason"
                >
                  Reason for moving backward
                </label>
                <textarea
                  aria-describedby={
                    interactionError ? 'pipeline-transition-error' : undefined
                  }
                  aria-invalid={Boolean(interactionError)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:outline-none focus:ring-4 focus:ring-sage/20"
                  id="pipeline-transition-reason"
                  onChange={(event) => {
                    setTransitionReason(event.target.value)
                    setInteractionError('')
                  }}
                  required
                  rows={3}
                  value={transitionReason}
                />
              </div>
            )}
            <div className="flex flex-wrap justify-end gap-3">
              <button
                className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50 focus:outline-none focus:ring-4 focus:ring-sage/20 disabled:cursor-not-allowed disabled:opacity-60"
                disabled={Boolean(movingDealId)}
                onClick={cancelPendingTransition}
                type="button"
              >
                Cancel
              </button>
              <button
                className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 transition hover:bg-fog focus:outline-none focus:ring-4 focus:ring-sage/20 disabled:cursor-not-allowed disabled:opacity-60"
                disabled={Boolean(movingDealId)}
                type="submit"
              >
                {movingDealId
                  ? 'Updating stage…'
                  : `Confirm ${pendingTransition.stage}`}
              </button>
            </div>
          </form>
        </section>
      )}

      <div
        aria-label="Deal pipeline by stage"
        className="-mx-4 overflow-x-auto px-4 pb-4 sm:mx-0 sm:px-0"
        role="region"
        tabIndex={0}
      >
        <div className="flex min-w-max items-start gap-4">
          {stages.map((stage) => {
            const column = getColumn(stage)
            const stageDeals = column.deals
            const stageLoading = column.loading
            const stageError = column.error
            const stagePagination = column.pagination
            const acceptsDrop = dropTargetStage === stage && !movingDealId

            return (
              <section
                aria-labelledby={`pipeline-stage-${stage}`}
                className={`w-[18rem] shrink-0 rounded-xl border p-4 transition-colors sm:w-80 ${
                  acceptsDrop
                    ? 'border-sage bg-mint-wash'
                    : 'border-slate-200 bg-slate-50'
                }`}
                key={stage}
                onDragLeave={(event) => handleDragLeave(event, stage)}
                onDragOver={(event) => handleDragOver(event, stage)}
                onDrop={(event) => handleDrop(event, stage)}
              >
                <div className="mb-4 flex items-start justify-between gap-3">
                  <h2
                    className="font-inter text-sm font-medium text-slate-900"
                    id={`pipeline-stage-${stage}`}
                  >
                    {stage}
                  </h2>
                  <span className="rounded-full bg-white px-2.5 py-1 text-xs font-medium tabular-nums text-slate-600">
                    {stagePagination
                      ? `${stagePagination.total.toLocaleString()} ${
                          stagePagination.total === 1 ? 'Deal' : 'Deals'
                        }`
                      : stageLoading
                        ? 'Loading…'
                        : stageError
                          ? 'Unavailable'
                          : '0 Deals'}
                  </span>
                </div>

                {stageError && (
                  <div
                    className="mb-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"
                    role="alert"
                  >
                    <p>{stageError}</p>
                    <button
                      className="mt-2 font-semibold underline underline-offset-2 focus:outline-none focus:ring-2 focus:ring-rose-300"
                      disabled={stageLoading}
                      onClick={() => onRetryStage(stage)}
                      type="button"
                    >
                      Retry this stage
                    </button>
                  </div>
                )}

                {stageLoading && stageDeals.length === 0 && (
                  <p
                    aria-live="polite"
                    className="rounded-lg bg-white px-4 py-6 text-center text-sm text-slate-500"
                    role="status"
                  >
                    Loading {stage.toLowerCase()} Deals…
                  </p>
                )}

                {!stageLoading && !stageError && stageDeals.length === 0 && (
                  <p
                    aria-live="polite"
                    className="rounded-lg bg-white px-4 py-6 text-center text-sm text-slate-500"
                    role="status"
                  >
                    No Deals in this stage.
                  </p>
                )}

                {stageDeals.length > 0 && (
                  <>
                    <ul className="space-y-3">
                      {stageDeals.map((deal) => {
                        const transitions = DEAL_STAGE_TRANSITIONS[deal.stage]
                        const editorOpen = moveEditorDealId === deal.id
                        const selectedStage =
                          selectedMove?.dealId === deal.id
                            ? selectedMove.stage
                            : ''
                        const isMoving = movingDealId === deal.id
                        const canDrag =
                          transitions.length > 0 && !movingDealId

                        return (
                          <li
                            className="rounded-lg"
                            key={deal.id}
                          >
                            <button
                              aria-label={`Open ${deal.title}, currently in ${deal.stage}`}
                              className={`w-full rounded-xl border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:border-sage focus:outline-none focus:ring-4 focus:ring-sage/20 ${
                                draggedDealId === deal.id
                                  ? 'cursor-grabbing opacity-50'
                                  : canDrag
                                    ? 'cursor-grab'
                                    : ''
                              }`}
                              draggable={canDrag}
                              onClick={(event) => {
                                if (suppressClickRef.current) {
                                  event.preventDefault()
                                  event.stopPropagation()
                                  suppressClickRef.current = false
                                  if (suppressClickTimerRef.current !== null) {
                                    window.clearTimeout(suppressClickTimerRef.current)
                                    suppressClickTimerRef.current = null
                                  }
                                  return
                                }
                                onOpenDeal(deal)
                              }}
                              onDragEnd={handleDragEnd}
                              onDragStart={(event) => handleDragStart(event, deal)}
                              ref={(element) => onDealCardRef(deal.id, element)}
                              type="button"
                            >
                              <span className="block truncate text-sm font-medium text-slate-900">
                                {deal.title}
                              </span>
                              <span className="mt-1 block truncate text-xs text-slate-600">
                                {deal.companyName ?? 'Company unavailable'}
                              </span>
                              <span className="mt-3 block text-base font-medium tabular-nums text-slate-900">
                                {formatInrDecimal(deal.value)}
                              </span>
                              <span className="mt-3 block space-y-1 text-xs text-slate-500">
                                <span className="block">Owner: {getOwnerName(deal)}</span>
                                <span className="block">
                                  Expected close:{' '}
                                  <time dateTime={deal.expectedCloseDate}>
                                    {formatExpectedCloseDate(deal.expectedCloseDate)} UTC
                                  </time>
                                </span>
                              </span>
                            </button>

                            {transitions.length > 0 && (
                              <div className="mt-2">
                                <button
                                  aria-controls={
                                    editorOpen
                                      ? `pipeline-move-${deal.id}`
                                      : undefined
                                  }
                                  aria-expanded={editorOpen}
                                  className="rounded-md px-2 py-1 text-xs font-medium text-slate-600 underline underline-offset-2 hover:text-slate-900 focus:outline-none focus:ring-2 focus:ring-sage disabled:cursor-not-allowed disabled:opacity-60"
                                  disabled={Boolean(movingDealId)}
                                  onClick={() => {
                                    setInteractionError('')
                                    setMoveEditorDealId(
                                      editorOpen ? null : deal.id,
                                    )
                                    setSelectedMove({ dealId: deal.id, stage: '' })
                                  }}
                                  type="button"
                                >
                                  {isMoving
                                    ? 'Moving…'
                                    : editorOpen
                                      ? 'Cancel move'
                                      : 'Move stage'}
                                </button>
                                {editorOpen && (
                                  <form
                                    className="mt-2 space-y-2 rounded-lg border border-slate-200 bg-fog p-3"
                                    id={`pipeline-move-${deal.id}`}
                                    onSubmit={(event) =>
                                      submitSelectedMove(event, deal)
                                    }
                                  >
                                    <label
                                      className="block text-xs font-medium text-slate-700"
                                      htmlFor={`pipeline-stage-select-${deal.id}`}
                                    >
                                      Move {deal.title} to
                                    </label>
                                    <select
                                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900 focus:outline-none focus:ring-4 focus:ring-sage/20"
                                      disabled={Boolean(movingDealId)}
                                      id={`pipeline-stage-select-${deal.id}`}
                                      onChange={(event) => {
                                        const value = event.target.value
                                        setSelectedMove({
                                          dealId: deal.id,
                                          stage:
                                            transitions.find(
                                              (transition) =>
                                                transition.stage === value,
                                            )?.stage ?? '',
                                        })
                                      }}
                                      value={selectedStage}
                                    >
                                      <option value="">Select a valid stage</option>
                                      {transitions.map((transition) => (
                                        <option
                                          key={transition.stage}
                                          value={transition.stage}
                                        >
                                          {transition.stage}
                                        </option>
                                      ))}
                                    </select>
                                    <button
                                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800 transition hover:bg-fog focus:outline-none focus:ring-4 focus:ring-sage/20 disabled:cursor-not-allowed disabled:opacity-60"
                                      disabled={!selectedStage || Boolean(movingDealId)}
                                      type="submit"
                                    >
                                      Continue
                                    </button>
                                  </form>
                                )}
                              </div>
                            )}
                          </li>
                        )
                      })}
                    </ul>
                    {stagePagination && (
                      <p className="mt-3 text-xs text-slate-500">
                        Showing {stageDeals.length.toLocaleString()} of{' '}
                        {stagePagination.total.toLocaleString()}
                      </p>
                    )}
                  </>
                )}

                {stageLoading && stageDeals.length > 0 && (
                  <p
                    aria-live="polite"
                    className="mt-3 text-sm text-slate-500"
                    role="status"
                  >
                    Loading more Deals…
                  </p>
                )}

                {stagePagination &&
                  stagePagination.page < stagePagination.totalPages &&
                  !stageLoading &&
                  !stageError && (
                    <button
                      className="mt-4 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-100 focus:outline-none focus:ring-4 focus:ring-sage/20 disabled:cursor-not-allowed disabled:opacity-60"
                      disabled={stageLoading || Boolean(movingDealId)}
                      onClick={() => onRetryStage(stage)}
                      type="button"
                    >
                      Load More Deals
                    </button>
                  )}
              </section>
            )
          })}
        </div>
      </div>
    </>
  )
}
