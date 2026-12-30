// Small pieces of how an agent shows, wherever it does: the mark of a lead, its status dot, and how
// long it has stood as it does.

import IsbellKit
import SwiftUI
import UIKit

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

/// How long an agent has stood as it does, told apart at a glance down a list: a ring turning while it
/// works, a dot while what it finished is unseen, in the colour of asking while it asks: its row says so in
/// words, and has no room to twice. As web/src/features/session/session-time.tsx `StateTime`.
struct StateTime: View {
    let session: Session
    /// The look of one that asks for no notice.
    var faint: HierarchicalShapeStyle = .tertiary

    var body: some View {
        TimelineView(.periodic(from: .now, by: 30)) { context in
            let time = elapsed(session.statusSince, now: context.date)
            HStack(spacing: 5) {
                switch session.status {
                case .working:
                    TurningRing().accessibilityHidden(true)
                    Text(verbatim: time).foregroundStyle(Palette.accent)
                case .blocked:
                    Text(verbatim: time).fontWeight(.semibold).foregroundStyle(Palette.warn)
                case .done where session.unread:
                    Circle().fill(Palette.ok).frame(width: 7, height: 7).accessibilityHidden(true)
                    Text(verbatim: time)
                case .done, .idle, .unknown:
                    Text(verbatim: time).foregroundStyle(faint)
                }
            }
            .lineLimit(1)
        }
    }
}

/// Turned by Core Animation, which costs the app nothing; drawn anew for each turn, a few of them would
/// keep the phone busy for as long as the list shows.
private struct TurningRing: UIViewRepresentable {
    func makeUIView(context: Context) -> UIView {
        let view = UIView()
        let box = CGRect(x: 0, y: 0, width: 9, height: 9)
        for end in [1, 0.25] {
            let ring = CAShapeLayer()
            ring.frame = box
            ring.path = CGPath(ellipseIn: box, transform: nil)
            ring.fillColor = nil
            ring.lineWidth = 1.5
            ring.strokeEnd = end
            view.layer.addSublayer(ring)
        }
        return view
    }

    func updateUIView(_ view: UIView, context: Context) {
        let style: UIUserInterfaceStyle = context.environment.colorScheme == .dark ? .dark : .light
        let color = UIColor(Palette.accent).resolvedColor(with: UITraitCollection(userInterfaceStyle: style))
        let rings = (view.layer.sublayers ?? []).compactMap { $0 as? CAShapeLayer }
        rings.first?.strokeColor = color.withAlphaComponent(0.25).cgColor
        guard let arc = rings.last else { return }
        arc.strokeColor = color.cgColor
        if context.environment.accessibilityReduceMotion {
            arc.removeAllAnimations()
        } else if arc.animation(forKey: "turn") == nil {
            let turn = CABasicAnimation(keyPath: "transform.rotation.z")
            turn.byValue = 2 * Double.pi
            turn.duration = 1
            turn.repeatCount = .infinity
            // Kept while the app is behind or the row is off the screen.
            turn.isRemovedOnCompletion = false
            arc.add(turn, forKey: "turn")
        }
    }

    func sizeThatFits(_ proposal: ProposedViewSize, uiView: UIView, context: Context) -> CGSize? {
        CGSize(width: 9, height: 9)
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
