// A menu over the chat, right above the reply box: what `@` offers. It takes no room of its own, so
// the chat stays where it is as it comes and goes, and grows up from the box no farther than the
// room it is given, its rows scrolling where they do not fit.

import SwiftUI

extension View {
    /// `menu` over what is above this view, at most `height` high.
    func menuAbove(height: CGFloat, @ViewBuilder _ menu: () -> some View) -> some View {
        overlay(alignment: .top) { Above(height: height) { menu() } }
    }
}

/// Puts what it holds above its own place, where it is no height at all.
private struct Above: Layout {
    let height: CGFloat

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        CGSize(width: proposal.width ?? 0, height: 0)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        for view in subviews {
            view.place(at: CGPoint(x: bounds.minX, y: bounds.minY - 6), anchor: .bottomLeading,
                       proposal: ProposedViewSize(width: bounds.width, height: height))
        }
    }
}

/// The menu's frame: `head` and `foot` stay, the rows between them scroll where they do not fit, from
/// the top again for each new `key`.
struct ComposerMenu<Head: View, Rows: View, Foot: View>: View {
    let key: String
    @ViewBuilder let head: Head
    @ViewBuilder let rows: Rows
    @ViewBuilder let foot: Foot

    var body: some View {
        VStack(spacing: 0) {
            head
            ViewThatFits(in: .vertical) {
                list
                ScrollView { list }.scrollDismissesKeyboard(.never).id(key)
            }
            foot
        }
        .frame(maxWidth: .infinity)
        .background(Palette.raised)
        .clipShape(.rect(cornerRadius: 16))
        .overlay { RoundedRectangle(cornerRadius: 16).strokeBorder(Palette.lineStrong) }
        .shadow(color: .black.opacity(0.16), radius: 12, y: 4)
        // A tap between the rows does not go through to the chat, which would put the keyboard away.
        .contentShape(.rect)
        .onTapGesture {}
    }

    private var list: some View {
        VStack(alignment: .leading, spacing: 0) { rows }.padding(4).frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// A row of the menu, high enough for a finger.
struct ComposerMenuRow<Content: View>: View {
    let action: () -> Void
    @ViewBuilder let content: Content

    var body: some View {
        Button(action: action) {
            HStack(spacing: 8) { content }
                .lineLimit(1)
                .padding(.horizontal, 10)
                .padding(.vertical, 6)
                .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                .contentShape(.rect(cornerRadius: 10))
        }
        .buttonStyle(PressedRow())
    }
}

private struct PressedRow: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .background(configuration.isPressed ? Palette.raised2 : .clear, in: .rect(cornerRadius: 10))
    }
}
