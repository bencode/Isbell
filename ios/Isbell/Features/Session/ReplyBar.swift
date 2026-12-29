// A reply to the agent, typed as into its terminal, with the files added for it where its machine
// takes them: their paths there follow the words. While it works and nothing is written, the button
// stops it with the key it stops on. What is said goes under what is written, on a line of its own.
// All in one box: what is written, and under it a row of the buttons and what the agent is set to.
// As web/src/features/session/composer.tsx.

import IsbellKit
import SwiftUI

struct ReplyBar: View {
    @Environment(SpaceStore.self) private var store
    @Environment(\.dynamicTypeSize) private var typeSize
    @ScaledMetric(relativeTo: .footnote) private var line = 18
    /// A line of what is written, with the room around it.
    @ScaledMetric(relativeTo: .body) private var written = 38
    let session: Session
    /// The message pinned over the conversation, by its number: what is sent answers it.
    let about: Int64?
    /// The path of its project, whose skills it has.
    let project: String
    /// What is written stays while the agent asks and the bar is away, and after the page is left.
    let draft: Draft
    /// The page's: what is said still lands while the agent asks.
    let voice: VoiceInput
    let controls: ControlsModel
    /// The model its record names.
    let model: String?
    /// The page is in front.
    let front: @MainActor () -> Bool
    /// Where the conversation begins, on the screen: a menu above the box goes no higher.
    let top: CGFloat
    let openTerminal: () -> Void
    let onSent: (String) -> Void
    @State private var stopping = false
    /// Where the caret is, which says what is being typed.
    @State private var selection: TextSelection?
    @FocusState private var writing: Bool
    @State private var files = MentionFiles()
    /// Where the box begins, on the screen.
    @State private var boxTop: CGFloat = 0
    @State private var error: CallError?

    var body: some View {
        let attachments = draft.attachments
        VStack(alignment: .leading, spacing: 6) {
            if let error {
                Text(verbatim: error.msg).font(.footnote).foregroundStyle(.red).padding(.horizontal, 8)
            }
            if let problem = voice.problem { VoiceProblemLine(problem: problem).padding(.horizontal, 8) }
            switch controls.problem {
            case .stuck:
                TerminalHint(text: "Not switched; see the", openTerminal: openTerminal)
                    .foregroundStyle(.red)
                    .padding(.horizontal, 8)
                    // Its target is taller than the line, unless that is large.
                    .padding(.vertical, min(0, line / 2 - 22))
            case .failed(let error):
                Text(verbatim: error.msg).font(.footnote).foregroundStyle(.red).padding(.horizontal, 8)
            case nil: EmptyView()
            }
            if controls.menu.problem == .stillUp, !controls.menu.panel {
                TerminalHint(text: "Its model menu is still open; see the", openTerminal: openTerminal)
                    .foregroundStyle(.red)
                    .padding(.horizontal, 8)
                    .padding(.vertical, min(0, line / 2 - 22))
            }
            VStack(alignment: .leading, spacing: 0) {
                if !attachments.items.isEmpty {
                    AttachmentChips(attachments: attachments).padding(.horizontal, 12).padding(.top, 4)
                }
                words
                // Large, they would leave each other no room.
                let apart = typeSize >= .xxLarge
                if apart { settings.padding(.leading, 6).dynamicTypeSize(...DynamicTypeSize.accessibility2) }
                HStack(spacing: 0) {
                    leading(attachments)
                    if !apart { settings }
                    Spacer(minLength: 0)
                    if let context = controls.footer?.context { ContextRing(context: context).padding(.horizontal, 4) }
                    trailing(attachments)
                }
                .dynamicTypeSize(...DynamicTypeSize.accessibility2)
            }
            .padding(4)
            .glassEffect(.regular, in: .rect(cornerRadius: 26))
            .gesture(SlideKeyboardAway())
            .onGeometryChange(for: CGFloat.self) { $0.frame(in: .global).minY } action: { boxTop = $0 }
            .menuAbove(height: min(typingCommand(draft.text) ? 288 : 384, max(0, boxTop - top - 12))) { menu }
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 8)
    }

