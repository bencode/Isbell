// Markdown's blocks made ready to show: paragraphs, headings and lists that follow one another become
// one text, for a selection to go across them; code, tables and rules stand on their own.

import IsbellKit
import SwiftUI
import UIKit

/// What shows as one view, `above` it the room to the one before.
struct MarkdownPart {
    enum Content {
        case words(NSAttributedString)
        case code(String, language: String?)
        case table([[AttributedString]])
        case rule
    }

    var content: Content
    var above: CGFloat
    /// How many quotes it is in, and how far in the lists around it are; words set their own.
    var quote: Int
    var indent: CGFloat
}

extension NSAttributedString.Key {
    /// What is copied for what stands here: a picture, or an item's mark.
    static let copied = NSAttributedString.Key("dev.fmap.isbell.copied")
}

/// `scale`: how much larger than usual the system's text is set.
func markdownParts(_ blocks: [MarkdownBlock], style: MarkdownStyle, scale: CGFloat) -> [MarkdownPart] {
    let setter = Setter(style: style, scale: scale)
    var parts: [MarkdownPart] = []
    var before: MarkdownBlock?
    for block in blocks {
        let above = before.map { setter.room($0, block) } ?? 0
        let content: MarkdownPart.Content
        switch block.kind {
        case .rule: content = .rule
        case .code(let language): content = .code(String(block.text.characters), language: language)
        case .table(let rows): content = .table(rows)
        case .paragraph, .heading:
            if let last = parts.last, last.quote == block.quote, case .words(let words) = last.content {
                parts[parts.count - 1].content = .words(setter.join(words, setter.paragraph(block), above: above))
                before = block
                continue
            }
            content = .words(setter.paragraph(block))
        }
        let own = if case .words = content { true } else { false }
        let after = if case .words = parts.last?.content { true } else { false }
        // Between lines the web leaves half of the room over words and half under; a text view, none at its ends.
        let ends = CGFloat((own ? 1 : 0) + (after ? 1 : 0)) * setter.leading / 2
        parts.append(MarkdownPart(content: content, above: parts.isEmpty ? 0 : above + ends, quote: block.quote,
                                  indent: own ? 0 : CGFloat(block.indent) * style.indent * scale))
        before = block
    }
    return parts
}

/// Sets words in a style at a size.
private struct Setter {
    let style: MarkdownStyle
    let scale: CGFloat

    /// The room between two lines of a paragraph.
    var leading: CGFloat { max(0, style.line * scale - UIFont.systemFont(ofSize: style.size * scale).lineHeight) }

    /// The room between two blocks: the larger of what the one asks for under it and the other above.
    func room(_ upper: MarkdownBlock, _ lower: MarkdownBlock) -> CGFloat {
        // An item after another, or after the words its list is in.
        if lower.mark != nil, upper.indent > 0, upper.quote == lower.quote { return style.itemGap * scale }
        let under = switch upper.kind {
        case .heading(let level): style.heading(level).below
        case .rule: style.ruleGap
        default: style.gap
        }
        let over: CGFloat = switch lower.kind {
        case .heading(let level): style.heading(level).above
        case .rule: style.ruleGap
        default: 0
        }
        return max(under, over) * scale
    }

    func paragraph(_ block: MarkdownBlock) -> NSAttributedString {
        var size = style.size * scale
        var weight = UIFont.Weight.regular
        var leading = leading
        let look = NSMutableParagraphStyle()
        if case .heading(let level) = block.kind {
            let heading = style.heading(level)
            size = heading.size * scale
            weight = heading.weight
            leading = max(0, size * 1.45 - UIFont.systemFont(ofSize: size).lineHeight)
        }
        look.lineSpacing = leading
        let color: UIColor = block.quote > 0 ? .secondaryLabel : .label
        let text = NSMutableAttributedString()
        if block.indent > 0 {
            let left = CGFloat(block.indent - 1) * style.indent * scale
            var room = style.indent * scale
            if let mark = block.mark {
                let (sign, copied, width) = signOf(mark, size: size, color: color)
                room = max(room, width + 6 * scale)
                text.append(NSAttributedString(string: "\t"))
                text.append(sign)
                text.append(NSAttributedString(string: "\t"))
                let deep = String(repeating: "   ", count: block.indent - 1)
                text.addAttribute(.copied, value: deep + copied, range: NSRange(location: 0, length: text.length))
                // A number ends where the others of its list do; a dot or a box, the same room before the words.
                look.tabStops = [NSTextTab(textAlignment: .right, location: left + room - 6 * scale),
                                 NSTextTab(textAlignment: .left, location: left + room)]
                look.firstLineHeadIndent = left
            } else {
                look.firstLineHeadIndent = left + room
            }
            look.headIndent = left + room
        }
        text.append(words(block.text, size: size, weight: weight, color: color))
        text.addAttribute(.paragraphStyle, value: look, range: NSRange(location: 0, length: text.length))
        if case .heading(let level) = block.kind {
            text.addAttribute(.accessibilityTextHeadingLevel, value: level, range: NSRange(location: 0, length: text.length))
        }
        return text
    }

