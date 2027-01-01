import type { CSSProperties } from 'react'

const COLORS = ['#3b63d6', '#8a63e6', '#f7c64b', '#7fd8c4', '#f28da2', '#ffffff']
const SHAPES = ['', 'is-round', 'is-long']
const COUNT = 18

// The pieces fly up and aside out of one point. The angles and distances only look random, so every
// run is the same.
const PIECES = Array.from({ length: COUNT }, (_, i) => {
  const angle = Math.PI * (1.08 + (0.84 * ((i * 7) % COUNT)) / (COUNT - 1))
  const distance = 70 + ((i * 37) % 60)
  return {
    shape: SHAPES[i % SHAPES.length],
    style: {
      '--piece-x': `${Math.round(Math.cos(angle) * distance)}px`,
      '--piece-y': `${Math.round(Math.sin(angle) * distance)}px`,
      '--piece-turn': `${((i * 83) % 540) - 270}deg`,
      '--piece-delay': `${((i % 5) * 0.03).toFixed(2)}s`,
      background: COLORS[i % COLORS.length]
    } as CSSProperties
  }
})

export function Confetti(): React.JSX.Element {
  return (
    <div className="update-confetti">
      {PIECES.map(({ shape, style }, index) => (
        <i key={index} className={shape} style={style} />
      ))}
    </div>
  )
}
