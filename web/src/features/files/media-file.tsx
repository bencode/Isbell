// A video or a song: played as it is read; or, when it cannot be, why, and a way to download it.

import { MediaRenderer } from '../../components/renderers/media'
import { errorText, useI18n } from '../../core/i18n'
import type { MediaKind } from '../../model/files/content'
import type { PartReader } from '../../model/files/parts'
import { FilePage, type FileShell, Notice } from './file-page'

type Props = {
  shell: FileShell
  rel: string
  kind: MediaKind
  asset: (rel: string) => Promise<Blob>
  part: PartReader
}

export function MediaFile({ shell, rel, kind, asset, part }: Props) {
  const t = useI18n()
  return (
    <FilePage shell={shell}>
      <MediaRenderer
        // Played again, and tried again, when the file has changed.
        key={shell.file?.mtime}
        entry={rel}
        title={shell.name}
        kind={kind}
        read={asset}
        readPart={part}
        fallback={why => (
          <Notice
            text={
              typeof why === 'object'
                ? errorText(t, why.error)
                : t(why === 'old' ? 'files.mediaOld' : 'files.unplayable')
            }
            onDownload={shell.download}
          />
        )}
      />
    </FilePage>
  )
}
