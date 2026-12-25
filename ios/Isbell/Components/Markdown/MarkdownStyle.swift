// The sizes Markdown is set in, in points at the system's usual text size, as the phone's web sets them:
// web/src/components/renderers/markdown/message.module.scss for the chat.

import UIKit

struct MarkdownStyle {
    struct Heading {
        let size: CGFloat
        let weight: UIFont.Weight
        let above: CGFloat
        let below: CGFloat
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
    let table: CGFloat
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
        inlineCode: 0.9, code: 12.5, codeLine: 20, table: 13, quoteBar: 2, quoteIndent: 14
    )

    func heading(_ level: Int) -> Heading { headings[min(level, headings.count) - 1] }
}