    /// `next` as a paragraph after those of `words`, `above` it as much room.
    func join(_ words: NSAttributedString, _ next: NSAttributedString, above: CGFloat) -> NSAttributedString {
        let joined = NSMutableAttributedString(attributedString: words)
        var last = NSRange()
        let looks = joined.attributes(at: joined.length - 1, effectiveRange: nil)
        _ = joined.attribute(.paragraphStyle, at: joined.length - 1, longestEffectiveRange: &last,
                             in: NSRange(location: 0, length: joined.length))
        joined.append(NSAttributedString(string: "\n", attributes: looks.filter { $0.key == .font }))
        if let look = (looks[.paragraphStyle] as? NSParagraphStyle)?.mutableCopy() as? NSMutableParagraphStyle {
            look.paragraphSpacing = above
            last.length = joined.length - last.location
            joined.addAttribute(.paragraphStyle, value: look, range: last)
        }
        joined.append(next)
        return joined
    }

    private func words(_ text: AttributedString, size: CGFloat, weight: UIFont.Weight, color: UIColor) -> NSAttributedString {
        let words = NSMutableAttributedString()
        for run in text.runs {
            let intent = run.inlinePresentationIntent ?? []
            let bold = intent.contains(.stronglyEmphasized) ? max(weight.rawValue, UIFont.Weight.semibold.rawValue) : weight.rawValue
            var font = intent.contains(.code)
                ? UIFont.monospacedSystemFont(ofSize: size * style.inlineCode, weight: .init(bold))
                : UIFont.systemFont(ofSize: size, weight: .init(bold))
            if intent.contains(.emphasized), let slanted = font.fontDescriptor.withSymbolicTraits(font.fontDescriptor.symbolicTraits.union(.traitItalic)) {
                font = UIFont(descriptor: slanted, size: 0)
            }
            var looks: [NSAttributedString.Key: Any] = [.font: font, .foregroundColor: color]
            if intent.contains(.code) { looks[.backgroundColor] = UIColor(Palette.raised2) }
            if intent.contains(.strikethrough) { looks[.strikethroughStyle] = NSUnderlineStyle.single.rawValue }
            if let link = run.link { looks[.link] = link }
            words.append(NSAttributedString(string: String(text[run.range].characters), attributes: looks))
        }
        return words
    }

    /// An item's mark as it shows, as it is copied, and how wide the widest of its list is.
    private func signOf(_ mark: MarkdownBlock.Mark, size: CGFloat, color: UIColor) -> (NSAttributedString, String, CGFloat) {
        let font = UIFont.monospacedDigitSystemFont(ofSize: size, weight: .regular)
        switch mark {
        case .bullet:
            let sign = NSAttributedString(string: "•", attributes: [.font: font, .foregroundColor: color])
            return (sign, "- ", sign.size().width)
        case .number(let n, let last):
            let looks: [NSAttributedString.Key: Any] = [.font: font, .foregroundColor: color]
            let widest = NSAttributedString(string: "\(last).", attributes: looks).size().width
            return (NSAttributedString(string: "\(n).", attributes: looks), "\(n). ", widest)
        case .task(let done):
            let box = NSTextAttachment()
            box.image = UIImage(systemName: done ? "checkmark.square.fill" : "square")?
                .withTintColor(UIColor(done ? Palette.accent : Palette.lineStrong), renderingMode: .alwaysOriginal)
            box.accessibilityLabel = done ? String(localized: "Done") : String(localized: "To do")
            let side = size * 0.95
            box.bounds = CGRect(x: 0, y: -size * 0.13, width: side, height: side)
            let sign = NSMutableAttributedString(attachment: box)
            sign.addAttribute(.font, value: font, range: NSRange(location: 0, length: sign.length))
            return (sign, done ? "[x] " : "[ ] ", side)
        }
    }
}
