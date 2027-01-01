import type { ReactNode, SVGProps } from 'react'

export type Mood = 'calm' | 'hopeful' | 'sad' | 'joy' | 'worried' | 'asleep' | 'surprised'
type Pose = 'bust' | 'sit' | 'walk'

export const INK = 'var(--moly-outline)'
export const DARK = 'var(--moly-dark)'
const TONGUE = '#f28da2'
const FUR = { fill: '#fff', stroke: INK, strokeWidth: 3.5 }
const THIN = { fill: 'none', stroke: INK, strokeWidth: 2 }
const LINE = { fill: 'none', stroke: DARK, strokeWidth: 2.6 }
const PAW =
  'M72 112C73 102 75 92 78 86C80 81 85 78 89 79C93 80 95 85 93 90C92 93 89 95 86 96C85 101 85 106 86 112Z'

// Moly in parts that moly-art.css moves. SkyScene's constellation is traced over the bust in its view
// box, and every pose keeps the head at those coordinates, which the transform origins count from.
// The children lie on her chest, under her head; front lies over all of her.
export function MolyArt({
  mood,
  pose = 'bust',
  hat,
  front,
  children
}: {
  mood: Mood
  pose?: Pose
  hat?: ReactNode
  front?: ReactNode
  children?: ReactNode
}): React.JSX.Element {
  const head = <Head mood={mood} hat={hat} />
  return (
    <Drawing mood={mood} viewBox={pose === 'bust' ? '0 0 128 112' : '0 0 128 108'}>
      {pose === 'bust' && <path d="M28 112C29 94 40 82 64 82C88 82 99 94 100 112" {...FUR} />}
      {pose === 'sit' && <Sitting />}
      {pose === 'walk' && <Walking />}
      {children}
      {pose === 'walk' ? <g transform="translate(14 -2)">{head}</g> : head}
      {front}
    </Drawing>
  )
}

// The head alone, to stand inside another drawing.
export function MolyHead({
  mood,
  ...frame
}: {
  mood: Mood
  x: number
  y: number
  width: number
  height: number
}): React.JSX.Element {
  return (
    <Drawing mood={mood} viewBox="26 20 76 76" {...frame}>
      <Head mood={mood} />
    </Drawing>
  )
}

// Lies over a bust drawn elsewhere and moves with its head.
export function MolyHeadCover({
  mood,
  children
}: {
  mood: Mood
  children: ReactNode
}): React.JSX.Element {
  return (
    <Drawing mood={mood} viewBox="0 0 128 112">
      <g className="moly-art-head">{children}</g>
    </Drawing>
  )
}

// The feet of the sitting body alone, for a scene that hides the rest of her.
export function MolyFeet(): React.JSX.Element {
  return (
    <Drawing mood="calm" viewBox="40 92 48 14">
      <Feet />
    </Drawing>
  )
}

export function MolyPaw({ transform }: { transform: string }): React.JSX.Element {
  return <path d={PAW} {...FUR} transform={transform} />
}

function Drawing({
  mood,
  children,
  ...svg
}: SVGProps<SVGSVGElement> & { mood: Mood }): React.JSX.Element {
  return (
    <svg className={`moly-art is-${mood}`} {...svg} aria-hidden>
      <g strokeLinecap="round" strokeLinejoin="round">
        {children}
      </g>
    </svg>
  )
}

// Only the current face is drawn. The head and the ears stay mounted, so a change of mood moves them
// smoothly.
function Head({ mood, hat }: { mood: Mood; hat?: ReactNode }): React.JSX.Element {
  return (
    <g className="moly-art-head">
      <path
        d="M64 26C85 26 96 37 96 53C96 69 83 78 64 78C45 78 32 69 32 53C32 37 43 26 64 26Z"
        {...FUR}
      />
      <g className="moly-art-knot">
        <path
          d="M58 27C51 25 43 21 42 15C41 11 45 9 49 12C48 7 52 4 57 5C61 6 63 10 64 14C66 9 71 7 75 9C79 12 77 18 71 22C69 24 68 26 67 27Z"
          {...FUR}
        />
        <path d="M59 23C57 18 55 13 55 9M65 23C67 19 70 15 72 13" {...THIN} />
      </g>
      <path
        d="M56.5 25.5C59 24 69 24 71.5 25.5C72.5 27 72 30 71 31C68 32 60 32 57 31C56 30 55.5 27 56.5 25.5Z"
        {...FUR}
        fill={DARK}
      />
      <g className="moly-art-ear-left">
        <path
          d="M44 32C33 32 26 42 25 56C24 68 26 80 32 84C37 87 42 83 43 77C44 68 42 58 43 50C44 42 48 33 44 32Z"
          {...FUR}
        />
        <path d="M33 52C32 60 32 68 34 75" {...THIN} />
      </g>
      <g className="moly-art-ear-right">
        <path
          d="M84 32C95 32 102 42 103 56C104 68 102 80 96 84C91 87 86 83 85 77C84 68 86 58 85 50C84 42 80 33 84 32Z"
          {...FUR}
        />
        <path d="M95 52C96 60 96 68 94 75" {...THIN} />
      </g>
      <ellipse cx="48.5" cy="61" rx="4.2" ry="2.6" fill="#f5a8b6" />
      <ellipse cx="79.5" cy="61" rx="4.2" ry="2.6" fill="#f5a8b6" />
      <Eyes mood={mood} />
      <Mouth mood={mood} />
      <Nose />
      {hat}
    </g>
  )
}

