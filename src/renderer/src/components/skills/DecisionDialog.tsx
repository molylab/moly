import type { ReactNode } from 'react'
import { ErrorBanner } from '../ErrorBanner'
import { useModal } from './hooks'

export function DecisionDialog({
  title,
  body,
  keepLabel,
  error,
  busy,
  onKeep,
  actions,
  children
}: {
  title: string
  body: ReactNode
  keepLabel: string
  error: string | null
  busy: boolean
  onKeep: () => void
  actions: ReactNode
  children?: ReactNode
}): React.JSX.Element {
  const modal = useModal(onKeep, busy)
  return (
    <dialog
      {...modal}
      className="skills-decision"
      aria-labelledby="skill-decision-title"
      aria-describedby="skill-decision-body"
    >
      <h2 id="skill-decision-title">{title}</h2>
      <p id="skill-decision-body">{body}</p>
      {children}
      {error && <ErrorBanner message={error} />}
      <footer>
        <button type="button" className="btn btn-lg" disabled={busy} onClick={onKeep}>
          {keepLabel}
        </button>
        {actions}
      </footer>
    </dialog>
  )
}
