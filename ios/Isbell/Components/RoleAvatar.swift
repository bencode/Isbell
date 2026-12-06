// An agent's face: the first letter of its name on one of five hues the name picks, with its status
// at the corner. The same name has the same face everywhere, as web/src/components/role-avatar.

import IsbellKit
import SwiftUI

struct RoleAvatar: View {
    let name: String
    let status: AgentStatus
    var size: CGFloat = 30
    /// What it sits on, which rings its status off the face.
    var ground: Color = Palette.raised

    var body: some View {
        let hue = Palette.hues[hueOf(name)]
        Text(verbatim: initial(name))
            .font(.system(size: size * 0.43, weight: .bold))
            .foregroundStyle(hue.letter)
            .frame(width: size, height: size)
            .background(hue.ground, in: .circle)
            .overlay(alignment: .bottomTrailing) {
                // As drawn at 30 pt, and scaled with the face, so a small one stays readable.
                StatusDot(status: status)
                    .padding(2)
                    .background(ground, in: .circle)
                    .offset(x: 3, y: 3)
                    .scaleEffect(size / 30, anchor: .bottomTrailing)
            }
            .accessibilityHidden(true)
    }
}

/// As the web's: the sum of the name's code points, of five.
private func hueOf(_ name: String) -> Int {
    Int(name.unicodeScalars.reduce(UInt64(0)) { $0 + UInt64($1.value) } % 5)
}

private func initial(_ name: String) -> String {
    name.trimmingCharacters(in: .whitespacesAndNewlines).first.map { String($0).uppercased() } ?? "·"
}
