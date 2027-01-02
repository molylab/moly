import { ChevronRight } from 'lucide-react'
import { useState, type ReactNode, type Ref } from 'react'

export function Disclosure({
  label,
  action,
  children,
  expanded,
  onExpandedChange,
  buttonRef,
  buttonClassName = 'flex items-center gap-1 text-left hover:text-fg-2'
}: {
  label: ReactNode
  action?: ReactNode
  children: ReactNode
  expanded?: boolean
  onExpandedChange?: (open: boolean) => void
  buttonRef?: Ref<HTMLButtonElement>
  buttonClassName?: string
}): React.JSX.Element {
  const [internalOpen, setOpen] = useState(false)
  const open = expanded ?? internalOpen
  return (
    <div>
      <div className="group/disclosure relative flex min-h-[26px] items-center gap-1 text-xs text-muted">
        <button
          ref={buttonRef}
          type="button"
          className={buttonClassName}
          aria-expanded={open}
          onClick={() => (onExpandedChange ?? setOpen)(!open)}
        >
          <ChevronRight className={`lucide size-3.5 ${open ? 'rotate-90' : ''}`} />
          {label}
        </button>
        {action}
      </div>
      {open && <div className="mt-1.5 flex flex-col gap-2.5">{children}</div>}
    </div>
  )
}
