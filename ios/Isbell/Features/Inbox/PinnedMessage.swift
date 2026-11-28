// The message a chat was opened from, pinned over it: what it says, its task, and the latest reply;
// tapped, all of it. As web/src/shell/mobile/inbox/pinned.tsx.

import IsbellKit
import SwiftUI

struct PinnedMessage: View {
    @Environment(SpaceStore.self) private var store
    let mid: String
    let id: Int64
    let unpin: () -> Void
    @State private var open = false

    var body: some View {
        // As the book has it now; gone from it, nothing.
        if let message = store.space.messages[mid]?.messages.first(where: { $0.id == id }) {
            card(message)
        }
    }

    private func card(_ message: MessageEntry) -> some View {
        let asking = asksYou(message)
        return HStack(alignment: .top, spacing: 10) {
            KindMark(kind: message.kind)
            VStack(alignment: .leading, spacing: 4) {
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Text(verbatim: message.title ?? message.text ?? "")
                        .font(.subheadline.weight(.semibold))
                        .lineLimit(open ? nil : 2)
                    if let task = message.task {
                        NavigationLink(value: TaskRoute(mid: mid, id: task)) {
                            Text(verbatim: "T\(task)").font(.caption.monospaced())
                        }
                    }
                }
                if message.title != nil, let text = message.text {
                    Text(verbatim: text).font(.footnote).foregroundStyle(.secondary).lineLimit(open ? nil : 3)
                }
                if let reply = message.replies.last {
                    Text(verbatim: "↳ \(reply.role.map { "\($0): " } ?? "")\(reply.text)")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                        .lineLimit(open ? nil : 2)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            Button("Unpin", systemImage: "xmark", action: unpin)
                .labelStyle(.iconOnly)
                .font(.footnote.weight(.semibold))
                .foregroundStyle(.secondary)
        }
        .padding(12)
        .frame(maxHeight: open ? 320 : nil)
        .background(asking ? Palette.ask : Palette.raised, in: .rect(cornerRadius: 12))
        .overlay { RoundedRectangle(cornerRadius: 12).strokeBorder(asking ? Palette.askLine : Palette.line, lineWidth: 0.5) }
        .contentShape(.rect(cornerRadius: 12))
        .onTapGesture { withAnimation { open.toggle() } }
        .padding(.horizontal, 12)
        .padding(.top, 4)
    }
}
