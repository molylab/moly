import type { CSSProperties } from 'react'
import { INK, MolyArt } from '../moly/MolyArt'
import { Cloud, type Puff } from './Cloud'
import { LINE } from './line'
import type { SceneProps } from './scenes'
import { VersionMark } from './VersionMark'

const PIPE = 'M124 226V34Q124 14 104 14H42V30'
const SPARKLE = 'M0 -1Q0.18 -0.18 1 0Q0.18 0.18 0 1Q-0.18 0.18 -1 0Q-0.18 -0.18 0 -1Z'

const WIG: Puff[] = [
  [50, 22, 8],
  [62, 14, 10],
  [76, 20, 9],
  [64, 24, 9],
  [40, 30, 6],
  [87, 30, 6]
]
const RIM_FOAM: Puff[] = [
  [34, 26, 10],
  [52, 20, 13],
  [72, 25, 11],
  [90, 29, 9],
  [160, 29, 9],
  [178, 24, 12],
  [198, 20, 12],
  [217, 27, 9]
]
const SPILT_FOAM: Puff[] = [
  [62, 43, 8],
  [76, 48, 9],
  [90, 43, 7]
]
const SUDS: Puff[] = [
  [26, 78, 20],
  [58, 66, 26],
  [94, 54, 30],
  [130, 48, 32],
  [166, 56, 29],
  [200, 68, 24],
  [226, 80, 18],
  [126, 82, 34],
  [70, 86, 26],
  [180, 88, 26]
]

// The places and delays only look random, so every run is the same.
const WATER = Array.from({ length: 9 }, (_, i) => ({
  left: 13 + i * 6.6,
  animationDelay: `${0.35 + ((i * 37) % 50) / 100}s`
}))
const RISING = Array.from(
  { length: 9 },
  (_, i) =>
    ({
      left: 30 + ((i * 67) % 300),
      width: 12 + ((i * 7) % 4) * 6,
      animationDelay: `${(i * 0.9).toFixed(1)}s`,
      '--bubble-sway': `${i % 2 ? 16 : -14}px`,
      '--bubble-up': `${-190 - ((i * 53) % 170)}px`
    }) as CSSProperties
)
const DIVING = [
  { left: -34, width: 14, animationDelay: '0s' },
  { left: 24, width: 18, animationDelay: '0.25s' },
  { left: -8, width: 11, animationDelay: '0.5s' },
  { left: 40, width: 12, animationDelay: '0.7s' }
]
const DROPS = Array.from({ length: 16 }, (_, i) => ({
  rotate: `${Math.round(273.6 + (172.8 * i) / 15)}deg`,
  animationDelay: `${(0.35 + (i % 6) * 0.11).toFixed(2)}s`
}))
const SPARKLES = [
  { left: 68, top: -52, width: 26, animationDelay: '1.3s' },
  { left: 196, top: -64, width: 32, animationDelay: '1.52s' },
  { left: 218, top: -14, width: 20, animationDelay: '1.74s' },
  { left: 50, top: -6, width: 18, animationDelay: '1.96s' }
]
const DRIPS = [
  { left: 104, top: 38, animationDelay: '0s' },
  { left: 168, top: 38, animationDelay: '0.55s' },
  { left: 135, top: 32, animationDelay: '1.05s' }
]

export function BathTiles(): React.JSX.Element {
  return <div className="bath-tiles" />
}

// Moly and the shower stand behind the tub, in a well that ends inside it.
export function BathScene({ item, mood }: SceneProps): React.JSX.Element {
  const bathing = item.state === 'ready' || item.state === 'updating'
  return (
    <div className="bath-set">
      <div className="bath-well">
        <Shower />
        <div className="bath-moly">
          <MolyArt mood={mood} hat={bathing && <Cloud puffs={WIG} />} />
        </div>
      </div>
      <Tub foamy={bathing} />
      <svg className="bath-suds" viewBox="0 0 250 96">
        <Cloud puffs={SUDS} />
      </svg>
      <div className="bath-version">
        <Bubble />
        <VersionMark item={item} size={19} />
      </div>
      {bathing && <Bubbles className="bath-rising" styles={RISING} />}
      <Bubbles className="bath-diving" styles={DIVING} />
      {item.state === 'installed' && <Shine />}
      {item.state === 'failed' && <Pieces className="bath-drips" styles={DRIPS} />}
    </div>
  )
}

