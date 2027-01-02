import { useEffect, useRef, type ReactNode, type RefObject } from 'react'
import type { UpdateScenesState } from '../../../../shared/types'
import { pauseOffscreen } from '../../offscreen-motion'
import { t } from '../../strings/t'
import type { MolyItem } from '../../update-card-view'
import { usePointerLook } from '../moly/hooks'
import { INK } from '../moly/MolyArt'
import { useEntrance, useHeightChange, useNap } from './hooks'
import { moodOf, SCENES, type MolyButton } from './scenes'

const LOOK_REACH = { x: 260, y: 220 }

// The update card with Moly's scene around it. The rows are drawn and work before the scene of the
// version is known.
export function UpdateStage({
  card,
  item,
  current,
  hovered,
  children
}: {
  card: RefObject<HTMLElement | null>
  item: MolyItem | null
  current: UpdateScenesState['current']
  hovered: MolyButton | null
  children: ReactNode
}): React.JSX.Element {
  const panel = useRef<HTMLDivElement>(null)
  const shown =
    item && current?.version === item.version
      ? { ...current, ...SCENES[current.scene], item }
      : null
  const played = shown?.entrancesPlayed.includes(shown.item.state) ?? false
  const asleep = useNap(card, played)
  useEffect(() => pauseOffscreen(card.current), [card])
  usePointerLook(card, shown !== null && !asleep, LOOK_REACH.x, LOOK_REACH.y)
  useHeightChange(panel, item?.state ?? null)
  useEntrance(card, shown?.version ?? null, shown?.item.state ?? null, played)

  const awake = shown ? moodOf(shown, shown.item.state, hovered) : 'calm'
  const mood = asleep ? 'asleep' : awake
  const classes = [
    'update-card',
    shown && `update-${shown.scene} is-${shown.item.state}`,
    played && 'is-played',
    hovered && `is-${hovered}-hovered`,
    asleep && 'is-asleep'
  ]
  return (
    <div className="update-place">
      <section
        ref={card}
        aria-label={t('updateCard.title')}
        className={classes.filter(Boolean).join(' ')}
      >
        {shown?.Behind && (
          <div className="update-behind" aria-hidden="true">
            <shown.Behind item={shown.item} mood={mood} />
          </div>
        )}
        <div ref={panel} className="update-panel">
          {shown?.Strip && (
            <div className="update-strip" aria-hidden="true">
              <shown.Strip item={shown.item} mood={mood} />
            </div>
          )}
          <ul>{children}</ul>
        </div>
        {shown && (
          <div className="update-over" aria-hidden="true">
            <shown.Over item={shown.item} mood={mood} />
          </div>
        )}
        {asleep && <Snore />}
      </section>
    </div>
  )
}

function Snore(): React.JSX.Element {
  return (
    <div className="update-snore" aria-hidden="true">
      {[0, 0.9, 1.8].map((delay) => (
        <svg key={delay} viewBox="-3 -3 16 18" style={{ animationDelay: `${delay}s` }}>
          <path d="M0 0H10L0 12H10" stroke={INK} strokeWidth="6.4" />
          <path d="M0 0H10L0 12H10" stroke="#fff" strokeWidth="2.6" />
        </svg>
      ))}
    </div>
  )
}
