// A Mermaid file, drawn on a canvas that fills the page, to zoom and move around.

import { ZoomCanvas } from '../../asset-preview'
import { type DiagramLabels, useMermaid } from './diagram'

export function MermaidRenderer({ source, labels }: { source: string; labels: DiagramLabels }) {
  const drawn = useMermaid(source)
  if (drawn && 'src' in drawn)
    return (
      <ZoomCanvas
        key={drawn.src}
        src={drawn.src}
        size={{ width: drawn.width, height: drawn.height }}
        surface="light"
        allowUpscale
        labels={labels}
      />
    )
  return (
    <div className="min-h-0 flex-1 overflow-auto p-6">
      <p className="m-0 mb-2 text-[0.85em] text-faint">{drawn ? labels.failed : labels.drawing}</p>
      <pre className="m-0 overflow-x-auto rounded-lg bg-raised-2 p-4 font-mono text-[12.5px]">{source}</pre>
    </div>
  )
}
