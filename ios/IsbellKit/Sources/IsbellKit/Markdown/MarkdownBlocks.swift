// Markdown read into its blocks, one after another, each knowing the quotes and lists it is in: the
// system's parser, with what it leaves to the reader settled as GitHub shows it.

import Foundation

public struct MarkdownBlock: Sendable, Equatable {
    public enum Kind: Sendable, Equatable {
        case paragraph
        case heading(Int)
        case rule
        case code(language: String?)
        /// Its rows, the head first, each with a cell for every column.
        case table([[AttributedString]])
    }

    /// What stands before an item of a list; `last`, the last number of its list, for them to line up.
    public enum Mark: Sendable, Equatable {
        case bullet
        case number(Int, last: Int)
        case task(done: Bool)
    }

    public var kind: Kind
    /// Its words, or its code; empty for a rule and a table.
    public var text = AttributedString()
    /// How many quotes it is in.
    public var quote = 0
    /// How many lists it is in.
    public var indent = 0
    /// For the first block of an item.
    public var mark: Mark?
}

/// `text` as Markdown; as it is written where it cannot be read as such.
public func markdown(_ text: String) -> AttributedString {
    (try? AttributedString(markdown: text)) ?? AttributedString(text)
}

/// The blocks of `text`, read by `markdown`. HTML is left out, the words between its tags kept.
public func markdownBlocks(_ text: AttributedString) -> [MarkdownBlock] {
    var blocks: [MarkdownBlock] = []
    /// The list of each block with a number, and the last number of each list.
    var lists: [Int: Int] = [:]
    var last: [Int: Int] = [:]
    var items: Set<Int> = []
    var table: Int?
    for (intent, range) in text.runs[\.presentationIntent] {
        let within = intent?.components ?? []
        if let cell = cellOf(within) {
            if table != cell.table {
                table = cell.table
                blocks.append(MarkdownBlock(kind: .table([]), quote: quotes(within), indent: indents(within)))
            }
            blocks[blocks.count - 1].put(words(text[range]), cell)
            continue
        }
        table = nil
        var block = MarkdownBlock(kind: kindOf(within), quote: quotes(within), indent: indents(within))
        switch block.kind {
        case .rule: break
        case .code:
            block.text = AttributedString(text[range])
            if block.text.characters.last == "\n" { block.text.characters.removeLast() }
        default:
            block.text = words(text[range])
            // Only HTML was there.
            if block.text.characters.isEmpty { continue }
        }
        if let (id, item) = itemOf(within), items.insert(id).inserted {
            if let task = block.takeTask() {
                block.mark = .task(done: task)
            } else if let list = item.list {
                block.mark = .number(item.number, last: item.number)
                lists[blocks.count] = list
                last[list] = item.number
            } else {
                block.mark = .bullet
            }
        }
        blocks.append(block)
    }
    for (i, list) in lists {
        if case .number(let n, _) = blocks[i].mark { blocks[i].mark = .number(n, last: last[list] ?? n) }
    }
    return blocks
}

private typealias Within = [PresentationIntent.IntentType]

private func quotes(_ within: Within) -> Int { within.count { $0.kind == .blockQuote } }

private func indents(_ within: Within) -> Int {
    within.count { $0.kind == .unorderedList || $0.kind == .orderedList }
}

private func kindOf(_ within: Within) -> MarkdownBlock.Kind {
    for part in within {
        switch part.kind {
        case .header(let level): return .heading(level)
        case .thematicBreak: return .rule
        // What the system says where a fence names no language.
        case .codeBlock(let language): return .code(language: language == "<none>" ? nil : language)
        default: continue
        }
    }
    return .paragraph
}

/// The innermost item it is in, by its identity; `list`, the list's, where its items are numbered.
private func itemOf(_ within: Within) -> (id: Int, item: (number: Int, list: Int?))? {
    for (i, part) in within.enumerated() {
        guard case .listItem(let number) = part.kind else { continue }
        let list = within[(i + 1)...].first { $0.kind == .orderedList || $0.kind == .unorderedList }
        return (part.identity, (number, list?.kind == .orderedList ? list?.identity : nil))
    }
    return nil
}

private struct Cell {
    var table: Int
    var columns: Int
    var row: Int
    var column: Int
}

private func cellOf(_ within: Within) -> Cell? {
    var cell = Cell(table: 0, columns: 0, row: 0, column: 0)
    for part in within {
        switch part.kind {
        case .tableCell(let column): cell.column = column
        case .tableRow(let row): cell.row = row
        case .table(let columns):
            cell.table = part.identity
            cell.columns = columns.count
            return cell
        default: continue
        }
    }
    return nil
}

/// Words as they show: without HTML's tags, a break in a line kept in its paragraph.
private func words(_ text: AttributedSubstring) -> AttributedString {
    var words = AttributedString()
    for run in text.runs {
        let intent = run.inlinePresentationIntent ?? []
        if !intent.isDisjoint(with: [.inlineHTML, .blockHTML]) { continue }
        var piece = AttributedString(text[run.range])
        // An image with no words for it.
        if run.imageURL != nil, piece.characters.elementsEqual("\u{FFFC}") { continue }
        if intent.contains(.lineBreak) { piece.characters = .init("\u{2028}") }
        words += piece
    }
    return words
}

extension MarkdownBlock {
    /// Takes `[x] ` or `[ ] ` off its start, saying whether it is done.
    fileprivate mutating func takeTask() -> Bool? {
        guard kind == .paragraph else { return nil }
        let head = String(text.characters.prefix(4))
        guard let done = ["[ ] ": false, "[x] ": true, "[X] ": true][head] else { return nil }
        text.characters.removeFirst(4)
        return done
    }

    /// Puts a cell in its place; the system leaves out the empty ones.
    fileprivate mutating func put(_ words: AttributedString, _ cell: Cell) {
        guard case .table(var rows) = kind, cell.column < cell.columns else { return }
        while rows.count <= cell.row { rows.append(Array(repeating: AttributedString(), count: cell.columns)) }
        rows[cell.row][cell.column] = words
        kind = .table(rows)
    }
}
