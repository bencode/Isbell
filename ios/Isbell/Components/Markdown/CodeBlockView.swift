// Code in Markdown: its lines, which scroll sideways rather than wrap, colored a moment after they show;
// in some styles its language and a button to copy it over them.

import SwiftUI
import UIKit

struct CodeBlockView: View {
    let code: String
    let language: String?
    let style: MarkdownStyle
    let scale: CGFloat
    @State private var marks: CodeMarks?
    @State private var copied = false

    var body: some View {
        VStack(spacing: 0) {
            if style.codeBox.head {
                head
                Rectangle().fill(Palette.line).frame(height: 1)
            }
            ScrollView(.horizontal) {
                WordsView(text: text, wraps: false)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 10)
            }
            .scrollBounceBehavior(.basedOnSize, axes: .horizontal)
        }
        .background(style.codeBox.ground)
        .clipShape(.rect(cornerRadius: style.codeBox.radius))
        .overlay {
            if style.codeBox.head { RoundedRectangle(cornerRadius: style.codeBox.radius).strokeBorder(Palette.line, lineWidth: 1) }
        }
        .task(id: code) {
            if let language { marks = await CodeColors.shared.marks(code, language: language) }
        }
        .task(id: copied) {
            guard copied, (try? await Task.sleep(for: .seconds(2))) != nil else { return }
            copied = false
        }
    }

    private var head: some View {
        HStack {
            Text(verbatim: language ?? "").monospaced()
            Spacer()
            Button {
                UIPasteboard.general.string = code
                copied = true
            } label: {
                Label(copied ? "Copied" : "Copy", systemImage: copied ? "checkmark" : "square.on.square")
                    .padding(.vertical, 6 * scale)
                    .contentShape(.rect)
            }
            .buttonStyle(.plain)
        }
        .font(.system(size: 11.5 * scale))
        .foregroundStyle(.secondary)
        .padding(.horizontal, 12)
    }

    /// Its colors change nothing of its size, so it keeps its height as they come.
    private var text: NSAttributedString {
        let font = UIFont.monospacedSystemFont(ofSize: style.code * scale, weight: .regular)
        let look = NSMutableParagraphStyle()
        look.lineSpacing = max(0, style.codeLine * scale - font.lineHeight)
        let text = NSMutableAttributedString(string: code, attributes: [
            .font: font, .foregroundColor: UIColor.label, .paragraphStyle: look,
        ])
        // Of the code before it changed, until its own come.
        if let marks, marks.code == code {
            for mark in marks.marks { text.addAttribute(.foregroundColor, value: colorOf(mark.kind), range: mark.range) }
        }
        return text
    }
}

private func colorOf(_ kind: CodeMarks.Kind) -> UIColor {
    switch kind {
    case .keyword: UIColor(Palette.accent)
    case .string: UIColor(Palette.ok)
    case .value: UIColor(Palette.warn)
    case .title: UIColor(Palette.codeTitle)
    case .comment: .secondaryLabel
    case .deletion: UIColor(Palette.danger)
    }
}
