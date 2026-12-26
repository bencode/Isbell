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
        case formula(Formula)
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

/// `after`: the block before the first, if any. `scale`: how much larger than usual the system's text is set.
func markdownParts(_ blocks: [MarkdownBlock], after: MarkdownBlock?, style: MarkdownStyle, scale: CGFloat,
                   images: [URL: UIImage]) -> [MarkdownPart] {
    let setter = Setter(style: style, scale: scale, images: images)
    var parts: [MarkdownPart] = []
    var before = after
    for block in blocks {
        let above = before.map { setter.room($0, block) } ?? 0
        let content: MarkdownPart.Content
        switch block.kind {
        case .rule: content = .rule
        case .code(let language): content = .code(String(block.text.characters), language: language)
        case .table(let rows): content = .table(rows)
        case .formula(let formula): content = .formula(formula)
        case .paragraph, .heading:
            let paragraph = setter.paragraph(block)
            // An image that is not there, with no words for it.
            if paragraph.length == 0 { continue }
            if let last = parts.last, last.quote == block.quote, case .words(let words) = last.content {
                parts[parts.count - 1].content = .words(setter.join(words, paragraph, above: above))
                before = block
                continue
            }
            content = .words(paragraph)
        }
        let own = if case .words = content { true } else { false }
        let last = switch before?.kind {
        case .paragraph, .heading: true
        default: false
        }
        // Between lines the web leaves half of the room over words and half under; a text view, none at its ends.
        let ends = CGFloat((own ? 1 : 0) + (last ? 1 : 0)) * setter.leading / 2
        parts.append(MarkdownPart(content: content, above: before == nil ? 0 : above + ends, quote: block.quote,
                                  indent: own ? 0 : setter.indents(block).words))
        before = block
    }
    return parts
}

/// What is written for an image, and how many it is: with no words for it, U+FFFC stands for each of the
/// same in a row.
func writtenFor(image said: String) -> (words: String, count: Int) {
    said.allSatisfy { $0 == "\u{FFFC}" } ? ("", said.count) : (said, 1)
}

/// Between an item's mark and its words.
private let markGap: CGFloat = 6

/// A task's box, equal to another that shows the same: made anew, its text is still the one shown.
private nonisolated final class Box: NSTextAttachment {
    private let done: Bool

    init(done: Bool) {
        self.done = done
        super.init(data: nil, ofType: nil)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("not from a coder") }

    override func isEqual(_ object: Any?) -> Bool {
        guard let other = object as? Box else { return false }
        return other.done == done && other.bounds == bounds
    }

    override var hash: Int { done.hashValue }
}

/// An image or a formula among words, as wide as it is or as a line is; equal, as a box is, to another of the same, but
/// not to the one right before it: the system takes two that are equal, side by side, for one.
private nonisolated final class Picture: NSTextAttachment {
    private let picture: UIImage
    /// Where it is in its paragraph.
    private let place: Int
    /// How far it goes below the line the words stand on.
    private let descent: CGFloat

    init(_ picture: UIImage, place: Int, descent: CGFloat = 0) {
        self.picture = picture
        self.place = place
        self.descent = descent
        super.init(data: nil, ofType: nil)
        image = picture
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("not from a coder") }

    override func attachmentBounds(for attributes: [NSAttributedString.Key: Any], location: any NSTextLocation,
                                   textContainer: NSTextContainer?, proposedLineFragment: CGRect,
                                   position: CGPoint) -> CGRect {
        let size = picture.size
        let width = min(size.width, proposedLineFragment.width)
        let shrunk = size.width > 0 ? width / size.width : 0
        return CGRect(x: 0, y: -descent * shrunk, width: width, height: size.height * shrunk)
    }

    override func isEqual(_ object: Any?) -> Bool {
        guard let other = object as? Picture else { return false }
        return other.picture === picture && other.place == place
    }

    override var hash: Int { ObjectIdentifier(picture).hashValue }
}

/// Sets words in a style at a size.
private struct Setter {
    let style: MarkdownStyle
    let scale: CGFloat
    let images: [URL: UIImage]

    /// The room between two lines of a paragraph.
    var leading: CGFloat { max(0, style.line * scale - UIFont.systemFont(ofSize: style.size * scale).lineHeight) }

