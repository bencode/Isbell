// A formula drawn as a picture, to stand among words or alone. It takes the colour of the words around it.

import IsbellKit
import SwiftUI
@_spi(Textual) import SwiftUIMath
import UIKit

struct FormulaImage {
    let image: UIImage
    /// How far it goes below the line its words stand on.
    let descent: CGFloat
}

/// `formula` beside words of `size`; nil where it cannot be drawn, for the caller to show it as written.
/// Drawn at once, so what shows it keeps its height from the start: a chat opens at its end by it.
@MainActor func formulaImage(_ formula: Formula, size: CGFloat) -> FormulaImage? {
    let key = Key(latex: formula.latex, display: formula.display, size: size)
    if let kept = drawn.object(forKey: key) { return kept.image }
    let image = draw(formula, size: size)
    drawn.setObject(Drawn(image), forKey: key)
    return image
}

@MainActor private func draw(_ formula: Formula, size: CGFloat) -> FormulaImage? {
    guard let known = drawable(formula.latex) else { return nil }
    let style: Math.TypesettingStyle = formula.display ? .display : .text
    func bounds(_ latex: String, _ font: Math.Font, within width: CGFloat? = nil) -> Math.TypographicBounds {
        Math.typographicBounds(for: latex, fitting: ProposedViewSize(width: width, height: nil), font: font, style: style)
    }
    // Its letters are smaller than the system's of the same size.
    var font = Math.Font(name: .latinModern, size: size * 1.12)
    guard bounds(known, font).width > 0 else { return nil }
    // Its width leaves out how far a slanted letter leans over its end, where it would be cut.
    // At its start too, but before a sign, which would stand off from what follows as if between two.
    let signed = ["-", "+", "\\pm", "\\mp"].contains { known.hasPrefix($0) }
    let latex = "\(signed ? "" : "\\text{\u{200A}}")\(known)\\text{\u{2009}}"
    // It is laid out again to be drawn, within its width in pixels: found too narrow by a hair, it is
    // broken into lines and loses letters. So it is made as wide as the library rounds a width to, or a
    // little less, as the pixels round up.
    let width = bounds(latex, font).width
    let step = width > 100 ? 1 : 0.5
    font = Math.Font(name: .latinModern, size: font.size * ((width / step).rounded() * step - 0.01) / width)
    let whole = bounds(latex, font)
    // Past this many pixels a picture may come out empty.
    let scale = min(UITraitCollection.current.displayScale, (8000 / max(whole.width, whole.size.height)).rounded(.down))
    guard scale >= 1 else { return nil }
    let renderer = ImageRenderer(content: Math(latex).mathFont(font).mathTypesettingStyle(style).foregroundStyle(.black))
    renderer.scale = scale
    guard let image = renderer.uiImage else { return nil }
    // As it was laid out for the picture.
    let drawn = bounds(latex, font, within: image.size.width)
    guard drawn.width == whole.width, drawn.size.height == whole.size.height else { return nil }
    return FormulaImage(image: image.withRenderingMode(.alwaysTemplate), descent: whole.descent)
}

private nonisolated final class Key: NSObject {
    let latex: String
    let display: Bool
    let size: CGFloat

    init(latex: String, display: Bool, size: CGFloat) {
        self.latex = latex
        self.display = display
        self.size = size
    }

    override var hash: Int { latex.hashValue }

    override func isEqual(_ object: Any?) -> Bool {
        guard let other = object as? Key else { return false }
        return other.latex == latex && other.display == display && other.size == size
    }
}

private final class Drawn {
    let image: FormulaImage?
    init(_ image: FormulaImage?) { self.image = image }
}

/// Those drawn last: a chat is read again each time it changes.
@MainActor private let drawn = {
    let cache = NSCache<Key, Drawn>()
    cache.countLimit = 500
    return cache
}()
