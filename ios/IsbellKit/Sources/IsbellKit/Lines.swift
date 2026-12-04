// The lines a path is written with, as an agent writes them after it (`a.ts:42`, `a.ts#L3-L9`), and
// as a link carries them to the file (`line=3-9`). As web/src/model/files/lines.ts.

import Foundation

/// Counted from 1, `from` <= `to`.
public struct Lines: Sendable, Hashable {
    public let from: Int
    public let to: Int

    /// The lines from `a` to `b` in either order; nil where either is not a line.
    public init?(_ a: Int, _ b: Int) {
        guard a > 0, b > 0 else { return nil }
        from = min(a, b)
        to = max(a, b)
    }

    /// The lines a link's `line` names: `42`, or `3-9`.
    public init?(param: String?) {
        guard let param, let match = param.wholeMatch(of: #/(\d+)(?:-(\d+))?/#.asciiOnlyDigits()),
              let a = Int(match.output.1) else { return nil }
        self.init(a, match.output.2.flatMap { Int($0) } ?? a)
    }

    /// The lines as a link writes them.
    public var param: String { from == to ? "\(from)" : "\(from)-\(to)" }
}

/// A line, or a range of lines, after a path: `:12`, `:12:3`, or as GitHub writes it, `#L12-L20`;
/// its first line and its last, a column, if any, left out.
nonisolated(unsafe) let lineSuffix =
    #/(?::(\d+)(?::\d+)?|#L(\d+)(?:C\d+)?(?:-L?(\d+)(?:C\d+)?)?)$/#.asciiOnlyDigits()

/// The lines written at the end of `text`, if any.
func linesAfter(_ text: some StringProtocol) -> Lines? {
    guard let match = String(text).firstMatch(of: lineSuffix),
          let from = (match.output.1 ?? match.output.2).flatMap({ Int($0) }) else { return nil }
    return Lines(from, match.output.3.flatMap { Int($0) } ?? from)
}