export function Nose(): React.JSX.Element {
  return <path d="M59 58.5Q64 55.5 69 58.5Q68 63.5 64 64Q60 63.5 59 58.5Z" fill={DARK} />
}

function Eyes({ mood }: { mood: Mood }): React.JSX.Element {
  switch (mood) {
    case 'joy':
      return <path d="M46.5 53Q52 45 57.5 53M70.5 53Q76 45 81.5 53" {...LINE} strokeWidth="3" />
    case 'asleep':
      return <path d="M46.5 51Q52 56 57.5 51M70.5 51Q76 56 81.5 51" {...LINE} strokeWidth="2.8" />
    case 'surprised':
      return (
        <>
          <WideEye x={52} />
          <WideEye x={76} />
        </>
      )
    default:
      return (
        <>
          <g className="moly-art-look">
            <g className="moly-art-lids">
              <Eye x={52} />
              <Eye x={76} />
            </g>
          </g>
          {mood === 'worried' && (
            <path d="M44 43.5L56.5 39.5M84 43.5L71.5 39.5" {...LINE} strokeWidth="2.8" />
          )}
        </>
      )
  }
}

function Eye({ x }: { x: number }): React.JSX.Element {
  return (
    <>
      <circle cx={x} cy="51" r="6.6" fill={DARK} />
      <circle cx={x + 2} cy="48.8" r="2.4" fill="#fff" />
      <circle cx={x - 2.4} cy="53.6" r="1" fill="#fff" />
    </>
  )
}

function WideEye({ x }: { x: number }): React.JSX.Element {
  return (
    <>
      <circle cx={x} cy="51" r="6.4" fill="#fff" stroke={DARK} strokeWidth="2.6" />
      <circle cx={x} cy="51.4" r="2.6" fill={DARK} />
    </>
  )
}

function Mouth({ mood }: { mood: Mood }): React.JSX.Element {
  switch (mood) {
    case 'hopeful':
      return (
        <>
          <path d="M58 64Q64 62 70 64Q69 73 64 74Q59 73 58 64Z" fill={DARK} />
          <path d="M60 68Q64 66 68 68Q68 74 64 74.5Q60 74 60 68Z" fill={TONGUE} />
        </>
      )
    case 'joy':
      return (
        <>
          <path d="M57 63.5Q64 66 71 63.5Q70 71.5 64 72.5Q58 71.5 57 63.5Z" fill={DARK} />
          <path
            d="M60 67.5Q64 65.5 68 67.5Q69 77 64 77.6Q59 77 60 67.5Z"
            fill={TONGUE}
            stroke={INK}
            strokeWidth="2.2"
          />
        </>
      )
    case 'worried':
      return (
        <path
          d="M57.5 67Q59.1 65 60.75 67Q62.4 69 64 67Q65.6 65 67.25 67Q68.9 69 70.5 67"
          {...LINE}
        />
      )
    case 'asleep':
      return <path d="M61 64.5Q64 66.5 67 64.5" {...LINE} strokeWidth="2.4" />
    case 'surprised':
      return <ellipse cx="64" cy="67" rx="2.8" ry="3.4" fill={DARK} />
    default:
      return <path d="M64 64V65.6M59 65.6Q61.5 69 64 65.6Q66.5 69 69 65.6" {...LINE} />
  }
}

function Sitting(): React.JSX.Element {
  return (
    <>
      <path d="M48 104C39 104 34 100 35 95C36 90 42 89 46 92Z" {...FUR} />
      <path d="M80 104C89 104 94 100 93 95C92 90 86 89 82 92Z" {...FUR} />
      <path d="M43 104C38 94 38 80 45 71C52 63 76 63 83 71C90 80 90 94 85 104Z" {...FUR} />
      <Feet />
    </>
  )
}

function Feet(): React.JSX.Element {
  return (
    <>
      <path
        className="moly-art-foot-a"
        d="M46 104C45 99 49 96 54 96C59 96 62 99 61 104Z"
        {...FUR}
      />
      <path
        className="moly-art-foot-b"
        d="M82 104C83 99 79 96 74 96C69 96 66 99 67 104Z"
        {...FUR}
      />
    </>
  )
}

// Side on, facing right, with the head turned to the viewer. Mirror the drawing for the other way.
function Walking(): React.JSX.Element {
  return (
    <>
      <Leg pair="b" x={42} y={88} />
      <Leg pair="a" x={82} y={88} />
      <path
        d="M30 88C24 76 32 62 52 62C74 62 96 66 96 82C96 94 84 97 64 97C48 97 35 97 30 88Z"
        {...FUR}
      />
      <Leg pair="a" x={33} y={89} />
      <Leg pair="b" x={73} y={89} />
    </>
  )
}

// The scene that walks her swings the legs, a pair at a time; each turns at its hip.
function Leg({ pair, x, y }: { pair: 'a' | 'b'; x: number; y: number }): React.JSX.Element {
  return (
    <g className={`moly-art-leg-${pair}`} style={{ transformOrigin: `${x}px ${y}px` }}>
      <path
        d={`M${x - 6} ${y - 6}V${y + 13}C${x - 6} ${y + 16} ${x - 4} ${y + 16} ${x - 2} ${y + 16}H${x + 6}C${x + 10} ${y + 16} ${x + 9} ${y + 9} ${x + 6} ${y + 9}V${y - 6}`}
        {...FUR}
      />
    </g>
  )
}
