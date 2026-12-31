/** Rays from the centre, each its own stroke, so one path draws the whole burst. */
const rays = (count: number, from: number, to: number, turn = 0) =>
  Array.from({ length: count }, (_, i) => {
    const a = ((i + turn) / count) * 2 * Math.PI
    const at = (r: number) => `${(r * Math.cos(a)).toFixed(1)} ${(r * Math.sin(a)).toFixed(1)}`
    return `M${at(from)}L${at(to)}`
  }).join('')
const OUTER = rays(16, 8, 98)
const INNER = rays(16, 6, 64, 0.5)

// Positions in percent of the screen, in the upper half to stay off the text. Size is a scale, delay is in seconds.
const GOLD = 'var(--burst)'
const RED = 'var(--pair-g)'
const AMBER = 'var(--pair-h)'
const BURSTS = [
  { x: 20, y: 17, size: 1, delay: 0.4, a: GOLD, b: RED },
  { x: 82, y: 25, size: 1.15, delay: 1.3, a: RED, b: AMBER },
  { x: 50, y: 9, size: 0.8, delay: 2.1, a: AMBER, b: GOLD },
  { x: 10, y: 38, size: 0.75, delay: 2.9, a: RED, b: GOLD },
  { x: 90, y: 42, size: 0.85, delay: 3.6, a: GOLD, b: AMBER },
]

/** Fireworks in SVG and CSS. With motion switched off the rays are hidden. */
export const Fireworks = () => (
  <>
    {BURSTS.map(({ x, y, size, delay, a, b }) => (
      <svg key={x} viewBox="-100 -100 200 200" fill="none" strokeWidth="3" strokeLinecap="round" className="absolute size-[210px] min-[700px]:size-[340px]" style={{ left: `${x}%`, top: `${y}%`, transform: `translate(-50%, -50%) scale(${size})` }}>
        <path d={OUTER} className="ray" style={{ stroke: a, animationDelay: `${delay}s` }} />
        <path d={INNER} className="ray" style={{ stroke: b, animationDelay: `${delay + 0.1}s` }} />
      </svg>
    ))}
  </>
)
