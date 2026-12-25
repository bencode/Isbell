// Words to read, select and copy, their links open to a tap: a UITextView, as SwiftUI's Text selects
// within a paragraph only, and one that measures each paragraph for it scrolls slowly.

import SwiftUI
import UIKit

struct WordsView: UIViewRepresentable {
    // Read here, not above: it is another one each time the page around is, and what reads it is made again.
    @Environment(\.openURL) private var openURL
    let text: NSAttributedString
    /// As wide as there is room, its lines wrapped; else as wide as its longest line.
    var wraps = true

    func makeUIView(context: Context) -> WordsTextView { WordsTextView() }

    func updateUIView(_ view: WordsTextView, context: Context) {
        view.open = { openURL($0) }
        view.show(text)
    }

    /// Measured at once, so what shows it keeps its height from the start: a chat opens at its end by it.
    func sizeThatFits(_ proposal: ProposedViewSize, uiView view: WordsTextView, context: Context) -> CGSize? {
        guard wraps else {
            let size = view.sizeThatFits(CGSize(width: CGFloat.greatestFiniteMagnitude, height: .greatestFiniteMagnitude))
            return CGSize(width: ceil(size.width), height: ceil(size.height))
        }
        guard let width = proposal.width, width > 0, width.isFinite else { return nil }
        return CGSize(width: width, height: ceil(view.sizeThatFits(CGSize(width: width, height: .greatestFiniteMagnitude)).height))
    }
}

final class WordsTextView: UITextView, UITextViewDelegate {
    var open: (URL) -> Void = { _ in }
    /// As it was given: the view's own is changed by the system, and never equals it.
    private var shown: NSAttributedString?

    init() {
        super.init(frame: .zero, textContainer: nil)
        isEditable = false
        isScrollEnabled = false
        backgroundColor = .clear
        textContainerInset = .zero
        textContainer.lineFragmentPadding = 0
        // The handles of a selection stand out of it.
        clipsToBounds = false
        linkTextAttributes = [.foregroundColor: UIColor(Palette.accent), .underlineStyle: NSUnderlineStyle.single.rawValue]
        setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        delegate = self
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("not from a coder") }

    /// Sets the text only when it is another: to set it lets go of what is selected.
    func show(_ text: NSAttributedString) {
        guard shown !== text, shown?.isEqual(to: text) != true else { return }
        shown = text
        attributedText = text
    }

    /// The words selected, with what stands for a mark or a picture as it is written.
    override func copy(_ sender: Any?) {
        UIPasteboard.general.string = copiedText(textStorage.attributedSubstring(from: selectedRange))
    }

    func textView(_ textView: UITextView, primaryActionFor item: UITextItem, defaultAction: UIAction) -> UIAction? {
        guard case .link(let url) = item.content else { return defaultAction }
        return UIAction { [open] _ in open(url) }
    }

    /// The system's menu for the web's links; for a path it could only fail to open it.
    func textView(_ textView: UITextView, menuConfigurationFor item: UITextItem,
                  defaultMenu: UIMenu) -> UITextItem.MenuConfiguration? {
        if case .link(let url) = item.content, !["http", "https"].contains(url.scheme?.lowercased()) { return nil }
        return UITextItem.MenuConfiguration(menu: defaultMenu)
    }
}

func copiedText(_ text: NSAttributedString) -> String {
    var copied = ""
    text.enumerateAttribute(.copied, in: NSRange(location: 0, length: text.length)) { value, range, _ in
        copied += value as? String ?? (text.string as NSString).substring(with: range)
    }
    return copied.replacingOccurrences(of: "\u{2028}", with: "\n")
}
