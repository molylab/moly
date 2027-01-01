import { useRef, type CSSProperties } from 'react'
import { INK, MolyArt } from '../moly/MolyArt'
import { Confetti } from './Confetti'
import { LINE } from './line'
import type { SceneProps } from './scenes'
import { useWalk } from './use-walk'
import { VersionMark } from './VersionMark'

const TUFTS =
  'M22 20L17 9M25 20V5M28 20L33 10M206 20L202 10M209 20V7M212 20L217 11M346 20L341 9M349 20V6M352 20L357 11'

export function LevelTurf(): React.JSX.Element {
  return <div className="level-turf" />
}

// The card is a platform. Moly walks along it, and the version stands on a block in the air.
export function LevelScene({ item, mood }: SceneProps): React.JSX.Element {
  const moly = useRef<HTMLDivElement>(null)
  const heading = useWalk(moly, item.state, mood === 'asleep')
  const knocking = item.state === 'updating' && heading === null
  const failed = item.state === 'failed'
  const molyClasses = [
    'level-moly',
    heading && `is-walking is-${heading}`,
    knocking && 'is-knocking'
  ]
  return (
    <>
      <svg className="level-tufts" viewBox="0 0 372 20" preserveAspectRatio="none">
        <g fill="none" strokeLinecap="round">
          <path d={TUFTS} stroke={INK} strokeWidth="5.5" />
          <path d={TUFTS} stroke="#7cc79a" strokeWidth="2.6" />
        </g>
      </svg>
      <div className={knocking ? 'level-block is-knocked' : 'level-block'}>
        <div className="level-bump">
          <Block cracked={failed} />
          <div className="level-mark">
            <VersionMark item={item} size={19} />
          </div>
        </div>
        {knocking && <Coins />}
      </div>
      <div ref={moly} className={molyClasses.filter(Boolean).join(' ')}>
        <MolyArt mood={mood} pose={heading ? 'walk' : 'sit'} />
        {failed && <Dizzy />}
      </div>
      <Confetti />
    </>
  )
}

function Block({ cracked }: { cracked: boolean }): React.JSX.Element {
  return (
    <svg viewBox="-2 -2 74 56">
      <g {...LINE}>
        <rect width="70" height="52" rx="9" fill="#f7c64b" strokeWidth="3.5" />
        <path d="M6 44V11Q6 6 11 6H61" fill="none" stroke="#fde9ae" strokeWidth="3" />
        <path d="M9.5 9.5h0M60.5 9.5h0M9.5 42.5h0M60.5 42.5h0" strokeWidth="4" />
        {cracked && <path d="M44 0L38 13L47 22L40 34" fill="none" strokeWidth="3" />}
      </g>
    </svg>
  )
}

function Coins(): React.JSX.Element {
  return (
    <div className="level-coins">
      {[-34, 0, 34].map((x, index) => (
        <Spark
          key={x}
          style={{ '--coin-x': `${x}px`, animationDelay: `${0.05 * index}s` } as CSSProperties}
        />
      ))}
    </div>
  )
}

function Dizzy(): React.JSX.Element {
  return (
    <div className="level-dizzy">
      {[0, -0.7, -1.4].map((delay) => (
        <Spark key={delay} style={{ animationDelay: `${delay}s` }} />
      ))}
    </div>
  )
}

function Spark({ style }: { style: CSSProperties }): React.JSX.Element {
  return (
    <svg viewBox="-1.2 -1.2 2.4 2.4" style={style}>
      <path
        d="M0 -1Q0.18 -0.18 1 0Q0.18 0.18 0 1Q-0.18 0.18 -1 0Q-0.18 -0.18 0 -1Z"
        fill="#f7c64b"
        {...LINE}
        strokeWidth="0.19"
      />
    </svg>
  )
}
