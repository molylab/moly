// A control of a reply's steps: the line's or a fold's button, a step's row, a picture of a step.
export interface StepControl {
  part: 'fold' | 'row' | `picture:${number}`
  // The steps it stands for.
  ids: readonly string[]
}

export type RegisterStepControl = (element: HTMLElement, control: StepControl) => () => void

const button = (element: HTMLElement): HTMLButtonElement | null =>
  element instanceof HTMLButtonElement ? element : element.querySelector('button')

// Steps are drawn anew when they move between the live line and the message: the control that held
// the focus hands it to the one standing for the same steps.
export function stepFocus(): { register: RegisterStepControl; stop: () => void } {
  const drawn = new Map<HTMLElement, StepControl>()
  let lost: (StepControl & { from: Element }) | undefined
  let settle: ReturnType<typeof setTimeout> | undefined

  const shares = (control: StepControl): boolean => control.ids.some((id) => lost?.ids.includes(id))

  const take = (element: HTMLElement, control: StepControl, part: StepControl['part']): void => {
    if (!lost || control.part !== part || !shares(control)) return
    button(element)?.focus({ preventScroll: true })
    lost = undefined
  }

  // Once the move is over. Nothing is taken from another place, nor from the line's button while it
  // stays and still shows one of the steps. With no counterpart: the fold that holds the step, or
  // the failed row that took it in.
  const handOver = (): void => {
    const active = document.activeElement
    const kept = [...drawn].some(
      ([element, control]) => element.contains(active) && shares(control)
    )
    if (!kept && (active === document.body || active === lost?.from))
      for (const part of ['fold', 'row'] as const)
        for (const [element, control] of drawn) take(element, control, part)
    lost = undefined
  }

  return {
    register: (element, control) => {
      drawn.set(element, control)
      // At once, so an enlarged picture drawn again returns the focus here when closed.
      if (lost && document.activeElement === document.body) take(element, control, lost.part)
      return () => {
        drawn.delete(element)
        const from = document.activeElement
        if (!from || !element.contains(from)) return
        lost = { ...control, from }
        clearTimeout(settle)
        settle = setTimeout(handOver)
      }
    },
    stop: () => clearTimeout(settle)
  }
}
