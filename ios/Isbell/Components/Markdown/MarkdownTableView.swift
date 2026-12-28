// A table in Markdown, each column as wide as its words up to a width they wrap at; wider than the
// page, it scrolls sideways. Its cells are SwiftUI's Text: a UITextView for each is slow to open.

import IsbellKit
import SwiftUI

struct MarkdownTableView: View {
    let rows: [[AttributedString]]
    let style: MarkdownStyle
    let scale: CGFloat
    var images: [URL: UIImage] = [:]

    var body: some View {
        ScrollView(.horizontal) {
            Grid(horizontalSpacing: 0, verticalSpacing: 0) {
                ForEach(rows.indices, id: \.self) { row in
                    GridRow {
                        ForEach(rows[row].indices, id: \.self) { column in
                            UpTo(width: 240 * scale) { words(rows[row][column]) }
                                .fontWeight(row == 0 ? .semibold : nil)
                                .padding(.leading, style.tableGrid || column > 0 ? 9 : 0)
                                .padding(.trailing, 9)
                                .padding(.vertical, 6)
                                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                                .background(style.tableGrid && row == 0 ? Palette.raised2 : .clear)
                                .border(style.tableGrid ? Palette.line : .clear, width: 0.5)
                                .overlay(alignment: .bottom) {
                                    if !style.tableGrid, row < rows.count - 1 {
                                        Rectangle().fill(row == 0 ? Palette.lineStrong : Palette.line).frame(height: 1)
                                    }
                                }
                        }
                    }
                }
            }
            .border(style.tableGrid ? Palette.line : .clear, width: 0.5)
            .font(.system(size: style.table * scale))
            .lineSpacing(style.table * 0.3 * scale)
            .textSelection(.enabled)
            // As tall as its rows need: offered a height, it would share that out among them.
            .fixedSize()
        }
        .scrollBounceBehavior(.basedOnSize, axes: .horizontal)
    }

    /// The words of a cell, with its formulas and those of its images that are there.
    private func words(_ text: AttributedString) -> Text {
        guard text.runs.contains(where: { $0.imageURL != nil || $0[FormulaAttribute.self] != nil }) else { return Text(set(text)) }
        var words = Text(verbatim: "")
        for run in text.runs {
            var piece = AttributedString(text[run.range])
            if let url = run.imageURL {
                let written = writtenFor(image: String(piece.characters))
                if let image = images[url] {
                    let picture = Text(Image(uiImage: narrowed(image))).accessibilityLabel(Text(verbatim: written.words))
                    for _ in 0..<written.count { words = Text("\(words)\(picture)") }
                    continue
                }
                piece.characters = .init(written.words)
            }
            if let formula = run[FormulaAttribute.self] {
                let count = piece.characters.count
                if let drawn = formulaImage(formula, size: style.table * scale) {
                    // Shrunk to a column's width, it goes as much less below the line.
                    let image = narrowed(drawn.image)
                    let below = drawn.descent * image.size.width / drawn.image.size.width
                    let picture = Text(Image(uiImage: image)).baselineOffset(-below).accessibilityLabel(Text(verbatim: formula.source))
                    for _ in 0..<count { words = Text("\(words)\(picture)") }
                    continue
                }
                piece.characters = .init(String(repeating: formula.source, count: count))
            }
            words = Text("\(words)\(Text(set(piece)))")
        }
        return words
    }

    /// `image` no wider than a column may be: more of its pixels go to a point.
    private func narrowed(_ image: UIImage) -> UIImage {
        let most = 240 * scale
        guard image.size.width > most, let pixels = image.cgImage else { return image }
        return UIImage(cgImage: pixels, scale: image.scale * image.size.width / most, orientation: image.imageOrientation)
            .withRenderingMode(image.renderingMode)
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
