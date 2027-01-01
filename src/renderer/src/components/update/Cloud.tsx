import { INK } from '../moly/MolyArt'

export type Puff = readonly [x: number, y: number, r: number]

// Every puff in ink first, then all of them again in white, so the cloud has one outline.
export function Cloud({ puffs }: { puffs: readonly Puff[] }): React.JSX.Element {
  return (
    <>
      <g fill={INK}>
        {puffs.map(([x, y, r]) => (
          <circle key={x} cx={x} cy={y} r={r + 3} />
        ))}
      </g>
      <g fill="#fff">
        {puffs.map(([x, y, r]) => (
          <circle key={x} cx={x} cy={y} r={r} />
        ))}
      </g>
    </>
  )
}