    /// What is written; how it sounds, while recording.
    @ViewBuilder private var words: some View {
        switch voice.state {
        case .recording:
            VoiceMeter(voice: voice, ink: .primary).padding(.horizontal, 18).frame(minHeight: written)
        case .working:
            HStack(spacing: 10) {
                ProgressView()
                Text("Transcribing…")
            }
            .foregroundStyle(.secondary)
            .padding(.horizontal, 14)
            .frame(maxWidth: .infinity, minHeight: written, alignment: .leading)
        case .idle:
            TextField(hint, text: typed, selection: $selection, axis: .vertical)
                .focused($writing)
                .lineLimit(1...6)
                .padding(.horizontal, 14)
                .padding(.top, 11)
                .padding(.bottom, 5)
        }
    }

    private var hint: LocalizedStringKey {
        guard let about else { return "Reply…" }
        return "Reply to \("M\(about)")…"
    }

    /// Return on pinyin not chosen from writes the same words again, and @Observable tells no one of an
    /// equal write. It is told here: else the field keeps showing the words once a send has cleared them.
    private var typed: Binding<String> {
        Binding { draft.text } set: { text in
            if text == draft.text { draft.withMutation(keyPath: \.text) {} } else { draft.text = text }
        }
    }

    /// What `/` or `@` offers while it is being typed, with the keyboard up.
    @ViewBuilder private var menu: some View {
        if writing, voice.state == .idle, typingCommand(draft.text) {
            SlashList(session: session, project: project, text: draft.text) { put in
                draft.text = put
                selection = TextSelection(insertionPoint: put.endIndex)
            }
        } else if writing, voice.state == .idle, let typing = caret.flatMap({ typingMention(draft.text, caret: $0) }) {
            MentionList(session: session, query: typing.query, files: files) { item in
                let put = applyMention(draft.text, at: typing, item: item)
                draft.text = put.text
                selection = TextSelection(insertionPoint: String.Index(utf16Offset: put.caret, in: put.text))
            }
            .id(typing.start)
        }
    }

    /// Where the caret is, in UTF-16 units; nil while words are selected. One of words since replaced
    /// may lie past their end.
    private var caret: Int? {
        guard case .selection(let range)? = selection?.indices, range.isEmpty,
              range.lowerBound <= draft.text.endIndex else { return nil }
        return range.lowerBound.utf16Offset(in: draft.text)
    }

    private var settings: some View {
        ControlRow(controls: controls, model: model, status: session.status, sending: draft.sending,
                   step: {
                       // As in `send`, the other way round.
                       guard !draft.sending else { return }
                       Task { await controls.step(store.space, status: session.status, front: front) }
                   },
                   openModels: openModels,
                   openTerminal: openTerminal)
    }

    private func openModels() {
        guard !draft.sending, controls.ready(session.status) else { return }
        controls.menu.open(store.space)
    }

    /// What is written opens the agent's models. Sent, it would leave their menu up unseen here, for the
    /// next message to choose from.
    private var asksModels: Bool { route.show == .models }

    /// Where the reply goes; one with files is words for the agent, never a command.
    private var route: SlashRoute {
        draft.attachments.paths.isEmpty ? routeSlash(session.kind, message) : SlashRoute(send: message)
    }

    /// Adds files; drops what is being recorded.
    @ViewBuilder private func leading(_ attachments: Attachments) -> some View {
        if voice.state == .recording {
            Button { voice.discard() } label: { icon("Discard recording", systemImage: "xmark") }.buttonStyle(.plain)
        } else if takesFiles {
            AttachMenu(attachments: attachments) { icon("Attach", systemImage: "plus") }
                .menuStyle(.button)
                .buttonStyle(.plain)
                .disabled(voice.state == .working)
        }
    }

