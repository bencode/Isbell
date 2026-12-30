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
        /// On a line of its own; one in a line is among the words.
        case formula(Formula)
    }

    /// What stands before an item of a list.
    public enum Mark: Sendable, Equatable {
        case bullet
        case number(Int)
        case task(done: Bool)
    }

    public var kind: Kind
    /// Its words, or its code; empty for the rest.
    public var text = AttributedString()
    /// How many quotes it is in.
    public var quote = 0
    /// The lists it is in, the outermost first: the last number of each, for what is in it to line up, or
    /// nil where its items have none.
    public var lists: [Int?] = []
    /// For the first block of an item; one that is not words has a paragraph of the mark alone before it.
    public var mark: Mark?
}

/// `text` as Markdown, with its formulas; as it is written where it cannot be read as such.
public func markdown(_ text: String) -> AttributedString {
    let (taken, formulas) = takeFormulas(text)
    guard let read = try? AttributedString(markdown: taken) else { return AttributedString(text) }
    return putFormulas(formulas, in: read)
}

/// The blocks of `text`, read by `markdown`. HTML is left out: a block of it whole, its tags in a line. An
/// image with no words for it is U+FFFC where the caller shows `images`, else left out too.
public func markdownBlocks(_ text: AttributedString, images: Bool = false) -> [MarkdownBlock] {
    var blocks: [MarkdownBlock] = []
    /// The lists of each block, and the last number of each list that has them.
    var lists: [[Int]] = []
    var last: [Int: Int] = [:]
    var items: Set<Int> = []
    var table: Int?
    func add(_ block: MarkdownBlock, _ within: Within) {
        blocks.append(block)
        lists.append(within.filter { $0.kind == .unorderedList || $0.kind == .orderedList }.map(\.identity).reversed())
    }
    /// The mark of the item `within` is in, when nothing of it came before; those of the items around it,
    /// when it is the first of them too, are added alone.
    func newMark(_ within: Within) -> MarkdownBlock.Mark? {
        var mark: MarkdownBlock.Mark?
        var around: Within = []
        for i in within.indices.reversed() {
            guard case .listItem(let number) = within[i].kind, items.insert(within[i].identity).inserted else { continue }
            if let mark { add(MarkdownBlock(kind: .paragraph, quote: quotes(around), mark: mark), around) }
            around = Array(within[i...])
            // An item is in its list.
            if let list = around.dropFirst().first, list.kind == .orderedList {
                last[list.identity] = number
                mark = .number(number)
            } else {
                mark = .bullet
            }
        }
        return mark
    }
    for (intent, whole) in text.runs[\.presentationIntent] {
        let within = intent?.components ?? []
        if let cell = cellOf(within) {
            if table != cell.table {
                table = cell.table
                if let mark = newMark(within) { add(MarkdownBlock(kind: .paragraph, quote: quotes(within), mark: mark), within) }
                add(MarkdownBlock(kind: .table([]), quote: quotes(within)), within)
            }
            blocks[blocks.count - 1].put(words(text[whole], images: images), cell)
            continue
        }
        table = nil
        let kind = kindOf(within)
        for block in kind == .paragraph ? apart(text[whole]) : [MarkdownBlock(kind: kind, text: AttributedString(text[whole]))] {
            var block = block
            block.quote = quotes(within)
            switch block.kind {
            case .rule: block.text = AttributedString()
            case .formula: break
            case .code(let language):
                if block.text.characters.last == "\n" { block.text.characters.removeLast() }
                if language == "math" {
                    let latex = String(block.text.characters).trimmingCharacters(in: .whitespacesAndNewlines)
                    if latex.isEmpty { break }
                    block.kind = .formula(Formula(latex: latex, source: "```math\n\(latex)\n```", display: true))
                    block.text = AttributedString()
                }
            default:
                block.text = words(block.text, images: images)
                // Only HTML was there.
                if block.text.characters.isEmpty { continue }
            }
            if let mark = newMark(within) {
                switch block.kind {
                case .paragraph, .heading: block.mark = block.takeTask().map { .task(done: $0) } ?? mark
                default: add(MarkdownBlock(kind: .paragraph, quote: block.quote, mark: mark), within)
                }
            }
            add(block, within)
        }
    }
    for i in blocks.indices { blocks[i].lists = lists[i].map { last[$0] } }
    return blocks
}

