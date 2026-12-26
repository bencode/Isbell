// The formulas in Markdown: found as the web's chat finds them (web/src/components/renderers/markdown/
// math.ts), kept from the Markdown parser, which would read their marks as its own, and written as the
// library that draws them, SwiftUIMath, reads them.

import Foundation

public struct Formula: Sendable, Hashable {
    public var latex: String
    /// As it is written in the text, with its marks.
    public var source: String
    /// On a line of its own.
    public var display: Bool

    public init(latex: String, source: String, display: Bool) {
        self.latex = latex
        self.source = source
        self.display = display
    }
}

/// Goes with U+FFFC, which stands for a formula in the text.
public enum FormulaAttribute: AttributedStringKey {
    public typealias Value = Formula
    public static let name = "dev.fmap.isbell.formula"
}

// MARK: - Taken from the text, and put back

/// `text` with a token for each of its formulas, for the parser to pass on as it is. Code and addresses
/// are untouched.
func takeFormulas(_ text: String) -> (text: String, formulas: [Formula]) {
    guard ["$", "\\(", "\\["].contains(where: text.contains) else { return (text, []) }
    let whole = text as NSString
    var taken = ""
    var formulas: [Formula] = []
    var end = 0
    forms.enumerateMatches(in: text, range: NSRange(location: 0, length: whole.length)) { match, _, _ in
        guard let match, let name = names.first(where: { match.range(withName: $0).location != NSNotFound }) else { return }
        let latex = whole.substring(with: match.range(withName: name))
        if latex.allSatisfy(\.isWhitespace) { return }
        let start = match.range.location
        var (display, quoted) = (false, false)
        if name == "square" || name == "double" {
            let before = whole.range(of: "\n", options: .backwards, range: NSRange(location: 0, length: start))
            let from = before.location == NSNotFound ? 0 : before.upperBound
            let line = whole.substring(with: NSRange(location: from, length: start - from))
            display = holdsBlocks(line)
            quoted = line.prefix { $0.isWhitespace || $0 == ">" }.contains(">")
        }
        taken += whole.substring(with: NSRange(location: end, length: start - end)) + "⸨\u{E000}\(formulas.count)⸩"
        // Else a rule right under it makes it a heading.
        if display, whole.range(of: #"[^\S\n]*\n {0,3}(?:-+|=+)[^\S\n]*(?:\n|$)"#, options: [.regularExpression, .anchored],
                                range: NSRange(location: match.range.upperBound, length: whole.length - match.range.upperBound)).location != NSNotFound {
            taken += "\n"
        }
        formulas.append(Formula(latex: inOneLine(latex, quoted: quoted), source: whole.substring(with: match.range), display: display))
        end = match.range.upperBound
    }
    return (taken + whole.substring(from: end), formulas)
}

/// `text` with its formulas in the place of their tokens; as they are written in code, which only the
/// parser could tell, and in an image's words.
func putFormulas(_ formulas: [Formula], in text: AttributedString) -> AttributedString {
    guard !formulas.isEmpty else { return text }
    var text = text
    // From the last, for the places of the others to hold.
    for (range, index) in tokens(in: text.unicodeScalars).reversed() where formulas.indices.contains(index) {
        let run = text.runs[range.lowerBound]
        let written = run.inlinePresentationIntent?.contains(.code) == true || run.imageURL != nil
            || run.presentationIntent?.components.contains { if case .codeBlock = $0.kind { true } else { false } } == true
        var formula = AttributedString(written ? formulas[index].source : "\u{FFFC}", attributes: run.attributes)
        if !written { formula[FormulaAttribute.self] = formulas[index] }
        text.replaceSubrange(range, with: formula)
    }
    // An address with a title or parentheses is not passed over.
    for (link, range) in text.runs[\.link] {
        if let address = link.flatMap({ written($0, formulas) }) { text[range].link = address }
    }
    for (image, range) in text.runs[\.imageURL] {
        if let address = image.flatMap({ written($0, formulas) }) { text[range].imageURL = address }
    }
    return text
}

/// `address` with what it had for the tokens in it; nil when it has none.
private func written(_ address: URL, _ formulas: [Formula]) -> URL? {
    let address = address.absoluteString
    guard address.contains("%EE%80%80") else { return nil }
    return URL(string: address.replacing(#/%E2%B8%A8%EE%80%80([0-9]+)%E2%B8%A9/#) { token in
        guard let index = Int(token.1), formulas.indices.contains(index) else { return String(token.0) }
        return formulas[index].source.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed.union(["%"])) ?? ""
    })
}

