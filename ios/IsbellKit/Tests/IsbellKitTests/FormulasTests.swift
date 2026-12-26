import Foundation
import Testing

@testable import IsbellKit

/// `text` as the parser is given it, each formula as `⟨…⟩`, or `⟦…⟧` on a line of its own.
private func taken(_ text: String) -> String {
    let (taken, formulas) = takeFormulas(text)
    return formulas.enumerated().reduce(taken) { text, formula in
        let latex = formula.element.latex
        return text.replacingOccurrences(of: "⸨\u{E000}\(formula.offset)⸩", with: formula.element.display ? "⟦\(latex)⟧" : "⟨\(latex)⟩")
    }
}

// The examples of the web's math.test.ts.
@Test(arguments: [
    ("设$x^2$为 \\(\\pi\n r\\)。", "设⟨x^2⟩为 ⟨\\pi r⟩。"),
    ("$$\na\n= b\n$$", "⟦a = b⟧"),
    ("So \\[a\\] holds", "So ⟦a⟧ holds"),
    ("1. one $$a$$\n2. two", "1. one ⟦a⟧\n2. two"),
    ("> so $$a\n> = b$$", "> so ⟦a = b⟧"),
    ("| $x$ | $$y$$ | \\[z\\] |", "| ⟨x⟩ | ⟨y⟩ | ⟨z⟩ |"),
    ("a | $$y$$", "a | ⟨y⟩"),
    ("## The \\[x\\] law", "## The ⟨x⟩ law"),
    ("**So $$x$$**", "**So ⟨x⟩**"),
    ("**公式：**$$x$$", "**公式：**⟦x⟧"),
    ("half\n\n$$\nx\n\nand $a$", "half\n\n$$\nx\n\nand ⟨a⟩"),
    ("Area \\(\\pi r^2\\).", "Area ⟨\\pi r^2⟩."),
    ("So \\[a^2 + b^2\\] holds", "So ⟦a^2 + b^2⟧ holds"),
    ("Inline $$x$$ here", "Inline ⟦x⟧ here"),
]) func formulasAreFound(_ text: String, _ read: String) {
    #expect(taken(text) == read)
}

@Test(arguments: [
    "$HOME/a:$PATH and ${workerId}:$ and $5-$10, or $5 and $10",
    "a $ b $ c, US$5$, \\$x$, $a\nb$",
    "half \\(x + and \\[y",
    "\\(a\n\nb\\)",
    "$" + String(repeating: "x", count: 201) + "$",
    "花了 $5，用 `$` 表示",
    "`$x$` ``a ` $x$``",
    "```sh\necho $$ $x$ \\(y\\)\n```",
    "~~~\n$x$\n~~~",
    "```\nnever closed $x$",
    "```js\nconst a = \"```\"; f($x$)\n```",
    "```md\n```js\n$x$\n```",
    "`a\n$x$ b`",
    "[a](https://x.com/$id$) https://x.com/$id$/y",
    "Match `\\(\\d+\\)` and\n```\n$$x$$ \\[y\\]\n```",
    "$$ $$",
]) func whatOnlyLooksLikeAFormulaStays(_ text: String) {
    #expect(takeFormulas(text).formulas == [])
    #expect(takeFormulas(text).text == text)
}

@Test func aFormulaIsInItsWordsWithTheirLooks() {
    let read = markdown("a **b $x_1*y*z$** [see \\(q\\)](https://a.b) $x$")
    let formulas = read.runs.compactMap { run in run[FormulaAttribute.self].map { ($0, run) } }
    #expect(formulas.map(\.0.source) == ["$x_1*y*z$", "\\(q\\)", "$x$"])
    #expect(formulas.map(\.0.latex) == ["x_1*y*z", "q", "x"])
    #expect(formulas[0].1.inlinePresentationIntent == .stronglyEmphasized)
    #expect(formulas[1].1.link == URL(string: "https://a.b"))
    #expect(String(read.characters) == "a b \u{FFFC} see \u{FFFC} \u{FFFC}")
}

@Test func aFormulaInCodeOrAnImagesWordsIsAsWritten() {
    #expect(String(markdown("a\n\n    cost $x$ here").characters).contains("cost $x$ here"))
    #expect(markdown("![the $x$ axis](a.png)").runs.allSatisfy { $0[FormulaAttribute.self] == nil })
    #expect(String(markdown("![the $x$ axis](a.png)").characters) == "the $x$ axis")
}

@Test func aFenceOfACodeBlockIsNotLookedForToTheEndAgainAndAgain() {
    let code = "```sh\n" + String(repeating: "echo a line of code $x$\n", count: 16_000) + "```\n\nthen $y$ end"
    let start = ContinuousClock.now
    #expect(takeFormulas(code).formulas.map(\.latex) == ["y"])
    #expect(ContinuousClock.now - start < .seconds(2))
}

