// A session's record, read in parts: the end of the file first, more before it as asked, and what
// is added while the agent works. As the reading part of web/src/core/chat-log.ts.

import Foundation

/// The most read at a time of the part before what is read.
public let partSize = 1 << 20
/// The end of the file, read first and shown at once, as a slow line takes long over more.
private let firstPart = 128 << 10
/// Then more before it, until it holds this many turns or this much.
private let firstTurns = 3
private let fillMax = 1 << 20
/// How far back it is read while there is nothing to show yet, as in the midst of a picture.
private let firstMax = 8 << 20
/// A gateway too old to read part of a file reads it whole, up to this.
private let wholeMax = 4 << 20

/// A record's lines from byte `start` to `end` of the file.
public struct RecordPart: Sendable, Equatable {
    public var lines: [JSON]
    public var start: Int
    public var end: Int
    /// The cut line before `start`, joined with the part before it once that is read.
    public var head: Data?
    /// The gateway reads files only whole: each read reads all of it again.
    public var whole: Bool
}

/// The end of the file, given to `show` as soon as there is something to show, and again with more
/// before it until it holds a few turns; `more`: there is more to come, unless `show` answers false.
/// False when it is too large to read.
@MainActor
public func readLast(_ open: Opener, mid: String, path: String, kind: String,
                     show: (_ part: RecordPart, _ more: Bool) -> Bool) async throws(CallError) -> Bool
{
    let got = try await readFile(open, mid: mid, path: path, limit: wholeMax, range: FileRange(tail: firstPart))
    guard let bytes = got.bytes else { return false }
    let start = got.offset ?? 0
    let (lines, head) = splitLines(bytes, atStart: start == 0)
    var part = RecordPart(lines: lines, start: start, end: endOf(bytes, from: start), head: head, whole: got.offset == nil)
    while true {
        let had = start + bytes.count - part.start
        let turns = turnsOf(kind: kind, lines: part.lines)
        // Read whole: those whose question is read.
        let whole = turns.filter { $0.you != nil }.count
        let more = part.start > 0 && whole < firstTurns && had < (turns.isEmpty ? firstMax : fillMax)
        if !turns.isEmpty || !more {
            guard show(part, more), more else { return true }
        }
        part = try await readBefore(open, mid: mid, path: path, part, size: min(had, partSize))
    }
}

/// The part before what is read, `size` of it, its cut line joined to the part read before.
@MainActor
public func readBefore(_ open: Opener, mid: String, path: String, _ part: RecordPart,
                       size: Int = partSize) async throws(CallError) -> RecordPart
{
    let offset = max(0, part.start - size)
    let range = FileRange(offset: offset, want: part.start - offset)
    let got = try await readFile(open, mid: mid, path: path, limit: size, range: range)
    guard let read = got.bytes else { return part }
    let bytes = read + (part.head ?? Data())
    let (lines, head) = splitLines(bytes, atStart: offset == 0)
    // No line ended in what was read: where the last one does is known only now.
    let end = part.end > part.start ? part.end : endOf(bytes, from: offset)
    return RecordPart(lines: lines + part.lines, start: offset, end: end, head: head, whole: part.whole)
}

/// What was added since; nil when it is to be read from the end again: the file was written anew,
/// or the gateway reads files only whole.
@MainActor
public func readAfter(_ open: Opener, mid: String, path: String, _ part: RecordPart) async throws(CallError) -> RecordPart? {
    if part.whole { return nil }
    let got = try await readFile(open, mid: mid, path: path, limit: firstMax, range: FileRange(offset: part.end))
    guard got.size >= part.end, let bytes = got.bytes else { return nil }
    let end = endOf(bytes, from: part.end)
    if end == part.end { return part }
    var next = part
    next.lines += splitLines(bytes.prefix(end - part.end), atStart: true).lines
    next.end = end
    return next
}