/// `blocks` in runs of a few screens at most, for a long file to be laid out as it is read: cut before a
/// heading where one comes in time, and before each where a link goes to one. Words are selected within a run.
public func markdownSections(_ blocks: [MarkdownBlock]) -> [[MarkdownBlock]] {
    let jumps = blocks.contains(where: \.jumps)
    var sections: [[MarkdownBlock]] = []
    var length = 0
    for block in blocks {
        let heading = if case .heading = block.kind { true } else { false }
        if sections.isEmpty || length >= (heading ? (jumps ? 0 : 1500) : 4000) {
            sections.append([])
            length = 0
        }
        sections[sections.count - 1].append(block)
        // Counted for its room too: a short item takes a line.
        length += 20 + block.text.utf8.count
        if case .table(let rows) = block.kind { length += 40 * rows.count }
        if case .formula = block.kind { length += 100 }
    }
    return sections
}

extension MarkdownBlock {
    /// Whether a link in it goes to a heading of its own file.
    fileprivate var jumps: Bool {
        let cells = if case .table(let rows) = kind { Array(rows.joined()) } else { [text] }
        return cells.contains { $0.runs.contains { $0.link?.absoluteString.hasPrefix("#") == true } }
    }
}

/// The section that begins with the heading `id` names, as GitHub names headings: in small letters, without
/// its punctuation, a hyphen for each space, and numbered from the second of a name on.
public func sectionOf(_ id: String, in sections: [[MarkdownBlock]]) -> Int? {
    var seen: [String: Int] = [:]
    return sections.firstIndex { section in
        guard let first = section.first, case .heading = first.kind else { return false }
        let kept = String(first.text.characters).lowercased().filter { $0.isLetter || $0.isNumber || "-_ ".contains($0) }
        let name = kept.replacing(" ", with: "-")
        let nth = seen[name, default: 0]
        seen[name] = nth + 1
        return (nth == 0 ? name : "\(name)-\(nth)") == id.lowercased()
    }
}

private typealias Within = [PresentationIntent.IntentType]

private func quotes(_ within: Within) -> Int { within.count { $0.kind == .blockQuote } }

private func kindOf(_ within: Within) -> MarkdownBlock.Kind {
    for part in within {
        switch part.kind {
        case .header(let level): return .heading(level)
        case .thematicBreak: return .rule
        // The first word after a fence; what the system says where there is none.
        case .codeBlock(let info): return .code(language: info == "<none>" ? nil : info?.split(separator: " ").first.map(String.init))
        default: continue
        }
    }
    return .paragraph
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

/// The words of a paragraph, and the formulas on a line of their own between them.
private func apart(_ text: AttributedSubstring) -> [MarkdownBlock] {
    var blocks: [MarkdownBlock] = []
    var start = text.startIndex
    func addWords(to end: AttributedString.Index) {
        var words = text[start..<end]
        while words.characters.first?.isWhitespace == true { words = words[words.index(afterCharacter: words.startIndex)...] }
        while words.characters.last?.isWhitespace == true { words = words[..<words.index(beforeCharacter: words.endIndex)] }
        if !words.characters.isEmpty { blocks.append(MarkdownBlock(kind: .paragraph, text: AttributedString(words))) }
    }
    for (formula, range) in text.runs[FormulaAttribute.self] {
        guard let formula, formula.display else { continue }
        addWords(to: range.lowerBound)
        // The same one more than once, side by side.
        for _ in text[range].characters { blocks.append(MarkdownBlock(kind: .formula(formula))) }
        start = range.upperBound
    }
    if blocks.isEmpty { return [MarkdownBlock(kind: .paragraph, text: AttributedString(text))] }
    addWords(to: text.endIndex)
    return blocks
}

/// Words as they show: without HTML's tags, a break in a line kept in its paragraph.
private func words(_ text: some AttributedStringProtocol, images: Bool) -> AttributedString {
    var words = AttributedString()
    for run in text.runs {
        let intent = run.inlinePresentationIntent ?? []
        if !intent.isDisjoint(with: [.inlineHTML, .blockHTML]) { continue }
        var piece = AttributedString(text[run.range])
        // An image with no words for it, or the same one more than once.
        if !images, run.imageURL != nil, piece.characters.allSatisfy({ $0 == "\u{FFFC}" }) { continue }
        if intent.contains(.lineBreak) { piece.characters = .init("\u{2028}") }
        words += piece
    }
    return words
}

extension MarkdownBlock {
    /// The images among its words, by what they are written as.
    public var images: [URL] {
        guard case .table(let rows) = kind else { return text.runs.compactMap(\.imageURL) }
        return rows.joined().flatMap { $0.runs.compactMap(\.imageURL) }
    }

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
