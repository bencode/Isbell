// A pane's terminal, a session's or a shell's, full screen and dark, with the key bar under it, above the keyboard when it is
// up. It holds the pane while shown and lets it go when closed. What is said is pasted at the cursor,
// as is where each file sent from the corner landed. As web/src/shell/mobile/terminal.tsx.

import IsbellKit
import SwiftUI
import UIKit

struct TerminalScreen: View {
    @Environment(SpaceStore.self) private var store
    @Environment(\.scenePhase) private var phase
    @Environment(\.dismiss) private var dismiss
    let mid: String
    let title: String
    /// Which project and machine, and the agent where there is one, in a line.
    let place: String
    @State private var model: TerminalModel
    @State private var handle: TermHandle
    @State private var keyboard = false
    /// What is said into the terminal, pasted at its cursor.
    @State private var voice = VoiceInput()
    /// Files sent to the machine, each typed at the cursor once it lands there.
    @State private var attachments: Attachments

    init(mid: String, paneId: String, title: String, place: String) {
        self.mid = mid
        self.title = title
        self.place = place
        _model = State(initialValue: TerminalModel(mid: mid, paneId: paneId))
        let handle = TermHandle()
        _handle = State(initialValue: handle)
        _attachments = State(initialValue: Attachments(mid: mid) { [weak handle] path in
            handle?.paste(typedPath(path) + " ")
        })
    }

    init(placed: Placed) {
        self.init(mid: placed.session.mid, paneId: placed.session.paneId, title: placedTitle(placed),
                  place: placedWhere(placed))
    }

    var body: some View {
        NavigationStack {
            ZStack {
                TermView(model: model, space: store.space, handle: handle)
                    .padding(.horizontal, 6)
                overlay
            }
            .background(Color(hex: 0x0d121b))
            .safeAreaInset(edge: .bottom, spacing: 0) {
                VStack(spacing: 0) {
                    if let problem = voice.problem {
                        VoiceProblemLine(problem: problem)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(.horizontal, 12)
                            .padding(.top, 6)
                    }
                    if !attachments.items.isEmpty {
                        AttachmentChips(attachments: attachments).padding(.horizontal, 8)
                    }
                    KeyBar(live: model.phase == .open, keyboard: keyboard, press: handle.press,
                           toggleKeyboard: handle.toggleKeyboard, voice: voice, heard: handle.paste)
                }
                .background(Color(hex: 0x161c27))
            }
            .navigationTitle(title)
            .navigationSubtitle(Text("Terminal · \(place)"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button("Close", systemImage: "chevron.down") { dismiss() }
                }
                if takesFiles {
                    ToolbarItem(placement: .topBarTrailing) {
                        AttachMenu(attachments: attachments) { Label("Attach", systemImage: "paperclip") }
                            .disabled(model.phase != .open)
                    }
                }
            }
        }
        .preferredColorScheme(.dark)
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillShowNotification)) { _ in
            keyboard = true
        }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillHideNotification)) { _ in
            keyboard = false
        }
        .onChange(of: Resume(ready: ready, phase: model.phase)) { _, now in
            if now.ready { model.resume(store.space) }
        }
        .onChange(of: phase) { _, now in
            if now == .background { voice.discard() }
        }
        .onDisappear {
            voice.discard()
            model.close()
        }
    }

    private var ready: Bool { phase == .active && store.space.status == .open }

    /// The gateway of the pane's machine takes files.
    private var takesFiles: Bool {
        store.space.machines.first { $0.id == mid }?.state.caps.methods.contains("isbell.file.upload") ?? false
    }

    /// A lost terminal attaches again once it may and the app is ready for it.
    private struct Resume: Equatable {
        let ready: Bool
        let phase: TerminalModel.Phase
    }

    @ViewBuilder private var overlay: some View {
        switch model.phase {
        case .ended where model.waiting && !ready, .opening:
            Text("Opening the terminal…").font(.footnote.monospaced()).foregroundStyle(.secondary)
        case .open:
            EmptyView()
        case .ended:
            VStack(alignment: .leading, spacing: 12) {
                Text("Disconnected").font(.headline)
                if let error = model.error { Text(verbatim: error.msg).font(.footnote).foregroundStyle(.secondary) }
                Button("Reconnect") { model.reconnect(store.space) }.buttonStyle(.borderedProminent)
            }
            .padding(20)
            .frame(maxWidth: 320, alignment: .leading)
            .background(.regularMaterial, in: .rect(cornerRadius: 16))
        }
    }
}
