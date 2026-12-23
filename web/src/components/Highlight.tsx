import { Fragment } from 'react'
import type { ParsedQuery } from './search-engine'
import { highlightSegments } from './search-helpers'

export { highlightSegments, type HighlightSegment } from './search-helpers'

export function Highlight({ text, query }: { text?: string; query?: string | ParsedQuery }) {
  const src = String(text ?? '')
  if (!src) return null
  if (!query) return <>{src}</>
  const segments = highlightSegments(src, query)
  if (segments.length === 1 && !segments[0].mark) return <>{src}</>
  return (
    <>
      {segments.map((seg, i) =>
        seg.mark ? <mark key={i}>{seg.text}</mark> : <Fragment key={i}>{seg.text}</Fragment>,
      )}
    </>
  )
}