@Test(arguments: [
    (#"\operatorname{rank}(A) \operatorname*{arg\,min}_w"#, #"\mathrm{rank}(A) \mathrm{arg\,min}_{w}"#),
    (#"\lVert x \rVert \lvert y\rvert"#, #"\| x \| | y|"#),
    (#"\left\lVert x \right."#, #"\left\| x \right."#),
    (#"\boldsymbol{y} \big( a \Bigr] \bigl\{"#, #"\bm{y} ( a ] \{"#),
    (#"a, \dots, b \varnothing"#, #"a, \ldots, b \emptyset"#),
    (#"\begin{align} a &= 1 \\[4pt] b &= 2 \end{align}"#, #"\begin{aligned} a &= 1 \\ b &= 2 \end{aligned}"#),
    (#"\begin{align*} a \\ b \end{align*}"#, #"\begin{gather} a \\ b \end{gather}"#),
    (#"\begin{equation}\begin{split} a &= b \end{split}\end{equation}"#, #"\begin{gather}\begin{aligned} a &= b \end{aligned}\end{gather}"#),
    (#"\begin{array}{ll} a & b \end{array}"#, #"\begin{matrix} a & b \end{matrix}"#),
    (#"\begin{pmatrix*}[r] -1 \end{pmatrix*}"#, #"\begin{pmatrix} -1 \end{pmatrix}"#),
    (#"E = mc^2 \tag{1}"#, #"E = mc^{2} \qquad \text{(1)}"#),
    (#"速 = \frac{路}{时}"#, #"\text{速} = \frac{\text{路}}{\text{时}}"#),
    ("θ ≤ 1", #"\theta  \le  1"#),
    ("x² + y₁₀", "x^{2} + y_{10}"),
    ("x²₁", "x^{2}_{1}"),
    ("x ∈ ℝ", #"x \in  \mathbb{R}"#),
    (#"\text{当 } x"#, #"\text{当 } x"#),
    (#"\textbf{定理} \textbf{two words} \textbf{v}"#, #"\text{定理} \text{two words} \textbf{v}"#),
    (#"\text{速度 θ 50\%} θ"#, #"\text{速度 θ 50\%} \theta "#),
    (#"a~b \text{a~b}"#, #"a\ b \text{a b}"#),
    (#"\text{half-life}"#, "\\text{half\u{2010}life}"),
    (#"\sqrt x \sqrt[3]{x} \frac12 x^\prime"#, #"\sqrt{x} \,\!\sqrt[3]{x} \frac{1}{2} x^{\prime}"#),
    (#"\frac中国"#, #"\frac{\text{中}}{\text{国}}"#),
    (#"\hat{x} \dot{\vec{x}}"#, #"\hat{x} \dot{\vec{x}\,\!}"#),
    (#"a \leqslant b \not= c \not\in d ς"#, #"a \leq b \neq  c \not\in d \text{ς}"#),
    (#"\sum_{\substack{i \\ j}} x"#, #"\sum_{\substack{i \\ j}} x"#),
    (#"\color{#ff0000}{x} 50\%"#, #"\color{#ff0000}{x} 50\%"#),
]) func whatTheLibraryDoesNotKnowIsWrittenAnew(_ latex: String, _ known: String) {
    #expect(drawable(latex) == known)
}

// It would leave a part of these out, or crash.
@Test(arguments: [
    #"\text{if $x$}"#, "50% of x", #"\begin{array}{c|c} a & b \end{array}"#, #"\colorbox{red}{x}"#, "a\\",
    #"\text{最大 \mathrm{速度}}"#, #"\text{✅}"#, "√2", #"\cfrac["#, #"\frac{a"#, #"\frac a"#, "a}", "x^",
    #"\begin{matrix} a"#, #"\begin{matrix} a \end{cases}"#, #"\left( a"#, #"\left( a \\ b \right)"#,
    #"\begin{aligned} \sum_{\substack{i \\ j \\ k}} x \end{aligned}"#,
    #"\begin{matrix} a \frac{b} \\ c \\ d \end{matrix}"#,
    #"\begin{matrix} \sqrt[\\]{x} \\ y \end{matrix}"#,
    #"\begin{matrix} \sqrt[\cr]{x} \\ y \end{matrix}"#,
    #"\begin{matrix} \frac a \notag \\ c \\ d \end{matrix}"#,
    #"\begin{matrix} \frac \left( a \right) \\ c \\ d \end{matrix}"#,
    #"\begin{matrix} \frac \begin{matrix} b \end{matrix} \\ c \\ d \end{matrix}"#,
    #"\begin{matrix} \left\{ \mathbf \right\| \\ c \\ d \end{matrix}"#,
    #"\begin{matrix} \sqrt \left. x \right\notag \\ c \\ d \end{matrix}"#, #"x \tag{$a$}"#,
    #"\begin{matrix} \sqrt[3] \\ c \\ d \end{matrix}"#,
    String(repeating: "{", count: 500) + String(repeating: "}", count: 500),
    "x" + String(repeating: "^\\hat", count: 500) + "x",
]) func whatWouldNotBeDrawnWholeIsNotDrawn(_ latex: String) {
    #expect(drawable(latex) == nil)
}

@Test func anAddressHoldsNoFormula() {
    let links = markdown("[a](/p/$id$/q \"title\") [b](/w/a_(1)/$x%20y$) ![c](/i/$y$.png \"t\")").runs
    #expect(links.compactMap(\.link?.absoluteString) == ["/p/$id$/q", "/w/a_(1)/$x%20y$"])
    #expect(links.compactMap(\.imageURL?.absoluteString) == ["/i/$y$.png"])
}

@Test func aLongFileOfFormulasIsReadAtOnce() {
    let text = String(repeating: "so $x$ and\n\n$$\ny = 1\n$$\n\n", count: 10_000)
    let start = ContinuousClock.now
    #expect(takeFormulas(text).formulas.count == 20_000)
    #expect(ContinuousClock.now - start < .seconds(3))
}
