import { useContext } from 'react'
import { Disclosure } from '../Disclosure'
import type { StepsArgs, ToolStep } from '../../chat-thread'
import { isTool, shownSteps, stepsSummary } from '../../steps-summary'
import { ThumbnailPart, ToolRow } from './parts'
import { StepFoldsContext, useFoldOpen } from './step-folds'

export function ToolSteps({ steps }: StepsArgs): React.JSX.Element | null {
  const { liveIds } = useContext(StepFoldsContext)
  const shown = shownSteps(steps)
  const [open, setOpen] = useFoldOpen(steps.map(({ id }) => id))
  if (!shown.length || liveIds.has(steps[0].id)) return null
  return (
    <Disclosure label={stepsSummary(steps)} expanded={open} onExpandedChange={setOpen}>
      <StepList steps={shown} />
    </Disclosure>
  )
}

export function StepList({ steps }: StepsArgs): React.JSX.Element {
  return (
    <div className="ml-1.5 flex flex-col gap-2.5 border-l border-line-strong pl-3.5">
      {steps.map((step) =>
        isTool(step) ? (
          <Step key={step.id} step={step} />
        ) : (
          <p
            key={step.id}
            className="text-xs whitespace-pre-wrap text-muted italic [overflow-wrap:anywhere]"
          >
            {step.text}
          </p>
        )
      )}
    </div>
  )
}

function Step({ step }: { step: ToolStep }): React.JSX.Element {
  const [expanded, onExpandedChange] = useFoldOpen([`detail:${step.id}`])
  return (
    <div>
      <ToolRow
        details={{ ...step }}
        result={step.output}
        expanded={expanded}
        onExpandedChange={onExpandedChange}
      />
      {step.images?.map((image, index) => (
        <div key={index} className="mt-1">
          <ThumbnailPart image={image} />
        </div>
      ))}
    </div>
  )
}