/// Where the tokens are, and of which formula each is.
private func tokens(in text: AttributedString.UnicodeScalarView) -> [(Range<AttributedString.Index>, Int)] {
    var tokens: [(Range<AttributedString.Index>, Int)] = []
    var start: AttributedString.Index?
    var number = ""
    for i in text.indices {
        switch text[i] {
        case "⸨": (start, number) = (i, "")
        case "⸩":
            if let start, number.first == "\u{E000}", let index = Int(number.dropFirst()) {
                tokens.append((start..<text.index(after: i), index))
            }
            start = nil
        case let other where start != nil: number.unicodeScalars.append(other)
        default: break
        }
    }
    return tokens
}

private let names = ["round", "single", "square", "double"]

/// What is passed over: a fence, to the end when it is never closed; code in a line; a link's address.
/// Then the ways to write a formula, each of a length, so that one never closed is not looked for to the
/// end. Then a `$$` that is not part of one.
private let forms = {
    let forms = [
        #"(?<![^\n])(?:[^\S\n]|>|[-*+][^\S\n]|\d+[.)][^\S\n])*(?<fence>`{3,}(?![^\n]*`)|~{3,})[\s\S]*?(?:\n[^\S\n>]*(?:>[^\S\n]*)*\k<fence>[`~]*[^\S\n]*(?![^\n])|$)"#,
        #"(?<!`)(?<tick>`{1,3})(?!`)(?:[^\n]|\n(?![^\S\n]*\n)){1,2000}?(?<!`)\k<tick>(?!`)"#,
        #"\]\([^\s()]*\)|https?:\/\/[^\s<>()"'，。；、）】]+"#,
        #"(?<!\\)\\\((?<round>(?:[^`\n]|\n(?![^\S\n]*\n)){1,200}?)\\\)"#,
        #"(?<![A-Za-z0-9$\\])\$(?![\s{$])(?<single>[^$`\n]{1,200})(?<![\s\\])\$(?![A-Za-z0-9$])"#,
        #"(?<!\\)\\\[(?<square>(?:[^`\n]|\n(?![^\S\n]*\n)){1,2000}?)\\\]"#,
        #"(?<!\\)\$\$(?<double>(?:[^`\n]|\n(?![^\S\n]*\n)){1,2000}?)\$\$"#,
        #"(?<!\\)\$\$"#,
    ]
    do { return try NSRegularExpression(pattern: forms.joined(separator: "|")) } catch { fatalError("\(error)") }
}()

