import { useContext } from 'react'
import { Disclosure } from '../Disclosure'
import type { StepsArgs, ToolStep } from '../../chat-thread'
import { isTool, shownSteps, stepsSummary } from '../../steps-summary'
import { ThumbnailPart, ToolRow } from './parts'
import { StepFoldsContext, useFoldOpen, useStepControl } from './step-folds'

export function ToolSteps({ steps }: StepsArgs): React.JSX.Element | null {
  const { liveIds } = useContext(StepFoldsContext)
  const shown = shownSteps(steps)
  const ids = steps.map(({ id }) => id)
  const [open, setOpen] = useFoldOpen(ids)
  const buttonRef = useStepControl('fold', ids)
  if (!shown.length || liveIds.has(steps[0].id)) return null
  return (
    <Disclosure
      buttonRef={buttonRef}
      label={stepsSummary(steps)}
      expanded={open}
      onExpandedChange={setOpen}
    >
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
  return (
    <div>
      <ToolRow stepIds={[step.id]} details={{ ...step }} result={step.output} />
      {step.images?.map((image, index) => (
        <div key={index} className="mt-1">
          <StepPicture stepIds={[step.id]} index={index} image={image} />
        </div>
      ))}
    </div>
  )
}

export function StepPicture({
  stepIds,
  index,
  image
}: {
  stepIds: readonly string[]
  index: number
  image: string
}): React.JSX.Element {
  const [open, onOpenChange] = useFoldOpen(stepIds.map((id) => `picture:${id}:${index}`))
  const ref = useStepControl(`picture:${index}`, stepIds)
  return (
    <div ref={ref}>
      <ThumbnailPart image={image} open={open} onOpenChange={onOpenChange} />
    </div>
  )
}
