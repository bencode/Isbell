// A formula on a line of its own: in the middle, or moved sideways when it is wider than the page.

import IsbellKit
import SwiftUI

struct FormulaView: View {
    let formula: Formula
    let size: CGFloat
    let color: Color

    var body: some View {
        if let drawn = formulaImage(formula, size: size) {
            ScrollView(.horizontal) {
                Image(uiImage: drawn.image)
                    .foregroundStyle(color)
                    .accessibilityLabel(Text(verbatim: formula.source))
                    .contentShape(.rect)
                    .contextMenu {
                        Button("Copy", systemImage: "doc.on.doc") { UIPasteboard.general.string = formula.source }
                    }
            }
            .defaultScrollAnchor(.center, for: .alignment)
            .scrollBounceBehavior(.basedOnSize, axes: .horizontal)
            .scrollIndicators(.hidden)
        } else {
            Text(verbatim: formula.source)
                .font(.system(size: size))
                .foregroundStyle(color)
                .textSelection(.enabled)
        }
    }
}