    /// The room between two blocks: the larger of what the one asks for under it and the other above.
    func room(_ upper: MarkdownBlock, _ lower: MarkdownBlock) -> CGFloat {
        // An item after another of a line, or after the words its list is in; or what a mark alone is before.
        if upper.mark != nil, upper.quote == lower.quote, lower.mark != nil || upper.text.characters.isEmpty { return style.itemGap * scale }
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

    /// How far in the marks and the words of the innermost list around `block` are, each list as wide as
    /// its widest number asks for.
    func indents(_ block: MarkdownBlock) -> (marks: CGFloat, words: CGFloat) {
        block.lists.reduce((0, 0)) { at, last in
            let number = last.map { NSAttributedString(string: "\($0).", attributes: [.font: markFont(style.size * scale)]).size().width }
            return (at.words, at.words + max(style.indent * scale, (number ?? 0) + markGap * scale))
        }
    }

    private func markFont(_ size: CGFloat) -> UIFont { .monospacedDigitSystemFont(ofSize: size, weight: .regular) }

    func paragraph(_ block: MarkdownBlock) -> NSAttributedString {
        var size = style.size * scale
        var weight = UIFont.Weight.regular
        var leading = leading
        let look = NSMutableParagraphStyle()
        if case .heading(let level) = block.kind {
            let heading = style.heading(level)
            size = heading.size * scale
            weight = heading.weight
            leading = max(0, size * heading.line - UIFont.systemFont(ofSize: size).lineHeight)
        }
        look.lineSpacing = leading
        let color: UIColor = block.quote > 0 ? .secondaryLabel : .label
        let text = NSMutableAttributedString()
        if !block.lists.isEmpty {
            let (left, right) = indents(block)
            if let mark = block.mark {
                let (sign, copied) = signOf(mark, size: size, color: color)
                text.append(NSAttributedString(string: "\t"))
                text.append(sign)
                text.append(NSAttributedString(string: "\t"))
                let deep = String(repeating: "   ", count: block.lists.count - 1)
                text.addAttribute(.copied, value: deep + copied, range: NSRange(location: 0, length: text.length))
                // A number ends where the others of its list do; a dot or a box, the same room before the words.
                look.tabStops = [NSTextTab(textAlignment: .right, location: right - markGap * scale),
                                 NSTextTab(textAlignment: .left, location: right)]
                look.firstLineHeadIndent = left
            } else {
                look.firstLineHeadIndent = right
            }
            look.headIndent = right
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
            var said = String(text[run.range].characters)
            if let url = run.imageURL {
                let written = writtenFor(image: said)
                said = written.words
                if let image = images[url] {
                    looks[.copied] = said
                    looks[.backgroundColor] = nil
                    for _ in 0..<written.count { words.append(set(Picture(image, place: words.length), said: said, looks)) }
                    continue
                }
            }
            if let formula = run[FormulaAttribute.self] {
                // The same one more than once, side by side, is one run.
                let count = said.count
                said = String(repeating: formula.source, count: count)
                if let drawn = formulaImage(formula, size: size) {
                    looks[.copied] = said
                    for _ in 0..<count {
                        words.append(set(Picture(drawn.image, place: words.length, descent: drawn.descent), said: formula.source, looks))
                    }
                    continue
                }
            }
            words.append(NSAttributedString(string: said, attributes: looks))
        }
        return words
    }

    private func set(_ picture: Picture, said: String, _ looks: [NSAttributedString.Key: Any]) -> NSAttributedString {
        picture.accessibilityLabel = said
        let sign = NSMutableAttributedString(attachment: picture)
        sign.addAttributes(looks, range: NSRange(location: 0, length: sign.length))
        return sign
    }

    /// An item's mark as it shows, and as it is copied.
    private func signOf(_ mark: MarkdownBlock.Mark, size: CGFloat, color: UIColor) -> (NSAttributedString, String) {
        let font = markFont(size)
        switch mark {
        case .bullet:
            return (NSAttributedString(string: "•", attributes: [.font: font, .foregroundColor: color]), "- ")
        case .number(let n):
            return (NSAttributedString(string: "\(n).", attributes: [.font: font, .foregroundColor: color]), "\(n). ")
        case .task(let done):
            let box = Box(done: done)
            box.image = UIImage(systemName: done ? "checkmark.square.fill" : "square")?
                .withTintColor(UIColor(done ? Palette.accent : Palette.lineStrong), renderingMode: .alwaysOriginal)
            box.accessibilityLabel = done ? String(localized: "Done") : String(localized: "To do")
            let side = size * 0.95
            box.bounds = CGRect(x: 0, y: -size * 0.13, width: side, height: side)
            let sign = NSMutableAttributedString(attachment: box)
            sign.addAttribute(.font, value: font, range: NSRange(location: 0, length: sign.length))
            return (sign, done ? "[x] " : "[ ] ")
        }
    }
}
