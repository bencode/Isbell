// The marks Claude Code wraps around text pasted into a prompt, each on a line of its own, in its
// transcript and in what it tells its hooks. As web/src/model/paste-marks.ts.

import Foundation

private let opened = "<pasted_content id=\""
private let closed = "</pasted_content id=\""

/// A prompt as it was given, its own lines and blanks as they were. The line break inside each mark
/// is the mark's own; a space where the hook made one line of it.
func unwrapPastes(_ prompt: String) -> String {
    prompt.replacing(#/<pasted_content id="[^"]*">\s?|\s?<\/pasted_content id="[^"]*">/#, with: "")
}

/// The start of a prompt that the hook kept as one line, without the marks: cut there, the closing
/// one may be short.
func withoutPasteMarks(_ line: String) -> String {
    guard line.contains(opened) else { return line }
    let clean = unwrapPastes(line)
    let cut = clean.lastIndex(of: "<").flatMap { at -> String.Index? in
        let tail = String(clean[at...])
        return closed.hasPrefix(tail) || (tail.hasPrefix(closed) && !tail.contains(">")) ? at : nil
    }
    return String(clean[..<(cut ?? clean.endIndex)]).trimmingCharacters(in: .whitespacesAndNewlines)
}
