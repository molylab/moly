import type { CSSProperties } from 'react'
import { MolyArt, MolyHead, type Mood } from '../moly/MolyArt'
import { LINE } from './line'
import type { SceneProps } from './scenes'
import { VersionMark } from './VersionMark'

const STRIP = { viewBox: '0 0 372 112', width: 372 }
const PLATE_WIDTH = 46

const delay = (seconds: number): CSSProperties => ({ animationDelay: `${seconds.toFixed(2)}s` })

const STREAKS = Array.from({ length: 9 }, (_, i) => ({
  d: `M${(i * 53) % STRIP.width} ${10 + ((i * 41) % 92)}h${22 + (i % 3) * 14}`,
  style: delay((i % 5) * -0.13)
}))
const PUFFS = Array.from(
  { length: 9 },
  (_, i) =>
    ({
      '--puff-x': `${(i % 2 ? 1 : -1) * (16 + i * 11)}px`,
      '--puff-delay': `${(0.1 + (i % 4) * 0.09).toFixed(2)}s`
    }) as CSSProperties
)
// The climb in rocket.css: its delay and duration in seconds. Its curve is the cube of the time.
const CLIMB = { delay: 0.42, duration: 1.05 }
// Each puff appears where the ship's flame, 113 px below the card's top before the start, passes then.
const TRAIL = Array.from({ length: 9 }, (_, i): CSSProperties => {
  const time = 0.57 + i * 0.05
  return {
    top: `calc(113px - var(--rocket-climb) * ${(time ** 3).toFixed(3)})`,
    marginLeft: ((i % 3) - 1) * 7,
    ...delay(CLIMB.delay + CLIMB.duration * time)
  }
})

export function RocketSky({ item, mood }: SceneProps): React.JSX.Element {
  if (item.state === 'installed') return <MoonGround />
  const updating = item.state === 'updating'
  return (
    <>
      <svg className="rocket-sky" viewBox={STRIP.viewBox} preserveAspectRatio="xMaxYMax slice">
        <Stars count={30} height={88} seed={7} />
        {updating && (
          <g className="rocket-streaks">
            {STREAKS.map(({ d, style }) => (
              <path key={d} d={d} style={style} />
            ))}
          </g>
        )}
        <g className="rocket-moon" {...LINE} strokeWidth="3">
          <circle cx="70" cy="46" r="26" fill="#f6ecc9" />
          <g fill="#dfd0a0" stroke="none">
            <circle cx="61" cy="38" r="5" />
            <circle cx="80" cy="52" r="6.5" />
            <circle cx="62" cy="58" r="3.5" />
            <circle cx="78" cy="34" r="3" />
          </g>
        </g>
        <path className="rocket-path" d="M250 40C214 12 152 8 108 32" />
        <LaunchPad />
      </svg>
      {/* The key starts the puffs of the launch anew when those of the landing have just run. */}
      <div key={item.state} className="rocket-puffs">
        {PUFFS.map((style, index) => (
          <i key={index} style={style} />
        ))}
      </div>
      {updating && (
        <div className="rocket-cruise">
          <Ship mood={mood} />
        </div>
      )}
    </>
  )
}

export function RocketCrew({ item, mood }: SceneProps): React.JSX.Element {
  if (item.state === 'installed')
    return (
      <>
        <div className="rocket-parked">
          <Ship />
        </div>
        <div className="rocket-pole">
          <div className="rocket-flag">
            <VersionMark item={item} size={17} />
          </div>
        </div>
        <div className="rocket-hero">
          <MolyArt mood={mood} pose="sit" front={<Helmet />} />
        </div>
      </>
    )
  return (
    <>
      {item.state === 'updating' && (
        <div className="rocket-trail">
          {TRAIL.map((style, index) => (
            <i key={index} style={style} />
          ))}
        </div>
      )}
      <div className="rocket-ship">
        <div className="rocket-shake">
          <Ship mood={mood} />
          <div className="rocket-plate">
            <VersionMark item={item} size={12.5} width={PLATE_WIDTH} />
          </div>
        </div>
      </div>
      <div className="rocket-fumes">
        {[0, 1, 2].map((index) => (
          <i key={index} style={{ '--fume': index } as CSSProperties} />
        ))}
      </div>
    </>
  )
}