function Shower(): React.JSX.Element {
  return (
    <div className="bath-shower">
      <svg viewBox="0 0 142 230">
        <g {...LINE} fill="none">
          <path d={PIPE} strokeWidth="12" />
          <path d={PIPE} stroke="#d5ddf0" strokeWidth="5.5" />
          <path d="M14 54C14 38 28 30 42 30C56 30 70 38 70 54Z" fill="#d5ddf0" strokeWidth="3.5" />
        </g>
      </svg>
      <Pieces className="bath-water" styles={WATER} />
    </div>
  )
}

function Tub({ foamy }: { foamy: boolean }): React.JSX.Element {
  return (
    <svg className="bath-tub" viewBox="0 0 250 100">
      <g {...LINE} strokeWidth="3.5">
        <path d="M42 88L36 98M208 88L214 98" strokeWidth="8" />
        <path d="M16 40H234C232 66 224 91 196 91H54C26 91 18 66 16 40Z" fill="#fff" />
        <path
          d="M30 78C36 86 44 89.5 54 89.5H196C206 89.5 214 86 220 78Z"
          fill="#dbe6f7"
          stroke="none"
        />
        <rect x="6" y="30" width="238" height="14" rx="7" fill="#fff" />
      </g>
      <g transform={foamy ? 'translate(3 -9)' : undefined}>
        <g className="bath-duck" {...LINE} strokeWidth="3">
          <path
            d="M190 14C186 4 194 -5 203 -3C211 -2 214 5 212 11C219 14 226 12 230 6C234 18 226 29 211 29H196C184 29 180 20 190 14Z"
            fill="#ffd75e"
          />
          <path d="M191 5L180 7L190 12Z" fill="#f2953c" />
          <circle cx="198.5" cy="4.5" r="1.8" fill={INK} stroke="none" />
        </g>
      </g>
      {foamy && (
        <>
          <Cloud puffs={RIM_FOAM} />
          <Cloud puffs={SPILT_FOAM} />
        </>
      )}
    </svg>
  )
}

function Bubble({ style }: { style?: CSSProperties }): React.JSX.Element {
  return (
    <svg className="bath-bubble" style={style} viewBox="-21 -21 42 42">
      <circle r="19" className="bath-bubble-skin" />
      <g stroke="#fff" strokeWidth="2.6" strokeLinecap="round">
        <path d="M-12 -7A14 14 0 0 1 -4 -13.5" fill="none" />
        <circle cx="8" cy="9" r="1.8" fill="#fff" stroke="none" />
      </g>
    </svg>
  )
}

interface PiecesProps {
  className: string
  styles: CSSProperties[]
}

function Bubbles({ className, styles }: PiecesProps): React.JSX.Element {
  return (
    <div className={className}>
      {styles.map((style, index) => (
        <Bubble key={index} style={style} />
      ))}
    </div>
  )
}

function Pieces({ className, styles }: PiecesProps): React.JSX.Element {
  return (
    <div className={className}>
      {styles.map((style, index) => (
        <i key={index} style={style} />
      ))}
    </div>
  )
}

function Shine(): React.JSX.Element {
  return (
    <>
      <Pieces className="bath-drops" styles={DROPS} />
      {SPARKLES.map((style) => (
        <svg key={style.left} className="bath-sparkle" style={style} viewBox="-1.2 -1.2 2.4 2.4">
          <path d={SPARKLE} fill="#fff" stroke={INK} strokeWidth="0.16" strokeLinejoin="round" />
        </svg>
      ))}
    </>
  )
}
