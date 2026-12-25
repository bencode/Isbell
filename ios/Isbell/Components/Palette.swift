// Isbell's colors, light and dark, as the web's tokens in web/src/styles.css: the ground of a page,
// what is raised on it, its lines, and the colors that say what a session does. Text keeps the
// system's colors.

import SwiftUI
import UIKit

enum Palette {
    /// The ground of a page.
    static let bg = adaptive(0xf3f0e8, 0x10151f)
    /// Cards and the rows of a list.
    static let raised = adaptive(0xfffdf8, 0x171d2a)
    /// What sits a step below a card: a tool's output, a label.
    static let raised2 = adaptive(0xece7db, 0x1f2737)
    static let line = adaptive(0xdcd5c4, 0x283143)
    /// A line that has to stand out: the one down a team.
    static let lineStrong = adaptive(0xc2b9a4, 0x39445a)
    /// Links, buttons, and an agent at work.
    static let accent = adaptive(0x1f4fd1, 0x8fb0ff)
    /// Under what is picked or marked.
    static let accentSoft = adaptive(0xe2e8fa, 0x1c2747)
    /// Finished, online, lines added.
    static let ok = adaptive(0x2f7d4f, 0x6fd39a)
    /// Asking, reconnecting.
    static let warn = adaptive(0x985a12, 0xe6b45e)
    /// Failed, lines removed, ending.
    static let danger = adaptive(0xb3261e, 0xf08a80)
    /// The ground and the line of a card that asks.
    static let ask = adaptive(0xfdf3dc, 0x221e16)
    static let askLine = adaptive(0xdcb56d, 0x6a5426)
    /// The names code gives its functions and fields.
    static let codeTitle = adaptive(0x7a3fb0, 0xc9a3f0)
    /// The faces of roles, as hues 0–4 in web/src/styles.css: a ground, and the letter on it.
    static let hues: [(ground: Color, letter: Color)] = [
        (adaptive(0xe3e9fb, 0x1d2a4d), adaptive(0x2449b8, 0x9db8ff)),
        (adaptive(0xf6e6d2, 0x3a2a17), adaptive(0x8a4d0e, 0xf0bd76)),
        (adaptive(0xdff0e6, 0x173226), adaptive(0x26704a, 0x7fdaa5)),
        (adaptive(0xf3e1ea, 0x3a1d2b), adaptive(0x93305f, 0xf1a2c6)),
        (adaptive(0xe8e3f6, 0x26203f), adaptive(0x5b3fa8, 0xbba8f5)),
    ]
}

/// Nonisolated, as SwiftUI resolves a color off the main thread too while it animates (#138).
private nonisolated func adaptive(_ light: UInt32, _ dark: UInt32) -> Color {
    Color(UIColor { $0.userInterfaceStyle == .dark ? rgb(dark) : rgb(light) })
}

private nonisolated func rgb(_ hex: UInt32) -> UIColor {
    UIColor(red: CGFloat(hex >> 16 & 0xff) / 255, green: CGFloat(hex >> 8 & 0xff) / 255, blue: CGFloat(hex & 0xff) / 255, alpha: 1)
}

extension View {
    /// A List or Form on the page's ground; its rows are raised with `.listRowBackground(Palette.raised)`.
    func paletteList() -> some View {
        scrollContentBackground(.hidden).background(Palette.bg)
    }
}
