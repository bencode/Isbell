// Over the Agents list: how many agents stand in each state. A tap on one lists those alone, a tap on it
// again all. One line, moved sideways where it is too narrow; those that wait come first.
// As web/src/shell/mobile/agent-filters.tsx.

import IsbellKit
import SwiftUI

struct LaneFilters: View {
    let counts: [Lane: Int]
    @Binding var lane: Lane?

    var body: some View {
        ScrollView(.horizontal) {
            HStack(spacing: 5) {
                ForEach(Lane.allCases, id: \.self) { button($0) }
            }
            .padding(.horizontal, 16)
        }
        .scrollIndicators(.hidden)
        .scrollBounceBehavior(.basedOnSize, axes: .horizontal)
        // To the page's edges, past its own margin.
        .padding(.horizontal, -16)
    }

    private func button(_ which: Lane) -> some View {
        let on = lane == which
        let count = counts[which] ?? 0
        return Button { lane = on ? nil : which } label: {
            HStack(spacing: 5) {
                if on {
                    Image(systemName: "xmark").font(.system(size: 9, weight: .bold)).foregroundStyle(Palette.bg).accessibilityHidden(true)
                } else {
                    StatusDot(status: which.status).opacity(count > 0 ? 1 : 0.45)
                }
                Text(which.name).foregroundStyle(on ? Palette.bg : count > 0 ? Color.secondary : Color(.tertiaryLabel))
                Text(verbatim: "\(count)").monospacedDigit().fontWeight(on || count > 0 ? .semibold : .regular)
                    .foregroundStyle(on ? Palette.bg : count > 0 ? Color.primary : Color(.tertiaryLabel))
            }
            .font(.footnote.weight(on ? .semibold : .regular))
            .lineLimit(1)
            .padding(.horizontal, 9)
            .frame(minHeight: 34)
            .background(on ? Color.primary : Palette.raised, in: .capsule)
            // A finger's size.
            .padding(.vertical, 5)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(on ? .isSelected : [])
    }
}

private extension Lane {
    var name: LocalizedStringKey {
        switch self {
        case .asking: "Waiting"
        case .running: "Running"
        case .finished: "Just finished"
        case .standing: "Idle"
        }
    }

    var status: AgentStatus {
        switch self {
        case .asking: .blocked
        case .running: .working
        case .finished: .done
        case .standing: .idle
        }
    }
}
