import { ChevronRight } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import type { AgentKind } from '../../../shared/types'
import type { StepsArgs } from '../chat-thread'
import { durationLabel } from '../format'
import type { Activity } from '../live-activity'
import { pauseOffscreen } from '../offscreen-motion'
import { shownSteps, stepCount } from '../steps-summary'
import { t } from '../strings/t'
import { ReplyName } from './aui/ReplyName'
import { useFoldOpen, useStepControl } from './aui/step-folds'
import { StepList } from './aui/ToolSteps'
import { StatusGlyph } from './StatusGlyph'

export function LiveActivity({
  activity,
  startedAt,
  steps = [],
  agent
}: {
  activity: Activity | null
  startedAt: string
  steps?: StepsArgs['steps']
  // Named above the line while the reply has no message of its own to carry the name.
  agent?: AgentKind
}): React.JSX.Element | null {
  const listId = useId()
  const ids = steps.map(({ id }) => id)
  const [open, setOpen] = useFoldOpen(ids)
  const buttonRef = useStepControl('fold', ids)
  if (!activity) return null
  const { label, retry } = activity
  const shown = shownSteps(steps)
  const count = stepCount(steps)
  const line = (
    <>
      <StatusGlyph state={retry ? 'warning' : 'running'} />
      <span className={`min-w-0 truncate ${retry || open ? 'text-fg-2' : 'live-activity-text'}`}>
        {label}
      </span>
      {retry?.count && <span className="flex-none whitespace-nowrap text-fg-2">{retry.count}</span>}
      {shown.length > 0 && (
        <span className="flex flex-none items-center gap-1 whitespace-nowrap">
          {count && `· ${count}`}
          <ChevronRight className={`lucide size-3.5 ${open ? 'rotate-90' : ''}`} />
        </span>
      )}
      <Clock startedAt={startedAt} waited={retry !== undefined} />
    </>
  )
  return (
    <div
      ref={pauseOffscreen}
      data-live-activity
      className={`flex min-w-0 flex-col gap-2.5 ${agent ? '' : '-mt-1.5'}`}
    >
      {agent && <ReplyName agent={agent} />}
      <div className="min-w-0 text-xs text-muted">
        <div role="status" title={retry?.title}>
          {shown.length > 0 ? (
            <button
              ref={buttonRef}
              type="button"
              className="flex min-h-[26px] w-full min-w-0 items-center gap-2 text-left hover:text-fg-2"
              aria-expanded={open}
              aria-controls={listId}
              onClick={() => setOpen(!open)}
            >
              {line}
            </button>
          ) : (
            <div className="flex min-h-[26px] min-w-0 items-center gap-2">{line}</div>
          )}
        </div>
        {open && shown.length > 0 && (
          <div id={listId} className="mt-1.5">
            <StepList steps={shown} />
          </div>
        )}
      </div>
    </div>
  )
}

// Ticks on its own, so an opened list is not rendered again every second.
function Clock({ startedAt, waited }: { startedAt: string; waited: boolean }): React.JSX.Element {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const tick = (): void => setNow(Date.now())
    tick()
    const timer = setInterval(tick, 1000)
    return () => clearInterval(timer)
  }, [startedAt])
  const start = Date.parse(startedAt)
  const time = durationLabel(
    Number.isFinite(start) ? Math.max(0, Math.floor((now - start) / 1000)) : 0
  )
  return (
    <span className="num ml-auto flex-none whitespace-nowrap">
      {waited ? t('chat.retryWaited', { time }) : time}
    </span>
  )
}
