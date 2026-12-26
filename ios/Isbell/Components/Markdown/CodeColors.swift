// What the words of the code in a message are, as highlight.js tells them, for it to be colored as the
// web colors it: web/src/components/renderers/markdown/markdown.module.scss. The highlight.js is the one
// Highlightr brings; its own way to colors goes through a theme's CSS, which it reads in no fixed order.

import JavaScriptCore
import UIKit
import os

actor CodeColors {
    static let shared = CodeColors()

    /// Over this, coloring takes too long, and other code waits for it.
    private static let most = 64 << 10
    /// Read as it is first asked for, off the main thread: it is a megabyte of code.
    private lazy var highlight: JSValue? = {
        guard let bundle = Bundle.main.url(forResource: "Highlightr_Highlightr", withExtension: "bundle"),
              let source = try? String(contentsOf: bundle.appending(path: "highlight.min.js"), encoding: .utf8),
              let context = JSContext()
        else {
            logger.error("highlight.js could not be loaded")
            return nil
        }
        context.evaluateScript(source)
        // Its HTML, or null for a language it does not know.
        return context.evaluateScript("""
            (code, language) => hljs.getLanguage(language)
                ? hljs.highlight(code, { language, ignoreIllegals: true }).value : null
            """)
    }()

    /// The words of `code` to color, `language` being what its fence says it is; none where that is not known.
    func marks(_ code: String, language: String) -> CodeMarks {
        let none = CodeMarks(code: code, marks: [])
        guard code.utf8.count <= Self.most, let html = highlight?.call(withArguments: [code, language]), html.isString
        else { return none }
        return marksOf(html.toString(), code: code) ?? none
    }
}

nonisolated struct CodeMarks: Sendable {
    enum Kind: Sendable { case keyword, string, value, title, comment, deletion }

    let code: String
    let marks: [(range: NSRange, kind: Kind)]
}

/// The marks in highlight.js's HTML, which is of `<span class="hljs-…">`, `</span>` and escaped text
/// alone; nil where that is not the text of `code`.
nonisolated private func marksOf(_ html: String, code: String) -> CodeMarks? {
    var marks: [(range: NSRange, kind: CodeMarks.Kind)] = []
    // A span with no color of its own has that of the one it is in.
    var within: [CodeMarks.Kind?] = []
    var at = 0
    for piece in html.matches(of: #/<span class="([^"]*)">|<\/span>|([^<]+)/#) {
        if let name = piece.1 {
            within.append(kindOf(name) ?? within.last ?? nil)
        } else if let text = piece.2 {
            let length = text.replacing(#/&(?:amp|lt|gt|quot|#x27);/#, with: "&").utf16.count
            if let kind = within.last ?? nil { marks.append((NSRange(location: at, length: length), kind)) }
            at += length
        } else {
            _ = within.popLast()
        }
    }
    return at == code.utf16.count ? CodeMarks(code: code, marks: marks) : nil
}

nonisolated private func kindOf(_ name: Substring) -> CodeMarks.Kind? {
    switch name {
    case "hljs-keyword", "hljs-selector-tag", "hljs-literal", "hljs-doctag": return .keyword
    case "hljs-string", "hljs-regexp", "hljs-addition", "hljs-template-tag": return .string
    case "hljs-number", "hljs-built_in", "hljs-type", "hljs-symbol", "hljs-variable language_": return .value
    case "hljs-section", "hljs-attr", "hljs-attribute", "hljs-name", "hljs-selector-class", "hljs-selector-id": return .title
    case "hljs-comment", "hljs-quote": return .comment
    case "hljs-meta", "hljs-deletion": return .deletion
    // As `hljs-title function_`.
    default: return name.hasPrefix("hljs-title") ? .title : nil
    }
}

nonisolated private let logger = Logger(subsystem: "dev.fmap.isbell", category: "code-colors")
