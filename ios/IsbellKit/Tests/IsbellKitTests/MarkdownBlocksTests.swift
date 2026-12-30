import Foundation
import Testing

@testable import IsbellKit

/// A block in short: its quotes, its lists, its mark, what it is, its words.
private func short(_ block: MarkdownBlock) -> String {
    let mark = switch block.mark {
    case .bullet: "• "
    case .number(let n): "\(n). "
    case .task(let done): done ? "[x] " : "[ ] "
    case nil: ""
    }
    let words = String(block.text.characters)
    let shown = switch block.kind {
    case .paragraph: words
    case .heading(let level): "h\(level) \(words)"
    case .rule: "---"
    case .code(let language): "code(\(language ?? "")) \(words)"
    case .table(let rows): rows.map { $0.map { String($0.characters) }.joined(separator: "|") }.joined(separator: "/")
    case .formula(let formula): "math \(formula.latex)"
    }
    return String(repeating: ">", count: block.quote) + String(repeating: "  ", count: block.lists.count) + mark + shown
}

private func read(_ text: String) -> [String] { markdownBlocks(markdown(text)).map(short) }

@Test func headingsParagraphsAndRules() {
    #expect(read("# One\n\ntwo\nlines\n\n---\n\n###### six") == ["h1 One", "two lines", "---", "h6 six"])
    #expect(read("") == [])
}

@Test func aBreakInALineStaysInItsParagraph() {
    #expect(read("one\\\ntwo  \nthree") == ["one\u{2028}two\u{2028}three"])
}

@Test func listsInListsAndWhatIsInAnItem() {
    #expect(read("- a\n\n  more\n  - b\n\n    ```sh\n    ls\n    ```\n- c") == [
        "  • a", "  more", "    • b", "    code(sh) ls", "  • c",
    ])
}

@Test func numbersKnowTheLastOfTheirList() {
    #expect(read("9. a\n   1. in\n10. b\n\ntext\n\n1. other") == [
        "  9. a", "    1. in", "  10. b", "text", "  1. other",
    ])
    let blocks = markdownBlocks(markdown("9. a\n\n   more\n   - in\n10. b\n\ntext"))
    #expect(blocks.map(\.lists) == [[10], [10], [10, nil], [10], []])
}

@Test func tasksHaveABoxAndNoDot() {
    #expect(read("- [x] done\n- [ ] not\n- [X] too\n- [link](a) x\n1. [x] numbered") == [
        "  [x] done", "  [ ] not", "  [x] too", "  • link x", "  [x] numbered",
    ])
    // Only at the start of an item.
    #expect(read("[x] words\n\n- a\n\n  [x] b") == ["[x] words", "  • a", "  [x] b"])
}

@Test func anItemThatStartsWithNoWordsHasItsMarkBeforeIt() {
    #expect(read("1. ```sh title=\"a b\"\n   ls\n   ```\n2. b") == ["  1. ", "  code(sh) ls", "  2. b"])
    #expect(read("- | a |\n  |---|\n  | 1 |\n\n  after") == ["  • ", "  a/1", "  after"])
    #expect(read("1. - a\n   - b\n\n   after\n2. c") == ["  1. ", "    • a", "    • b", "  after", "  2. c"])
}

@Test func quotesHoldWhatIsInThem() {
    #expect(read("> a\n>\n> - b\n>\n> > c\n>\n> ```\n> d\n> ```") == [">a", ">  • b", ">>c", ">code() d"])
}

@Test func codeIsKeptAsWritten() {
    #expect(read("```ts\nlet a = 1\n\n  // [x] b\n```") == ["code(ts) let a = 1\n\n  // [x] b"])
    #expect(read("```\nnever closed") == ["code() never closed"])
}

@Test func anEmptyCellKeepsItsPlace() {
    #expect(read("| a | b | c |\n|---|---|---|\n| | 2 | |\n| 3 | | |") == ["a|b|c/|2|/3||"])
    #expect(read("| a |\n|---|\n| 1 |\n\nand\n\n| b |\n|---|\n| 2 |") == ["a/1", "and", "b/2"])
}

@Test func aRowOfEmptyCellsKeepsItsPlace() {
    #expect(read("| a | b |\n|---|---|\n| | |\n| 1 | 2 |") == ["a|b/|/1|2"])
}

