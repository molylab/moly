import { INK, MolyArt } from '../moly/MolyArt'
import { Confetti } from './Confetti'
import { fitText } from './fit-text'
import { LINE } from './line'
import type { SceneProps } from './scenes'
import { VersionMark } from './VersionMark'

const FLOOR = { width: 33, size: 11 }

export function LiftCabin({ mood }: SceneProps): React.JSX.Element {
  return (
    <>
      <div className="lift-frame">
        <div className="lift-cabin">
          <i className="lift-rail" />
          <div className="lift-moly">
            <MolyArt mood={mood} hat={<Cap />}>
              <Uniform />
            </MolyArt>
          </div>
        </div>
        <i className="lift-door is-left" />
        <i className="lift-door is-right" />
      </div>
      <div className="lift-panel">
        <i />
        <i />
      </div>
      <i className="lift-spill" />
    </>
  )
}

// The needle points from the version Moly is on, when it is known, to the one she takes the author to.
export function LiftDial({ item }: SceneProps): React.JSX.Element {
  return (
    <>
      <svg className="lift-dial" viewBox="-68 -65 136 73">
        <g {...LINE}>
          <path d="M-60 2A60 60 0 0 1 60 2Z" fill="#fbf1d8" strokeWidth="3.5" />
          <path d="M-47 -21A51.5 51.5 0 0 1 47 -21" fill="none" stroke="#d8c79a" strokeWidth="2" />
          <path d="M0 -56V-49M-25 -50L-22 -44M25 -50L22 -44" strokeWidth="2.6" />
          <g className="lift-needle">
            <path d="M0 0V-34" strokeWidth="4" />
            <path d="M-4.5 -33L0 -43L4.5 -33Z" fill={INK} strokeWidth="2" />
          </g>
          <circle r="5.5" fill="#f7c64b" strokeWidth="3" />
        </g>
        {item.from !== null && <Floor x={-39} version={item.from} />}
        <Floor x={39} version={item.version} />
      </svg>
      <div className="lift-lamp">
        {item.state !== 'ready' && <VersionMark item={item} size={15} />}
      </div>
      <Confetti />
    </>
  )
}

function Floor({ x, version }: { x: number; version: string }): React.JSX.Element {
  return (
    <text
      x={x}
      y="-5"
      className="lift-floor"
      style={{ fontSize: fitText(version, FLOOR.width, FLOOR.size) }}
    >
      {version}
    </text>
  )
}

function Cap(): React.JSX.Element {
  return (
    <g {...LINE}>
      <path
        d="M47 27C47 14 53 10 64 10C75 10 81 14 81 27C75 31 53 31 47 27Z"
        fill="#3b63d6"
        strokeWidth="3.5"
      />
      <path d="M47.5 22.5C54 26 74 26 80.5 22.5" fill="none" stroke="#f7c64b" strokeWidth="3" />
      <circle cx="64" cy="10" r="3" fill="#f7c64b" strokeWidth="2.6" />
    </g>
  )
}

function Uniform(): React.JSX.Element {
  return (
    <g {...LINE}>
      <path d="M30 112C31 95 41 84 64 84C87 84 97 95 98 112" fill="#3b63d6" strokeWidth="3.5" />
      <g fill="#f7c64b" strokeWidth="2">
        <circle cx="57" cy="100" r="2.6" />
        <circle cx="71" cy="100" r="2.6" />
      </g>
      <path d="M50 86L64 95L78 86" fill="none" stroke="#f7c64b" strokeWidth="3" />
    </g>
  )
}