    @ViewBuilder private func trailing(_ attachments: Attachments) -> some View {
        let text = message
        if voice.state == .recording {
            button("Stop recording", systemImage: "checkmark", disabled: false) { voice.finish() }
        } else {
            if voice.state == .idle {
                Button { Task { await voice.start(onText: heard) } } label: { icon("Voice input", systemImage: "mic") }
                    .buttonStyle(.plain)
                    .disabled(controls.menu.holds)
            }
            if text.isEmpty && !draft.sending && !attachments.uploading && session.status == .working && voice.state == .idle {
                button("Stop", systemImage: "square.fill", disabled: stopping || controls.menu.holds) { await stop() }
            } else {
                button("Send", systemImage: "arrow.up",
                       disabled: text.isEmpty || draft.sending || attachments.uploading || voice.state != .idle || controls.stepping
                           || controls.menu.holds || (asksModels && !controls.ready(session.status))) {
                    await send()
                }
            }
        }
    }

    private func icon(_ label: LocalizedStringKey, systemImage: String) -> some View {
        Label(label, systemImage: systemImage)
            .labelStyle(.iconOnly)
            .font(.system(size: 19))
            .foregroundStyle(.primary.opacity(0.8))
            .touchable()
    }

    private var message: String {
        ([draft.text.trimmingCharacters(in: .whitespacesAndNewlines)] + draft.attachments.paths)
            .filter { !$0.isEmpty }
            .joined(separator: "\n")
    }

    /// What is said goes under what is written, on a line of its own.
    private func heard(_ said: String) {
        draft.text = draft.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            ? said
            : draft.text.replacing(/\s+$/, with: "") + "\n" + said
    }

    /// The gateway of the agent's machine takes files.
    private var takesFiles: Bool {
        store.space.machines.first { $0.id == session.mid }?.state.caps.methods.contains("isbell.file.upload") ?? false
    }

    private func button(_ label: LocalizedStringKey, systemImage: String, disabled: Bool,
                        action: @escaping () async -> Void) -> some View {
        Button {
            Task { await action() }
        } label: {
            Label(label, systemImage: systemImage)
                .labelStyle(.iconOnly)
                .font(.system(size: 17, weight: .semibold))
                .foregroundStyle(Palette.bg)
                .frame(width: 34, height: 34)
                .background(.tint, in: .circle)
                .touchable()
        }
        .buttonStyle(.plain)
        .opacity(disabled ? 0.4 : 1)
        .disabled(disabled)
    }

    private func send() async {
        // Re-read live draft state: a second tap or mutation can arrive before the button rebuilds.
        let text = message
        let shows = route.show
        guard !text.isEmpty, !draft.sending, !draft.attachments.uploading, voice.state == .idle,
              // The ⇧Tab on its way would reach the agent at work, where it may answer what it asks.
              // The model menu would take it for its own.
              !controls.stepping, !controls.menu.holds else { return }
        if asksModels {
            guard controls.ready(session.status) else { return }
            _ = draft.clear()
            return openModels()
        }
        let told = about.map { id in
            ([aboutMessage(id, draft.text.trimmingCharacters(in: .whitespacesAndNewlines))] + draft.attachments.paths)
                .joined(separator: "\n")
        } ?? text
        draft.sending = true
        defer { draft.sending = false }
        let sent = draft.clear()
        error = nil
        do throws(CallError) {
            try await reply(store.call, to: session.kind, mid: session.mid, paneId: session.paneId, text: told)
            onSent(told)
            // It asks there for the words that were left out.
            if shows == .terminal { openTerminal() }
        } catch {
            draft.restore(sent.text, files: sent.files)
            self.error = error
        }
    }

    private func stop() async {
        guard !stopping, !controls.menu.holds else { return }
        stopping = true
        defer { stopping = false }
        do throws(CallError) {
            try await sendKeys(store.call, mid: session.mid, paneId: session.paneId, keys: ["esc"])
            error = nil
        } catch {
            self.error = error
        }
    }
}
