import { UPDATE_GLYPH, type MolyItem } from '../../update-card-view'
import { StatusGlyph } from '../StatusGlyph'
import { fitText } from './fit-text'

const LABEL_WIDTH = 56

// The version on offer, and once the author acts on it the shape of its state.
export function VersionMark({
  item,
  size,
  width = LABEL_WIDTH
}: {
  item: MolyItem
  size: number
  width?: number
}): React.JSX.Element {
  const glyph = UPDATE_GLYPH[item.state]
  return (
    <span
      className="update-version"
      style={{ fontSize: glyph ? size : fitText(item.version, width, size) }}
    >
      {glyph ? <StatusGlyph state={glyph} /> : item.version}
    </span>
  )
}
