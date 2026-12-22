// The reply being written to one session, and the files added for it: held by the space, not the
// page, so it is there when the session is opened again, and kept between launches. As
// web/src/core/drafts.ts.

import Foundation
import IsbellKit
import Observation

@Observable
final class Draft {
    var text: String { didSet { save() } }
    let attachments: Attachments
    /// It is on its way, whether or not its page is still open.
    var sending = false
    @ObservationIgnored private let keep: (SavedDraft?) -> Void

    /// `keep` is given what to keep of it each time it changes, nil for nothing.
    init(mid: String, saved: SavedDraft?, keep: @escaping (SavedDraft?) -> Void) {
        text = saved?.text ?? ""
        attachments = Attachments(mid: mid, saved: saved?.files ?? [])
        self.keep = keep
        attachments.onChange = { [weak self] in self?.save() }
    }

    /// Takes off what was sent, and leaves what was written or added since.
    func dropSent(_ sent: String, files: [Attachments.Item]) {
        if text == sent { text = "" }
        for file in files { attachments.remove(file.id) }
    }

    private func save() {
        let files = attachments.toKeep
        keep(text.isEmpty && files.isEmpty ? nil : SavedDraft(text: text, files: files, at: .now))
    }
}
