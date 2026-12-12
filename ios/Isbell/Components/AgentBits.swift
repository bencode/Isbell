// Small pieces of how an agent shows, wherever it does: the mark of a lead, its status dot, and how
// long it has stood as it does.

import IsbellKit
import SwiftUI

/// Marks the agent a team is led by.
struct LeadMark: View {
    var body: some View {
        Text("Lead")
            .font(.system(size: 10, weight: .semibold))
            .textCase(.uppercase)
            .foregroundStyle(Palette.accent)
            .padding(.horizontal, 5)
            .padding(.vertical, 1)
            .background(Palette.accentSoft, in: .rect(cornerRadius: 5))
    }
}

struct StatusDot: View {
    let status: AgentStatus

    var body: some View {
        Group {
            switch status {
            case .blocked: Circle().fill(Palette.warn)
            case .done: Circle().fill(Palette.ok)
            case .working: Circle().fill(Palette.accent)
            case .idle, .unknown: Circle().strokeBorder(.secondary, lineWidth: 1.5)
            }
        }
        .frame(width: 8, height: 8)
        .accessibilityHidden(true)
    }
}

/// How long ago, by the gateway's clock, refreshed every 30 s.
struct Elapsed: View {
    let since: UInt64

    var body: some View {
        TimelineView(.periodic(from: .now, by: 30)) { context in
            Text(verbatim: elapsed(since, now: context.date))
        }
    }
}

/// As web/src/utils/time.ts `since`: 3s, 1m, 2h, 4d.
func elapsed(_ ms: UInt64, now: Date) -> String {
    let s = max(0, Int((now.timeIntervalSince1970 * 1000 - Double(ms)) / 1000))
    if s < 60 { return "\(s)s" }
    if s < 3600 { return "\(s / 60)m" }
    if s < 86_400 { return "\(s / 3600)h" }
    return "\(s / 86_400)d"
}