@Test func htmlIsLeftOutAndTheWordsInItKept() {
    #expect(read("a <b>bold</b> c\n\n<div>\nblock\n</div>\n\n<!-- x -->\n\nend") == ["a bold c", "end"])
}

@Test func anImageIsTheWordsForIt() {
    #expect(read("see ![the lake](lake.png) here\n\n![](none.png)\n\n![](a.png)![](a.png)") == ["see the lake here"])
}

@Test func imagesAreKeptWithoutWordsWhereTheyShow() {
    let text = markdown("![](none.png)\n\nsee ![the lake](a/lake.png)\n\n| a |\n|---|\n| ![](https://x.com/t.png) |")
    let blocks = markdownBlocks(text, images: true)
    #expect(blocks.map { String($0.text.characters) } == ["\u{FFFC}", "see the lake", ""])
    #expect(blocks.map { $0.images.map(\.absoluteString) } == [["none.png"], ["a/lake.png"], ["https://x.com/t.png"]])
}

@Test func aLongFileIsCutAtHeadingsWhereItCanBe() {
    let words = String(repeating: "word ", count: 100)
    func cut(_ text: String) -> [Int] { markdownSections(markdownBlocks(markdown(text))).map(\.count) }
    #expect(cut("") == [])
    #expect(cut("# a\n\nb\n\n# c") == [3])
    #expect(cut(String(repeating: "# a\n\n\(words)\n\n", count: 7)) == [6, 6, 2])
    #expect(cut(String(repeating: "\(words)\n\n", count: 10)) == [8, 2])
    // At each, where a link goes to one.
    #expect(cut("# a\n\n[to c](#c)\n\n# c") == [2, 1])
    #expect(cut("# a\n\n| x |\n|---|\n| [to c](#c) |\n\n# c") == [2, 1])
    #expect(cut("# a\n\n[c](c.md#c)\n\n# c") == [3])
}

@Test func aHeadingIsFoundByTheNameGitHubGivesIt() {
    let sections = markdownSections(markdownBlocks(markdown("""
    [before](#again)

    # The End, of `it`!

    ## 安装 step_2

    > ## Again

    ## Again

    ## Again
    """)))
    func at(_ id: String) -> Int? { sectionOf(id, in: sections) }
    #expect(at("the-end-of-it") == 1)
    #expect(at("The-End-of-it") == 1)
    #expect(at("安装-step_2") == 2)
    #expect(["again", "again-1", "again-2"].map(at) == [3, 4, 5])
    #expect(at("again-3") == nil)
    #expect(at("before") == nil)
}

@Test func wordsKeepTheirLooksAndLinks() {
    let block = markdownBlocks(markdown("**b** `c` ~~d~~ [e](https://x.com)"))[0]
    let looks = block.text.runs.compactMap { run in
        run.inlinePresentationIntent.map { "\(String(block.text[run.range].characters)) \($0.rawValue)" }
            ?? run.link?.absoluteString
    }
    #expect(looks == ["b 2", "c 4", "d 32", "https://x.com"])
}

@Test func aFormulaOnItsOwnLineIsABlockWhereItsWordsAre() {
    #expect(read("So $$a$$ holds") == ["So", "math a", "holds"])
    #expect(read("$$\na\n= b\n$$") == ["math a = b"])
    #expect(read("1. one $$a$$\n2. two") == ["  1. one", "  math a", "  2. two"])
    #expect(read("$$a$$\n---\nnext") == ["math a", "---", "next"])
    #expect(read("- $$a$$") == ["  • ", "  math a"])
    #expect(read("> so $$a\n> = b$$") == [">so", ">math a = b"])
    #expect(read("$$a$$$$a$$") == ["math a", "math a"])
    #expect(read("```math\nx\n^2\n```") == ["math x\n^2"])
}

@Test func aFormulaAmongWordsOrInATableStaysThere() {
    #expect(read("a $x$ b") == ["a \u{FFFC} b"])
    #expect(read("## The \\[x\\] law") == ["h2 The \u{FFFC} law"])
    let blocks = markdownBlocks(markdown("| a | b |\n|---|---|\n| $|x|$ | $$y$$ |"))
    guard case .table(let rows) = blocks.first?.kind else { Issue.record("no table"); return }
    #expect(rows[1].map { $0.runs.first?[FormulaAttribute.self]?.latex } == ["|x|", "y"])
}
