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
    return text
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
    // It draws many lines beside one another only at a `&`.
    let columns = latex.contains("&")
    var drawn = ""
    /// Characters it draws only as text.
    var foreign = ""
    var rest = Substring(latex)
    /// How deep in groups the end of `rest` is, and the outermost one of text there.
    var depth = 0
    var text: Int?
    /// The environments open there, and how deep each is. One with no name is made by a new line or column.
    var open: [(name: String?, depth: Int)] = []
    /// How many groups or characters the last command still asks for, in each group around.
    var asks = [0]
    /// Takes what is at hand for one, which asks for `more` itself.
    func give(more: Int = 0) { asks[asks.count - 1] = max(0, asks[asks.count - 1] - 1) + more }
    /// Whether a new line or column may be here: in a group within an environment, or as what a command
    /// asks for, it crashes the library.
    func breaks() -> Bool {
        if open.isEmpty { open.append((nil, depth)) }
        return open.last?.depth == depth && asks.last == 0
    }
    func enter() {
        depth += 1
        asks.append(0)
    }
    /// Leaves a group, with the environments of no name in it; whether that is well formed.
    func leave() -> Bool {
        depth -= 1
        if depth < 0 { return false }
        asks.removeLast()
        give()
        while let last = open.last, last.depth > depth {
            if last.name != nil { return false }
            open.removeLast()
        }
        return true
    }
    func flush() {
        if !foreign.isEmpty { drawn += "\\text{\(foreign)}" }
        foreign = ""
    }
    /// Takes `{…}`, with no group in it, off the start of `rest`.
    func group() -> Substring? {
        guard let match = rest.prefixMatch(of: #/\s*\{([^{}\\]*)\}/#) else { return nil }
        rest = rest[match.range.upperBound...]
        return match.1
    }
    // Each may take the library one step deeper.
    if latex.count(where: { "{\\^_".contains($0) }) > 400 { return nil }
    while let next = rest.popFirst() {
        if next != "\\" {
            if text != nil {
                if next == "$" { return nil }
                if next == "{" { enter() }
                if next == "}" {
                    if depth == text { text = nil }
                    if !leave() { return nil }
                }
                if next == "&", !breaks() { return nil }
                drawn.append(next)
                if !"{}".contains(next) { give() }
            } else if let known = signs[next] {
                flush()
                drawn += known
                give()
            } else if let power = powers[next] {
                flush()
                var all = String(power)
                while let after = rest.first, let power = powers[after], isRaised(after) == isRaised(next) {
                    all.append(power)
                    rest.removeFirst()
                }
                drawn += "\(isRaised(next) ? "^" : "_"){\(all)}"
                give()
            } else if next.isWhitespace {
                flush()
                drawn += " "
            } else if !next.isASCII {
                foreign.append(next)
                give()
            } else {
                flush()
                if "$%#".contains(next) { return nil }
                if next == "{" { enter() }
                if next == "}", !leave() { return nil }
                if next == "&", !breaks() { return nil }
                drawn += next == "~" ? "\\ " : String(next)
                if !"{}&".contains(next) { give(more: "^_".contains(next) ? 1 : 0) }
            }
            continue
        }
        flush()
        var name = String(rest.prefix { $0.isASCII && $0.isLetter })
        if name.isEmpty { name = String(rest.prefix(1)) }
        rest.removeFirst(name.count)
        if name.first?.isASCII != true { return nil }
        if name != "\\" { give(more: arguments[name] ?? 0) }
        switch name {
        case "begin", "end":
            guard let environment = group() else { return nil }
            // Its columns: where they are set is left to the library, but a line between them is not known.
            if name == "begin", environment == "array", group()?.contains("|") != false { return nil }
            if name == "begin" {
                open.append((String(environment), depth))
            } else if let last = open.popLast(), last.name != String(environment) || last.depth != depth {
                return nil
            }
            drawn += "\\\(name){\(environments[String(environment)].map { columns ? $0.columns : $0.one } ?? String(environment))}"
        case "\\":
            if !breaks() { return nil }
            // The room to the next line.
            if let room = rest.prefixMatch(of: #/\s*\[-?[0-9.]+\s*[a-z]+\]/#) { rest = rest[room.range.upperBound...] }
            drawn += "\\\\"
        case "tag":
            guard let tag = group() else { return nil }
            drawn += "\\qquad \\text{(\(tag))}"
        case "cfrac", "sqrt":
            drawn += "\\\(name)"
            rest = rest.drop(while: \.isWhitespace)
            guard rest.first == "[" else { break }
            // A side to stand at, or a degree.
            guard let set = rest.prefixMatch(of: #/\[(?:[A-Za-z0-9+\- ]|\\[A-Za-z]+)+\]/#),
                  name == "sqrt" || ["[l]", "[c]", "[r]"].contains(set.0) else { return nil }
            drawn += set.0
            rest = rest[set.range.upperBound...]
        case "color", "textcolor":
            guard let color = group() else { return nil }
            drawn += "\\\(name){\(color)}"
        // Drawn in one colour, a box would hide what is in it.
        case "colorbox": return nil
        case "text", "textbf", "textit", "textrm", "textsf", "texttt", "textnormal", "mbox":
            rest = rest.drop(while: \.isWhitespace)
            guard rest.first == "{" else { return nil }
            // Only plain text keeps its spaces, and has every character.
            let plain = rest.dropFirst().prefix { $0 != "}" }.contains { !$0.isASCII || !($0.isLetter || $0.isNumber) }
            if plain || name == "textnormal" || name == "mbox" { name = "text" }
            drawn += "\\\(name){"
            rest.removeFirst()
            enter()
            if text == nil { text = depth }
        case "operatorname":
            if rest.first == "*" { rest.removeFirst() }
            drawn += "\\mathrm"
        default:
            // A letter may follow what stands for it.
            drawn += commands[name] ?? "\\\(name)"
        }
    }
    flush()
    return depth == 0 && open.allSatisfy { $0.name == nil } ? drawn : nil
}

private let commands: [String: String] = {
    var commands = [
        "lVert": "\\|", "rVert": "\\|", "lvert": "|", "rvert": "|", "lbrack": "[", "rbrack": "]",
        "boldsymbol": "\\bm", "mathscr": "\\mathcal", "bmod": "\\mod", "dots": "\\ldots", "dotsc": "\\ldots",
        "dotsb": "\\cdots", "varnothing": "\\emptyset", "hookrightarrow": "\\text{↪}", "therefore": "\\text{∴}",
        "because": "\\text{∵}", "nmid": "\\text{∤}", "notag": "", "nonumber": "",
    ]
    for size in ["big", "Big", "bigg", "Bigg"] { for side in ["", "l", "r", "m"] { commands[size + side] = "" } }
    return commands
}()

/// How many groups or characters a command asks for, of those that ask for any.
private let arguments: [String: Int] = {
    var arguments: [String: Int] = [:]
    let one = """
        sqrt grave acute hat tilde bar breve dot ddot check vec widehat widetilde overline underline substack pmod \
        color textcolor operatorname boldsymbol bm mathnormal mathrm rm mathbf bf mathcal cal mathscr mathtt mathit mit \
        mathsf mathfrak frak mathbb mathbfit text textbf textit textrm textsf texttt textnormal mbox
        """
    for name in one.split(separator: " ") { arguments[String(name)] = 1 }
    for name in ["frac", "dfrac", "tfrac", "cfrac", "binom"] { arguments[name] = 2 }
    return arguments
}()

/// What each is named there, with `&` in it and without.
private let environments: [String: (columns: String, one: String)] = {
    var environments = ["array": (columns: "matrix", one: "matrix"), "gathered": ("gather", "gather"), "gather*": ("gather", "gather")]
    for name in ["align", "align*", "aligned", "split"] { environments[name] = ("aligned", "gather") }
    return environments
}()

private let signs: [Character: String] = {
    let names = """
        α alpha β beta γ gamma δ delta ε varepsilon ζ zeta η eta θ theta ι iota κ kappa λ lambda μ mu µ mu ν nu ξ xi π pi \
        ρ rho σ sigma ς varsigma τ tau υ upsilon φ varphi ϕ phi χ chi ψ psi ω omega Γ Gamma Δ Delta Θ Theta Λ Lambda \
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