// Without a mood nobody is in it.
function Ship({ mood }: { mood?: Mood }): React.JSX.Element {
  return (
    <svg className="rocket-art" viewBox="0 0 110 200">
      <g {...LINE} strokeWidth="3">
        <g className="rocket-fire">
          <path d="M39 148C33 170 48 184 55 199C62 184 77 170 71 148Z" fill="#f7a93b" />
          <path
            d="M47 148C44 162 52 172 55 182C58 172 66 162 63 148Z"
            fill="#fff3c4"
            stroke="none"
          />
        </g>
        <g fill="#8a63e6">
          <path d="M25 100C9 109 3 127 6 147C14 140 24 138 35 139Z" />
          <path d="M85 100C101 109 107 127 104 147C96 140 86 138 75 139Z" />
        </g>
        <path d="M40 137H70L67 149H43Z" fill="#5c6580" />
        <path
          d="M55 4C79 22 91 52 91 86C91 109 85 127 76 139H34C25 127 19 109 19 86C19 52 31 22 55 4Z"
          fill="#fff"
        />
        <path d="M55 4C68 14 77 26 82.5 40H27.5C33 26 42 14 55 4Z" fill="#3b63d6" />
        <path d="M27 124C29 130 31 135 34 139H76C79 135 81 130 83 124Z" fill="#dfe5fa" />
        <circle cx="55" cy="76" r="28.5" fill="#f7c64b" />
        <circle cx="55" cy="76" r="24.5" fill="#cfe0ff" />
      </g>
      {mood && (
        <g className="rocket-porthole">
          <MolyHead mood={mood} x={26} y={48} width={58} height={58} />
        </g>
      )}
      <path
        d="M37 68C39 62 43 58 48 56"
        fill="none"
        stroke="#fff"
        strokeWidth="3"
        strokeLinecap="round"
        opacity="0.9"
      />
    </svg>
  )
}

function LaunchPad(): React.JSX.Element {
  return (
    <g className="rocket-ground" {...LINE} fill="none" strokeWidth="2.4">
      <path
        d="M0 116V90C44 78 92 82 140 91C214 104 300 98 372 86V116Z"
        fill="#0a1c4d"
        strokeWidth="3"
      />
      <path
        d="M344 100V6M356 100V6M344 100L356 84L344 68L356 52L344 36L356 20L344 6H356M344 50H326"
        stroke="#9db4f2"
      />
      <path d="M222 98H330L338 116H214Z" fill="#33457f" strokeWidth="3" />
      <path d="M232 104H320" stroke="#9db4f2" strokeLinecap="butt" strokeDasharray="9 7" />
    </g>
  )
}

function MoonGround(): React.JSX.Element {
  return (
    <svg className="rocket-sky" viewBox={STRIP.viewBox} preserveAspectRatio="xMidYMax slice">
      <Stars count={26} height={70} seed={31} />
      <g {...LINE} strokeWidth="3">
        <circle cx="54" cy="34" r="19" fill="#4f8ee8" />
        <path
          d="M42 24C48 20 54 24 52 30C48 36 40 34 38 30M58 40C64 34 70 38 71 42C68 50 60 51 57 46Z"
          fill="#7fd8c4"
          stroke="none"
        />
        <path d="M-4 118V88C60 70 126 63 186 63C250 63 320 71 376 90V118Z" fill="#ece7f8" />
        <g fill="#cdc4e6" stroke="none">
          <ellipse cx="62" cy="96" rx="20" ry="5.5" />
          <ellipse cx="190" cy="101" rx="26" ry="6" />
          <ellipse cx="128" cy="82" rx="10" ry="3" />
          <ellipse cx="318" cy="98" rx="16" ry="4.5" />
        </g>
      </g>
    </svg>
  )
}

// They only look scattered, so every sky with the same seed is the same.
function Stars({
  count,
  height,
  seed
}: {
  count: number
  height: number
  seed: number
}): React.JSX.Element {
  return (
    <g fill="#fff">
      {Array.from({ length: count }, (_, i) => (
        <circle
          key={i}
          cx={Math.floor((((i * 61.8 + seed) % 100) / 100) * STRIP.width)}
          cy={4 + Math.floor((((i * 37.3 + seed * 3) % 90) / 100) * height)}
          r={i % 4 ? 0.9 : 1.6}
          className={i % 3 ? undefined : 'rocket-twinkle'}
          style={delay((i % 7) * 0.5)}
        />
      ))}
    </g>
  )
}

function Helmet(): React.JSX.Element {
  return (
    <g {...LINE}>
      <circle cx="64" cy="48" r="50" fill="rgb(207 224 255 / 0.24)" strokeWidth="3.5" />
      <path d="M28 34C33 22 42 14 52 10" fill="none" stroke="#fff" strokeWidth="4" opacity="0.9" />
      <rect x="42" y="92" width="44" height="9" rx="4.5" fill="#dfe5fa" strokeWidth="3" />
    </g>
  )
}
