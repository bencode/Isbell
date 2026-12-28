// Markdown as it is meant to look, in the chat and where a file is read, each in its own style.

import IsbellKit
import SwiftUI

struct MarkdownView: View {
    let blocks: [MarkdownBlock]
    let style: MarkdownStyle
    /// What stands right before them, where they are a part of a text: the room to it goes over them.
    var after: MarkdownBlock?
    /// Those of its images that are there to show, by what they are written as; the rest show their words.
    var images: [URL: UIImage] = [:]
    /// The sizes are the web's; they grow with the system's.
    @ScaledMetric(relativeTo: .body) private var scale = 1.0

    var body: some View {
        let parts = markdownParts(blocks, after: after, style: style, scale: scale, images: images)
        VStack(alignment: .leading, spacing: 0) {
            // Blocks are only added at the end as a reply is written, so a part keeps its place.
            ForEach(parts.indices, id: \.self) { i in
                let part = parts[i]
                // The bars of a quote go on through the room between two parts of it.
                let joined = part.quote > 0 && (i > 0 ? parts[i - 1].quote : after?.quote) == part.quote
                show(part)
                    .padding(.top, joined ? part.above : 0)
                    .padding(.leading, part.indent + CGFloat(part.quote) * style.quoteIndent)
                    .overlay(alignment: .leading) { bars(part.quote) }
                    .padding(.top, joined ? 0 : part.above)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    @ViewBuilder private func show(_ part: MarkdownPart) -> some View {
        switch part.content {
        case .words(let text): WordsView(text: text)
        case .code(let code, let language): CodeBlockView(code: code, language: language, style: style, scale: scale)
        case .table(let rows): MarkdownTableView(rows: rows, style: style, scale: scale, images: images)
        case .formula(let formula):
            FormulaView(formula: formula, size: style.size * scale, color: part.quote > 0 ? .secondary : .primary)
        case .rule: Rectangle().fill(Palette.line).frame(height: 1)
        }
    }

    private func bars(_ quotes: Int) -> some View {
        HStack(spacing: style.quoteIndent - style.quoteBar) {
            ForEach(0..<quotes, id: \.self) { _ in
                Rectangle().fill(Palette.lineStrong).frame(width: style.quoteBar)
            }
        }
    }
}
