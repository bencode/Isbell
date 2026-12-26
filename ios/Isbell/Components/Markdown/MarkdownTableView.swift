// A table in Markdown, each column as wide as its words up to a width they wrap at; wider than the
// page, it scrolls sideways. Its cells are SwiftUI's Text: a UITextView for each is slow to open.

import SwiftUI

struct MarkdownTableView: View {
    let rows: [[AttributedString]]
    let style: MarkdownStyle
    let scale: CGFloat

    var body: some View {
        ScrollView(.horizontal) {
            Grid(horizontalSpacing: 0, verticalSpacing: 0) {
                ForEach(rows.indices, id: \.self) { row in
                    GridRow {
                        ForEach(rows[row].indices, id: \.self) { column in
                            UpTo(width: 240 * scale) { Text(set(rows[row][column])) }
                                .fontWeight(row == 0 ? .semibold : nil)
                                .padding(.horizontal, 9)
                                .padding(.vertical, 6)
                                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                                .background(row == 0 ? Palette.raised2 : .clear)
                                .border(Palette.line, width: 0.5)
                        }
                    }
                }
            }
            .border(Palette.line, width: 0.5)
            .font(.system(size: style.table * scale))
            .lineSpacing(style.table * 0.3 * scale)
            .textSelection(.enabled)
            // As tall as its rows need: offered a height, it would share that out among them.
            .fixedSize()
        }
        .scrollBounceBehavior(.basedOnSize, axes: .horizontal)
    }

    /// `text` with the looks SwiftUI does not give its code and links by itself.
    private func set(_ text: AttributedString) -> AttributedString {
        var text = text
        for run in text.runs {
            if run.inlinePresentationIntent?.contains(.code) == true {
                text[run.range].font = .system(size: style.table * style.inlineCode * scale, design: .monospaced)
                text[run.range].backgroundColor = Palette.raised2
            }
            if run.link != nil {
                text[run.range].foregroundColor = Palette.accent
                text[run.range].underlineStyle = .single
            }
        }
        return text
    }
}

/// As wide as what is in it, up to a width.
private nonisolated struct UpTo: Layout {
    let width: CGFloat

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        subviews.first?.sizeThatFits(ProposedViewSize(width: width, height: nil)) ?? .zero
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        subviews.first?.place(at: bounds.origin, proposal: ProposedViewSize(width: width, height: nil))
    }
}
