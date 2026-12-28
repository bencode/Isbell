// The turns read, from where they begin, then what was sent that the record does not have yet: it
// opens at the end and stays there as the agent adds to it, or as the keyboard or a taller reply box
// covers more of it, unless scrolled up, when a pill says
// there is more below; what is sent goes to the end. Reading earlier turns keeps the turn in view
// where it was. Dragging the turns down takes the keyboard with them. As
// web/src/features/session/use-chat-follow.ts and conversation.tsx.

import IsbellKit
import SwiftUI

struct ChatList: View {
    let model: ChatModel
    let mid: String
    let kind: String?
    /// What the agent is doing, for a live session; nil for one that has ended.
    let live: (status: AgentStatus, since: UInt64)?
    let earlier: () -> Void
    @State private var position = ScrollPosition(edge: .bottom)
    @State private var atEnd = true
    @State private var more = false
    /// The turn in view as earlier ones are read, to keep in view after.
    @State private var kept: String?

    var body: some View {
        let turns = model.turns ?? []
        ScrollView {
            // Not lazy: opening at the end of estimated heights can land past the content.
            VStack(alignment: .leading, spacing: 0) {
                top(turns)
                ForEach(Array(turns.enumerated()), id: \.element.id) { i, turn in
                    let last = i == turns.count - 1
                    TurnView(turn: turn, before: i > 0 ? turns[i - 1].at : 0, mid: mid, kind: kind,
                             working: last && live?.status == .working ? live?.since : nil,
                             asking: last && live?.status == .blocked)
                }
                ForEach(model.pending, id: \.at) { sent in
                    VStack(alignment: .trailing, spacing: 6) {
                        You(asked: sent.asked, mid: mid, at: sent.at).opacity(0.75)
                        Text("Sent · waiting for the record").font(.caption2.monospaced()).foregroundStyle(.tertiary)
                    }
                    .frame(maxWidth: .infinity, alignment: .trailing)
                    .padding(.bottom, 16)
                }
                if let error = model.error {
                    Text(verbatim: error.msg).font(.footnote).foregroundStyle(.red)
                }
            }
            .padding(16)
            // As wide as the screen: a code block or a long line scrolls on its own.
            .containerRelativeFrame(.horizontal)
            .scrollTargetLayout()
        }
        .scrollPosition($position)
        .scrollDismissesKeyboard(.interactively)
        .defaultScrollAnchor(.bottom, for: .initialOffset)
        .defaultScrollAnchor(.bottom, for: .sizeChanges)
        .onScrollGeometryChange(for: Place.self, of: Place.init) { was, now in
            // The anchor holds the end as more is covered, but loses it when a question takes the place of
            // a tall reply box.
            if was.end, !now.end, now.covered > was.covered || now.room < was.room {
                withAnimation { position.scrollTo(edge: .bottom) }
                return
            }
            atEnd = now.end
            if now.end { more = false }
        }
        .onScrollPhaseChange { _, phase in
            if phase != .idle { model.scrolled = true }
        }
        .onChange(of: model.end) { was, _ in
            // The first read opens at the end by itself.
            guard was > 0 else { return }
            if atEnd {
                withAnimation { position.scrollTo(edge: .bottom) }
            } else {
                more = true
            }
        }
        .onChange(of: model.pending.count) { was, now in
            // Just sent: to see it go in.
            if now > was { withAnimation { position.scrollTo(edge: .bottom) } }
        }
        .onChange(of: turns.first?.id) {
            guard let kept else { return }
            position.scrollTo(id: kept, anchor: .top)
            self.kept = nil
        }
        .overlay(alignment: .bottom) {
            if more {
                Button {
                    withAnimation { position.scrollTo(edge: .bottom) }
                } label: {
                    Label("New below", systemImage: "arrow.down").font(.footnote.weight(.medium))
                }
                .buttonStyle(.borderedProminent)
                .buttonBorderShape(.capsule)
                .padding(.bottom, 10)
            }
        }
    }

    /// Where the turns read begin: the session's start, or a button reading the turns before.
    @ViewBuilder private func top(_ turns: [ChatTurn]) -> some View {
        Group {
            if model.atStart {
                Divided { Text("Start of the session") }
            } else {
                Button {
                    // A turn cut at its start is read whole with the part before, under another id.
                    kept = turns.first { $0.you != nil }?.id
                    earlier()
                } label: {
                    Text(model.paging ? "Reading earlier turns…" : "Show earlier turns")
                }
                .buttonStyle(.bordered)
                .buttonBorderShape(.capsule)
                .controlSize(.small)
                .disabled(model.paging)
            }
        }
        .font(.caption)
        .foregroundStyle(.tertiary)
        .frame(maxWidth: .infinity)
        .padding(.bottom, 18)
    }
}

/// Where the turns are scrolled to.
private struct Place: Equatable {
    /// The top of what shows, under the bar.
    let top: CGFloat
    /// How much shows, between the bar and what covers the bottom.
    let room: CGFloat
    /// How much the reply box and the keyboard cover.
    let covered: CGFloat
    let height: CGFloat

    init(_ scroll: ScrollGeometry) {
        top = scroll.contentOffset.y + scroll.contentInsets.top
        room = scroll.containerSize.height
        covered = scroll.contentInsets.bottom
        height = scroll.contentSize.height
    }

    var end: Bool { top + room >= height - 24 }
}
