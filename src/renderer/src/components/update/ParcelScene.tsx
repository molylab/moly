import { INK, MolyArt } from '../moly/MolyArt'
import { Confetti } from './Confetti'
import { LINE } from './line'
import type { SceneProps } from './scenes'
import { VersionMark } from './VersionMark'

const BOX = '-120 -157 240 160'
const PUFFS = [
  { x: 14, y: 20, r: 7 },
  { x: 27, y: 15, r: 9 },
  { x: 41, y: 21, r: 6 }
]

// Moly stands between the back of the box and its front, in a well that ends at the box's floor.
export function ParcelScene({ item, mood }: SceneProps): React.JSX.Element {
  return (
    <>
      <div className="parcel-stage">
        <div className="parcel-box">
          <svg className="parcel-art" viewBox={BOX}>
            <g {...LINE} strokeWidth="3">
              <path className="parcel-flap is-back" d="M-56 -88H56L49 -107H-49Z" fill="#cf9a5f" />
              <path d="M-56 -88H56L64 -72H-64Z" fill="#7d5128" />
            </g>
          </svg>
          <div className="parcel-well">
            <div className="parcel-moly">
              <MolyArt mood={mood} />
            </div>
          </div>
          <svg className="parcel-art" viewBox={BOX}>
            <g {...LINE} strokeWidth="3">
              <Front />
              {item.state === 'failed' ? <Plaster /> : <ThisWayUp />}
              <path
                className="parcel-flap is-left"
                d="M-64 -74L-56 -88L-93 -98L-105 -81Z"
                fill="#edc596"
              />
              <path
                className="parcel-flap is-right"
                d="M64 -74L56 -88L93 -98L105 -81Z"
                fill="#edc596"
              />
              <g className="parcel-flap is-front">
                <path d="M-64 -74H64L70 -57H-70Z" fill="#edc596" />
                <path d="M-10 -72.5H10L11 -58.5H-11Z" fill="#fbecc9" stroke="none" />
              </g>
              <Paws />
            </g>
          </svg>
          <div className="parcel-label">
            <VersionMark item={item} size={17} />
          </div>
        </div>
      </div>
      <Dust side="left" />
      <Dust side="right" />
      <Confetti />
    </>
  )
}

function Front(): React.JSX.Element {
  return (
    <>
      <path d="M-64 -74H64V-5Q64 0 59 0H-59Q-64 0 -64 -5Z" fill="#dfaa6f" />
      <path
        d="M-62.5 -13H62.5V-5Q62.5 -1.5 59 -1.5H-59Q-62.5 -1.5 -62.5 -5Z"
        fill="#c98f52"
        stroke="none"
      />
      <g fill="#b47a3f" stroke="none">
        <ellipse cx="-47" cy="-30" rx="5.4" ry="4.4" />
        <circle cx="-54" cy="-36" r="2.3" />
        <circle cx="-49.6" cy="-39.4" r="2.4" />
        <circle cx="-44.4" cy="-39.4" r="2.4" />
        <circle cx="-40" cy="-36" r="2.3" />
      </g>
    </>
  )
}

function ThisWayUp(): React.JSX.Element {
  return (
    <path
      d="M44 -26V-40M39.5 -35.5L44 -40L48.5 -35.5M55 -26V-40M50.5 -35.5L55 -40L59.5 -35.5"
      fill="none"
      stroke="#b47a3f"
      strokeWidth="2.4"
    />
  )
}

function Plaster(): React.JSX.Element {
  return (
    <>
      <path d="M38 -41L56 -23" strokeWidth="13" />
      <path d="M38 -41L56 -23" stroke="#f6d9b8" strokeWidth="8" />
      <path d="M44.5 -34.5L49.5 -29.5" stroke="#d9a97c" strokeWidth="8" strokeLinecap="butt" />
    </>
  )
}

function Paws(): React.JSX.Element {
  return (
    <g className="parcel-paws" fill="#fff">
      <rect x="-47" y="-85" width="27" height="20" rx="10" />
      <path d="M-37.5 -73v6M-29.5 -73v6" fill="none" strokeWidth="2" />
      <rect x="20" y="-85" width="27" height="20" rx="10" />
      <path d="M29.5 -73v6M37.5 -73v6" fill="none" strokeWidth="2" />
    </g>
  )
}

// Every puff in ink first, then all of them again in white, so the cloud has one outline.
function Dust({ side }: { side: 'left' | 'right' }): React.JSX.Element {
  return (
    <svg className={`parcel-dust is-${side}`} viewBox="0 0 60 30">
      <g fill={INK}>
        {PUFFS.map(({ x, y, r }) => (
          <circle key={x} cx={x} cy={y} r={r + 3} />
        ))}
      </g>
      <g fill="#fff">
        {PUFFS.map(({ x, y, r }) => (
          <circle key={x} cx={x} cy={y} r={r} />
        ))}
      </g>
    </svg>
  )
}