/// Whether a formula after `line`, what is before it on its line, may be a block: a table's cell, a
/// heading and bold words hold none.
private func holdsBlocks(_ line: String) -> Bool {
    let inBold = line.split(separator: "**", omittingEmptySubsequences: false).count.isMultiple(of: 2)
    return !inBold && !line.replacing("\\|", with: "").contains("|") && !line.contains(#/^\s*#{1,6}\s/#)
}

private func inOneLine(_ latex: String, quoted: Bool) -> String {
    latex.split(separator: "\n")
        .map { (quoted ? $0.drop { $0.isWhitespace || $0 == ">" } : $0).trimmingCharacters(in: .whitespaces) }
        .filter { !$0.isEmpty }
        .joined(separator: " ")
}

// MARK: - Written as the library reads them

/// `latex` in what SwiftUIMath knows; nil where it would leave a part out without a word, or crash, as it
/// does on some that are not well formed. What it does not know at all it refuses by itself.
public func drawable(_ latex: String) -> String? {
    var writer = Writer(rest: Substring(latex))
    return writer.list(to: .end)
}

/// Reads LaTeX and writes it anew, each thing a command asks for in a group of its own: the library, left
/// to find one, may take a new line for it and crash.
private struct Writer {
    enum End: Equatable {
        case end, group, right
        case environment(String)
    }

    var rest: Substring
    private var depth = 0
    /// Whether it is within lines or columns, where a group that has its own crashes the library.
    private var inTable = false

    init(rest: Substring) { self.rest = rest }

    /// All that is there up to `end`, and past it.
    mutating func list(to end: End) -> String? {
        // Each is a step deeper on the stack, there too.
        depth += 1
        let wasInTable = inTable
        defer { (depth, inTable) = (depth - 1, wasInTable) }
        if depth > 60 { return nil }
        var hasTable = false
        if case .environment = end { (hasTable, inTable) = (true, true) }
        var hasColumns = false
        /// Whether a new line or column may be here.
        func breaks(_ writer: inout Writer) -> Bool {
            if hasTable { return true }
            if writer.inTable || end == .right { return false }
            (hasTable, writer.inTable) = (true, true)
            return true
        }
        var written = ""
        while let next = rest.first {
            switch next {
            case "}":
                rest.removeFirst()
                return end == .group ? written : nil
            case "&":
                rest.removeFirst()
                guard breaks(&self) else { return nil }
                hasColumns = true
                written += "&"
            case "^", "_":
                rest.removeFirst()
                guard let script = argument() else { return nil }
                written += "\(next){\(script)}"
            case "\\":
                var ahead = self
                switch ahead.command() {
                case "\\", "cr":
                    self = ahead
                    guard breaks(&self) else { return nil }
                    // The room to the next line.
                    if let room = rest.prefixMatch(of: #/\s*\[-?[0-9.]+\s*[a-z]+\]/#) { rest = rest[room.range.upperBound...] }
                    written += "\\\\"
                case "right":
                    self = ahead
                    return end == .right ? written : nil
                case "end":
                    self = ahead
                    guard let name = plainGroup(), end == .environment(name) else { return nil }
                    return environment(name, written, hasColumns: hasColumns)
                default:
                    guard let piece = piece() else { return nil }
                    written += piece
                }
            default:
                guard let piece = piece() else { return nil }
                written += piece
            }
        }
        return end == .end ? written : nil
    }

    /// One character, group or command with what it asks for; empty for what the library can do without.
    private mutating func piece() -> String? {
        if rest.first == "\\" { return command().flatMap { written($0) } }
        guard let next = rest.popFirst() else { return nil }
        if let known = signs[next] { return known }
        if let power = powers[next] {
            var all = String(power)
            while let after = rest.first, let power = powers[after], isRaised(after) == isRaised(next) {
                all.append(power)
                rest.removeFirst()
            }
            return "\(isRaised(next) ? "^" : "_"){\(all)}"
        }
        switch next {
        case "{": return list(to: .group).map { "{\($0)}" }
        case "~": return "\\ "
        case "$", "%", "#", "}", "&", "^", "_": return nil
        default:
            if next.isWhitespace { return " " }
            if next.isASCII { return String(next) }
            return isWord(next) ? "\\text{\(next)}" : nil
        }
    }

    /// The name of the command `rest` starts with, taken off it.
    private mutating func command() -> String? {
        guard rest.popFirst() == "\\", let first = rest.first, first.isASCII else { return nil }
        let name = rest.prefix { $0.isASCII && $0.isLetter }
        let taken = name.isEmpty ? rest.prefix(1) : name
        rest = rest[taken.endIndex...]
        return String(taken)
    }

    /// What a command asks for, without the braces around it.
    private mutating func argument() -> String? {
        rest = rest.drop(while: \.isWhitespace)
        if rest.first == "{" {
            rest.removeFirst()
            return list(to: .group)
        }
        guard let next = rest.first, powers[next] == nil else { return nil }
        depth += 1
        defer { depth -= 1 }
        guard depth <= 60, let piece = piece(), !piece.isEmpty else { return nil }
        return piece
    }

    /// The words of `{…}`, with no group or command in it.
    private mutating func plainGroup() -> String? {
        guard let match = rest.prefixMatch(of: #/\s*\{([^{}\\]*)\}/#) else { return nil }
        rest = rest[match.range.upperBound...]
        return String(match.1)
    }

    private mutating func written(_ name: String) -> String? {
        switch name {
        case "begin":
            guard let name = plainGroup() else { return nil }
            // Its columns: where they are set is left to the library, but a line between them is not known.
            if name == "array", plainGroup()?.contains("|") != false { return nil }
            if name.hasSuffix("matrix*"), let side = rest.prefixMatch(of: #/\s*\[[lcr]\]/#) { rest = rest[side.range.upperBound...] }
            return list(to: .environment(name))
        case "left":
            guard let left = delimiter(), let inner = list(to: .right), let right = delimiter() else { return nil }
            return "\\left\(left)\(inner)\\right\(right)"
        // Out of their places; or drawn in one colour, a box would hide what is in it.
        case "right", "end", "\\", "cr", "colorbox": return nil
        case "tag":
            rest = rest.drop(while: \.isWhitespace)
            guard rest.popFirst() == "{" else { return nil }
            return words().map { "\\qquad \\text{(\($0))}" }
        case "text", "textrm", "textnormal", "mbox", "textbf", "textit", "textsf", "texttt":
            rest = rest.drop(while: \.isWhitespace)
            guard rest.popFirst() == "{", let words = words() else { return nil }
            // Only plain text keeps its spaces, and has every character.
            let keeps = ["textbf", "textit", "textsf", "texttt"].contains(name) && words.allSatisfy { $0.isASCII && ($0.isLetter || $0.isNumber) }
            return "\\\(keeps ? name : "text"){\(words)}"
        case "color", "textcolor":
            guard let color = plainGroup(), let inner = argument() else { return nil }
            return "\\\(name){\(color)}{\(inner)}"
        case "operatorname":
            if rest.first == "*" { rest.removeFirst() }
            return argument().map { "\\mathrm{\($0)}" }
        case "not":
            if let equal = rest.prefixMatch(of: #/\s*=/#) {
                rest = rest[equal.range.upperBound...]
                return "\\neq "
            }
            return "\\not"
        case "cfrac", "sqrt":
            // A side to stand at, or a degree.
            var set = ""
            if let match = rest.prefixMatch(of: #/\s*\[([A-Za-z0-9+\- ]+)\]/#) {
                if name == "cfrac", !["l", "c", "r"].contains(match.1) { return nil }
                set = "[\(match.1)]"
                rest = rest[match.range.upperBound...]
            } else if rest.contains(#/^\s*\[/#) {
                return nil
            }
            // It puts a degree over the letters before, unless something parts them.
            let apart = name == "sqrt" && !set.isEmpty ? "\\,\\!" : ""
            return arguments(name).map { "\(apart)\\\(name)\(set)\($0)" }
        default:
            let known = commands[name] ?? "\\\(name)"
            guard asks[name] != nil else { return known }
            return arguments(name).map { "\(known)\($0)" }
        }
    }

    /// All that the command `name` asks for.
    private mutating func arguments(_ name: String) -> String? {
        var all = ""
        for _ in 0..<(asks[name] ?? 0) {
            guard var argument = argument() else { return nil }
            // An accent on an accent goes off the edge, were it the only thing there.
            if accents.contains(name), accents.contains(where: { argument.contains("\\\($0){") }) { argument += "\\,\\!" }
            all += "{\(argument)}"
        }
        return all
    }

    /// What `\left` or `\right` puts at a side.
    private mutating func delimiter() -> String? {
        rest = rest.drop(while: \.isWhitespace)
        guard let next = rest.first, next.isASCII, !"{}&^_$%#~".contains(next) else { return nil }
        if next != "\\" {
            rest.removeFirst()
            return String(next)
        }
        guard let name = command(), name != "\\" else { return nil }
        // Left with none, it takes a new line for one and crashes.
        let known = commands[name] ?? "\\\(name) "
        return known.isEmpty ? nil : known
    }

    /// Text up to the end of its group. In another font within it the library would drop letters.
    private mutating func words() -> String? {
        var words = ""
        while let next = rest.popFirst() {
            switch next {
            case "}": return words
            case "~": words += " "
            // Else a minus.
            case "-": words += "\u{2010}"
            case "\\":
                guard let next = rest.popFirst(), "{}$%#&_ ,;:!".contains(next) else { return nil }
                words += next == ":" ? "\\>" : "\\\(next)"
            case "{", "$", "&", "^", "_": return nil
            default:
                guard next.isASCII || next.isWhitespace || isWord(next) else { return nil }
                words += next.isWhitespace ? " " : String(next)
            }
        }
        return nil
    }

    private func environment(_ name: String, _ inner: String, hasColumns: Bool) -> String {
        let known = switch name {
        case "array": "matrix"
        case "dcases": "cases"
        case "align", "align*", "aligned", "split": hasColumns ? "aligned" : "gather"
        case "gathered", "gather*", "equation", "equation*": "gather"
        default: name.hasSuffix("matrix*") ? String(name.dropLast()) : name
        }
        return "\\begin{\(known)}\(inner)\\end{\(known)}"
    }
}

/// Whether it can be drawn as text: an emoji in one colour is a blob, and a root is not over its number.
private func isWord(_ character: Character) -> Bool {
    character != "√" && !character.unicodeScalars.contains { $0.properties.isEmojiPresentation || $0 == "\u{FE0F}" }
}

private let commands: [String: String] = {
    var commands = [
        "lVert": "\\|", "rVert": "\\|", "lvert": "|", "rvert": "|", "lbrack": "[", "rbrack": "]",
        "boldsymbol": "\\bm", "mathscr": "\\mathcal", "bmod": "\\mod", "dots": "\\ldots", "dotsc": "\\ldots",
        "dotsb": "\\cdots", "varnothing": "\\emptyset", "hookrightarrow": "\\text{↪}", "therefore": "\\text{∴}",
        "because": "\\text{∵}", "nmid": "\\text{∤}", "varsigma": "\\text{ς}", "leqslant": "\\leq", "geqslant": "\\geq",
        "lt": "<", "gt": ">", ":": "\\>", "notag": "", "nonumber": "",
        "pmb": "\\bm", "argmax": "\\arg\\max", "argmin": "\\arg\\min", "triangleq": "\\text{≜}", "checkmark": "\\text{✓}",
    ]
    for size in ["big", "Big", "bigg", "Bigg"] { for side in ["", "l", "r", "m"] { commands[size + side] = "" } }
    return commands
}()

private let accents: Set = ["grave", "acute", "hat", "tilde", "bar", "breve", "dot", "ddot", "check", "vec", "widehat", "widetilde"]

/// How many groups or characters a command asks for, of those that ask for any.
private let asks: [String: Int] = {
    var asks = ["sqrt": 1, "frac": 2, "dfrac": 2, "tfrac": 2, "cfrac": 2, "binom": 2]
    for name in accents { asks[name] = 1 }
    let more = """
        overline underline substack pmod boldsymbol bm pmb mathnormal mathrm rm mathbf bf mathcal cal mathscr mathtt \
        mathit mit mathsf mathfrak frak mathbb mathbfit
        """
    for name in more.split(separator: " ") { asks[String(name)] = 1 }
    return asks
}()

private let signs: [Character: String] = {
    let names = """
        α alpha β beta γ gamma δ delta ε varepsilon ζ zeta η eta θ theta ι iota κ kappa λ lambda μ mu µ mu ν nu ξ xi π pi \
        ρ rho σ sigma τ tau υ upsilon φ varphi ϕ phi χ chi ψ psi ω omega Γ Gamma Δ Delta Θ Theta Λ Lambda \
        Ξ Xi Π Pi Σ Sigma Φ Phi Ψ Psi Ω Omega ≤ le ≥ ge ≠ ne ≈ approx ≡ equiv ∼ sim ≅ cong ∝ propto ≪ ll ≫ gg × times \
        ÷ div ± pm ∓ mp · cdot ∙ cdot ⋅ cdot ∘ circ − - ∞ infty ∂ partial ∇ nabla ∑ sum ∏ prod ∫ int ∮ oint → to ← gets \
        ↔ leftrightarrow ↦ mapsto ⇒ Rightarrow ⇐ Leftarrow ⇔ Leftrightarrow ∈ in ∉ notin ⊂ subset ⊆ subseteq ⊃ supset \
        ⊇ supseteq ∪ cup ∩ cap ∅ emptyset ∀ forall ∃ exists ¬ neg ∧ land ∨ lor ⊕ oplus ⊗ otimes ⊥ perp ∥ parallel ∠ angle \
        ° degree … ldots ⋯ cdots ′ prime ℝ R ℕ N ℤ Z ℚ Q ℂ C
        """.split(separator: " ")
    var signs: [Character: String] = [:]
    for i in stride(from: 0, to: names.count, by: 2) {
        let name = names[i + 1]
        signs[Character(String(names[i]))] = switch name.count {
        case 1: name == "-" ? "-" : "\\mathbb{\(name)}"
        default: "\\\(name) "
        }
    }
    signs["′"] = "'"
    return signs
}()

private let powers: [Character: Character] = Dictionary(uniqueKeysWithValues: zip("⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻ⁿ₀₁₂₃₄₅₆₇₈₉₊₋ₙ", "0123456789+-n0123456789+-n"))
private func isRaised(_ power: Character) -> Bool { "⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻ⁿ".contains(power) }
