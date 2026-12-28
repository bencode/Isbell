// The sizes Markdown is set in, in points at the system's usual text size, as the phone's web sets them:
// web/src/components/renderers/markdown/message.module.scss for the chat, markdown.module.scss beside it
// for a file, whose headings are smaller here: on a phone a line holds few of their words.

import SwiftUI
import UIKit

struct MarkdownStyle {
    struct Heading {
        let size: CGFloat
        let weight: UIFont.Weight
        let above: CGFloat
        let below: CGFloat
        /// From one of its lines to the next, to its size.
        var line: CGFloat = 1.45
    }

    /// What code is set on.
    struct Box {
        let ground: Color
        let radius: CGFloat
        /// Its language and a button to copy it, over it; and a line around it.
        let head: Bool
    }

    let size: CGFloat
    /// From one line to the next.
    let line: CGFloat
    /// From level 1 on; the last goes for those below it.
    let headings: [Heading]
    /// Under a paragraph, a list, a table, code or a quote.
    let gap: CGFloat
    let ruleGap: CGFloat
    /// How far in a list's words are, and the room between its items.
    let indent: CGFloat
    let itemGap: CGFloat
    /// Code in a line, to the words around it.
    let inlineCode: CGFloat
    let code: CGFloat
    let codeLine: CGFloat
    let codeBox: Box
    let table: CGFloat
    /// Lines around each cell of a table, and a ground to its head; else a line under each row.
    let tableGrid: Bool
    let quoteBar: CGFloat
    let quoteIndent: CGFloat

    static let chat = MarkdownStyle(
        size: 15, line: 25.5,
        headings: [
            Heading(size: 15.5, weight: .semibold, above: 16, below: 8),
            Heading(size: 15.5, weight: .semibold, above: 16, below: 8),
            Heading(size: 14.5, weight: .semibold, above: 16, below: 8),
        ],
        gap: 10, ruleGap: 14, indent: 20, itemGap: 3,
        inlineCode: 0.9, code: 12.5, codeLine: 20, codeBox: Box(ground: Palette.raised, radius: 8, head: true),
        table: 13, tableGrid: true, quoteBar: 2, quoteIndent: 14
    )

    static let file = MarkdownStyle(
        size: 15, line: 25.5,
        headings: [
            Heading(size: 20, weight: .semibold, above: 0, below: 11, line: 1.3),
            Heading(size: 17, weight: .semibold, above: 30, below: 11, line: 1.3),
            Heading(size: 15, weight: .semibold, above: 22, below: 8, line: 1.4),
        ],
        gap: 12, ruleGap: 30, indent: 24, itemGap: 8,
        inlineCode: 0.9, code: 13, codeLine: 21, codeBox: Box(ground: Palette.raised2, radius: 6, head: false),
        table: 13, tableGrid: false, quoteBar: 4, quoteIndent: 18
    )

    func heading(_ level: Int) -> Heading { headings[min(level, headings.count) - 1] }
}
