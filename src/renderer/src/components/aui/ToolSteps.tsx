import { Disclosure } from '../Disclosure'
import type { StepsArgs, ToolStep } from '../../chat-thread'
import { durationLabel } from '../../format'
import { plural, t } from '../../strings/t'
import { ThumbnailPart, ToolRow } from './parts'

function summary(steps: ToolStep[]): string {
  const count = plural('chat.steps', steps.length)
  if (steps.some((step) => !step.completedAt)) return count
  const start = Date.parse(steps[0]?.startedAt ?? '')
  const end = Date.parse(steps.at(-1)?.completedAt ?? '')
  const seconds = Math.max(0, (end - start) / 1000)
  if (!Number.isFinite(seconds) || seconds < 1) return count
  return t('chat.stepsSummary', { steps: count, duration: durationLabel(seconds) })
}

export function ToolSteps({ steps }: StepsArgs): React.JSX.Element | null {
  const tools = steps.filter((step): step is ToolStep => 'title' in step)
  const shown = steps.filter((step) => 'title' in step || step.text.trim())
  if (!shown.length) return null
  return (
    <Disclosure label={tools.length ? summary(tools) : t('chat.thinking')}>
      <div className="ml-1.5 flex flex-col gap-2.5 border-l border-line-strong pl-3.5">
        {shown.map((step) =>
          'text' in step ? (
            <p
              key={step.id}
              className="text-xs whitespace-pre-wrap text-muted italic [overflow-wrap:anywhere]"
            >
              {step.text}
            </p>
          ) : (
            <div key={step.id}>
              <ToolRow details={{ ...step }} result={step.output} />
              {step.images?.map((image, index) => (
                <div key={index} className="mt-1">
                  <ThumbnailPart image={image} />
                </div>
              ))}
            </div>
          )
        )}
      </div>
    </Disclosure>
  )
}
