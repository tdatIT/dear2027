import { goat, horse } from '../art/zodiac'

const HORSE = horse('var(--art-p)', 'var(--art-c)')
const GOAT = goat('var(--art-p)', 'var(--art-c)')
const PAIR = `${horse('var(--pair-h)', 'var(--pair-c)')}<g transform="translate(350 0)">${goat('var(--pair-g)', 'var(--pair-c)')}</g>`

// Chuỗi SVG là hằng số trong mã nguồn, không có dữ liệu người dùng.
export function Art({ kind, nodding }: { kind: 'horse' | 'goat'; nodding?: boolean }) {
  return (
    <div aria-hidden="true" className="slot">
      <svg
        viewBox="-16 0 350 300"
        preserveAspectRatio="xMaxYMax meet"
        className="mv"
        style={nodding === undefined ? undefined : { transformOrigin: '60% 100%', animation: 'nod 1.1s ease-in-out infinite', animationPlayState: nodding ? 'running' : 'paused' }}
        dangerouslySetInnerHTML={{ __html: kind === 'horse' ? HORSE : GOAT }}
      />
    </div>
  )
}

export function PairArt() {
  return (
    <div aria-hidden="true" className="slot" style={{ margin: '-10px 0 -8px', minHeight: 0 }}>
      <svg viewBox="-14 0 696 300" preserveAspectRatio="xMidYMax meet" dangerouslySetInnerHTML={{ __html: PAIR }} />
    </div>
  )
}
