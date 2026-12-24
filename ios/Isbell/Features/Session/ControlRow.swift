// In the reply box, what the agent is set to as it shows under its own input box: its mode, its model
// and effort; and, apart, how full its context is. Only what was read. A tap on the mode, or on pi's
// thinking level, which its ⇧Tab steps instead, presses the agent's own ⇧Tab once; one on the model
// opens the agent's /model menu. As
// web/src/features/session/composer-status.tsx.

import IsbellKit
import SwiftUI

struct ControlRow: View {
    let controls: ControlsModel
    /// The model its record names, for an agent that does not show it under its input box.
    let model: String?
    let status: AgentStatus
    /// A message is on its way to the agent.
    let sending: Bool
    let step: () -> Void
    let openModels: () -> Void
    let openTerminal: () -> Void

    private var busy: Bool { !ready || controls.menu.holds }
    private var ready: Bool { controls.ready(status) && !sending }

    var body: some View {
        let footer = controls.footer
        let effort = footer?.effort.map(effortName)
        HStack(spacing: 0) {
            if controls.unread {
                TerminalHint(text: "Can't read its state; see the", openTerminal: openTerminal)
                    .foregroundStyle(.secondary)
                    .padding(.leading, 6)
                    .layoutPriority(1)
            }
            if let mode = footer?.mode {
                let look = modeLook(mode)
                Button(action: step) {
                    HStack(spacing: 4) {
                        Text(look.name)
                        Image(systemName: "arrow.2.squarepath")
                            .imageScale(.small)
                            .opacity(0.6)
                            .symbolEffect(.rotate, isActive: controls.stepping)
                            .accessibilityHidden(true)
                    }
                    .foregroundStyle(look.ink)
                    .padding(.horizontal, 9)
                    .padding(.vertical, 6)
                    .background(look.ground, in: .rect(cornerRadius: 9))
                    .touchable()
                }
                .accessibilityLabel(Text("Mode: \(Text(look.name))"))
                .accessibilityHint(Text("Switches to the next mode"))
                .disabled(busy)
                .layoutPriority(1)
            }
            if let name = footer?.model ?? model {
                Button(action: openModels) {
                    HStack(spacing: 5) {
                        Text(verbatim: modelName(name)).truncationMode(.tail)
                        if footer?.mode != nil, let effort { Text(effort).foregroundStyle(.secondary).fixedSize() }
                    }
                    .padding(.horizontal, 6)
                    .touchable()
                }
                .accessibilityHint(Text("Choose a model"))
                // One still up, which could not be left, is opened again.
                .disabled(!ready || !controls.menu.can)
            }
            // pi's, which has no modes.
            if footer?.mode == nil, let effort {
                Button(action: step) { Text(effort).foregroundStyle(.primary).padding(.horizontal, 6).touchable() }
                    .accessibilityLabel(Text("Thinking level: \(Text(effort))"))
                    .accessibilityHint(Text("Switches to the next thinking level"))
                    .disabled(busy)
                    .fixedSize()
            }
        }
        .font(.subheadline)
        .lineLimit(1)
        .buttonStyle(.plain)
    }

    /// Plan in green, accept edits in violet, as Claude Code colours them.
    private func modeLook(_ mode: AgentMode) -> (name: LocalizedStringKey, ink: Color, ground: Color) {
        switch mode {
        case .auto: ("Auto", .primary, .clear)
        case .normal: ("Normal", .primary, .clear)
        case .edits: ("Accept edits", Palette.hues[4].letter, Palette.hues[4].ground)
        case .plan: ("Plan", Palette.hues[2].letter, Palette.hues[2].ground)
        case .bypass: ("Bypass permissions", Palette.danger, Palette.danger.opacity(0.12))
        }
    }
}

/// How hard the agent is to think, by its own word for it; one not known here stays as it is.
func effortName(_ effort: String) -> LocalizedStringKey {
    switch effort.lowercased() {
    case "off": "off"
    case "none": "none"
    case "minimal": "minimal"
    case "low": "low"
    case "medium": "medium"
    case "high": "high"
    case "xhigh": "xhigh"
    case "max": "max"
    default: "\(effort)"
    }
}

/// How full the agent's context is, where it shows that.
struct ContextRing: View {
    let context: ContextUse

    var body: some View {
        // Where pi itself starts to warn.
        let full = (context.used ?? 0) > 70
        HStack(spacing: 4) {
            Circle().stroke(lineWidth: 2.4).opacity(0.25)
                .overlay {
                    Circle().trim(from: 0, to: min(1, (context.used ?? 0) / 100))
                        .stroke(style: StrokeStyle(lineWidth: 2.4))
                        .rotationEffect(.degrees(-90))
                }
                .frame(width: 12, height: 12)
            Text(verbatim: share)
        }
        .font(.footnote.weight(full ? .semibold : .regular))
        .foregroundStyle(full ? AnyShapeStyle(Palette.warn) : AnyShapeStyle(.secondary))
        .fixedSize()
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text("\(share) of \(context.window) context used"))
    }

    private var share: String { context.used.map { "\(Int($0.rounded()))%" } ?? "?" }
}

/// What could not be read or done here, and the way to the terminal, where it can.
struct TerminalHint: View {
    let text: LocalizedStringKey
    let openTerminal: () -> Void

    var body: some View {
        HStack(spacing: 0) {
            Text(text)
            Button(action: openTerminal) {
                Text("Terminal").fontWeight(.medium).foregroundStyle(.tint).padding(.leading, 3).padding(.trailing, 8).touchable(.leading)
            }
            .buttonStyle(.plain)
            .fixedSize()
        }
        .font(.footnote)
    }
}

extension View {
    /// Room for a finger around what is smaller.
    func touchable(_ alignment: Alignment = .center) -> some View {
        frame(minWidth: 44, minHeight: 44, alignment: alignment).contentShape(.rect)
    }
}
