// A call with a session's agent, full screen as a phone call is: who is called, where the call is,
// what is being heard or was said, and the buttons to hang up and to be done speaking. Its sketch is
// priv/design/ios-voice-call-2026-12-07.html.

import IsbellKit
import SwiftUI

struct CallView: View {
    @Environment(SpaceStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var model: CallModel

    init(mid: String, paneId: String) {
        _model = State(initialValue: CallModel(mid: mid, paneId: paneId))
    }

    var body: some View {
        let placed = placedOf(store, mid: model.mid, paneId: model.paneId)
        VStack(spacing: 0) {
            if let placed { who(placed) }
            stateLine(placed?.session.status)
                .padding(.top, 16)
            if model.phase == .listening {
                Levels(levels: model.levels, ink: Palette.ok)
                    .frame(width: 120, height: 30)
                    .padding(.top, 12)
            }
            words.padding(.top, 16)
            Spacer(minLength: 12)
            if let problem = model.problem { problemLine(problem).padding(.bottom, 12) }
            buttons
        }
        .padding(.horizontal, 24)
        .padding(.top, 36)
        .padding(.bottom, 12)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Palette.bg)
        .task { model.start(store, token: store.prefs.callToken) }
        .onChange(of: model.phase) { _, now in
            // Hung up, or the session gone: the call closes, unless it has something to say.
            if now == .ended && model.problem == nil { dismiss() }
        }
    }

    private func who(_ placed: Placed) -> some View {
        VStack(spacing: 6) {
            RoleAvatar(name: placedTitle(placed), status: placed.session.status, size: 64, ground: Palette.bg)
            Text(verbatim: placedTitle(placed)).font(.title3.weight(.semibold)).lineLimit(1).padding(.top, 6)
            Text(verbatim: placedWhere(placed)).font(.caption).foregroundStyle(.secondary).lineLimit(1)
        }
    }

    private func stateLine(_ status: AgentStatus?) -> some View {
        HStack(spacing: 8) {
            Text(stateText(status)).fontWeight(.semibold).foregroundStyle(stateColor(status))
            if model.phase != .ended {
                TimelineView(.periodic(from: model.phaseSince, by: 1)) { context in
                    let seconds = max(0, Int(context.date.timeIntervalSince(model.phaseSince)))
                    Text(verbatim: "\(seconds / 60):\(String(format: "%02d", seconds % 60))")
                        .font(.caption.monospaced())
                        .foregroundStyle(.secondary)
                }
            }
        }
        .font(.subheadline)
    }

    private func stateText(_ status: AgentStatus?) -> LocalizedStringKey {
        switch model.phase {
        case .connecting: "Calling…"
        case .listening: "Listening"
        case .sending: "Sending…"
        case .waiting: status == .blocked ? "Waiting for your answer" : "It is working"
        case .ended: "Call ended"
        }
    }

    private func stateColor(_ status: AgentStatus?) -> Color {
        switch model.phase {
        case .listening: Palette.ok
        case .waiting where status == .blocked: Palette.warn
        case .ended: .secondary
        default: Palette.accent
        }
    }

    /// While listening, what is heard; otherwise what was last said.
    @ViewBuilder private var words: some View {
        if model.phase == .listening {
            Text("\(Text(verbatim: model.hearing.settled))\(Text(verbatim: model.hearing.forming).foregroundStyle(.secondary))")
                .font(.title3)
                .multilineTextAlignment(.center)
                .frame(maxWidth: .infinity)
        } else if let said = model.said {
            VStack(alignment: .leading, spacing: 3) {
                Text("You said").font(.caption).foregroundStyle(.tertiary)
                Text(verbatim: said).font(.subheadline).foregroundStyle(.secondary)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 12)
            .padding(.vertical, 9)
            .background(Palette.raised, in: .rect(cornerRadius: 12))
        }
    }

    private func problemLine(_ problem: CallModel.Problem) -> some View {
        Group {
            switch problem {
            case .denied: Text("The microphone is not allowed")
            case .unknownToken: Text("The call token is not known; check it in Settings")
            case .failed(let message): Text(verbatim: message)
            }
        }
        .font(.footnote)
        .foregroundStyle(Palette.danger)
        .multilineTextAlignment(.center)
    }

    private var buttons: some View {
        HStack {
            Spacer()
            if model.phase == .ended {
                round("Close", systemImage: "xmark", fill: Palette.raised2, ink: .primary) { dismiss() }
            } else {
                round("Hang Up", systemImage: "phone.down.fill", fill: Palette.danger, ink: .white) {
                    model.hangUp(store)
                }
                Spacer()
                round("Done Speaking", systemImage: "arrow.up", fill: model.phase == .listening ? Palette.ok : Palette.raised2,
                      ink: model.phase == .listening ? .white : .secondary) {
                    model.doneSpeaking()
                }
                .disabled(model.phase != .listening)
            }
            Spacer()
        }
    }

    private func round(_ title: LocalizedStringKey, systemImage: String, fill: Color, ink: Color,
                       action: @escaping () -> Void) -> some View
    {
        Button(action: action) {
            VStack(spacing: 6) {
                Image(systemName: systemImage)
                    .font(.system(size: 24, weight: .semibold))
                    .foregroundStyle(ink)
                    .frame(width: 66, height: 66)
                    .background(fill, in: .circle)
                Text(title).font(.caption).foregroundStyle(.secondary)
            }
        }
        .buttonStyle(.plain)
    }
}
