import { useEffect, useRef, useState } from 'react'
import { t } from '../../strings/t'

// A video keeps clicks on itself for its controls; only the backdrop closes it.
export function ZoomDialog({
  src,
  kind = 'image',
  still = false,
  onClose
}: {
  src: string
  kind?: 'image' | 'video'
  // Drawn again while already open: no opening animation.
  still?: boolean
  onClose: () => void
}): React.JSX.Element {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => dialog.current?.showModal(), [])
  return (
    <dialog
      ref={dialog}
      closedby="any"
      aria-label={t(kind === 'video' ? 'chat.video' : 'chat.image')}
      className={`m-auto max-h-none max-w-none bg-transparent p-0 backdrop:bg-scrim ${still ? 'animate-none backdrop:animate-none' : ''}`}
      onClose={onClose}
      onClick={(event) => {
        if (kind === 'image' || event.target === event.currentTarget) dialog.current?.close()
      }}
    >
      {kind === 'video' ? (
        <video src={src} controls autoPlay className="max-h-[90vh] max-w-[90vw] rounded-md" />
      ) : (
        <img
          src={src}
          alt=""
          className="max-h-[90vh] max-w-[90vw] cursor-zoom-out rounded-md object-contain"
        />
      )}
    </dialog>
  )
}

// A chat image opens at full size in a modal; Esc, a click or the backdrop closes it.
export function ZoomableImage({
  src,
  className,
  onError,
  open: expanded,
  onOpenChange
}: {
  src: string
  className: string
  onError?: () => void
  open?: boolean
  onOpenChange?: (open: boolean) => void
}): React.JSX.Element {
  const [internalOpen, setInternalOpen] = useState(false)
  const [still, setStill] = useState(expanded === true)
  const open = expanded ?? internalOpen
  const setOpen = onOpenChange ?? setInternalOpen
  return (
    <>
      <button
        type="button"
        className="self-start cursor-zoom-in"
        aria-label={t('chat.openImage')}
        onClick={() => setOpen(true)}
      >
        <img src={src} alt="" className={className} onError={onError} />
      </button>
      {open && (
        <ZoomDialog
          src={src}
          still={still}
          onClose={() => {
            setStill(false)
            setOpen(false)
          }}
        />
      )}
    </>
  )
}
