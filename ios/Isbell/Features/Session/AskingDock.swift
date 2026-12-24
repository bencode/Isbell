// What the agent asks, over the bottom of its page in place of the reply bar: its question, its
// options to tap, which go to the agent at once, boxes and words sent together, and the way to its
// terminal, the only one for a question that is not made out. As web/src/features/session/asking.tsx.

import IsbellKit
import SwiftUI
import os

struct AskingDock: View {
    @Environment(SpaceStore.self) private var store
    let session: Session
    @Bindable var model: AskModel
    let looking: AskModel.Looking
    /// The screen's height, of which the question takes a quarter at most, and its options a third.
    let height: CGFloat
    let openTerminal: () -> Void
    /// The tool it asks leave for, while its screen is not read yet.
    @State private var tool: ToolUse?
    @FocusState private var writing: Bool

    private var sending: Bool { model.sending != nil }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            // What is around the question grows less, or there is no room for it.
            heading.dynamicTypeSize(...DynamicTypeSize.accessibility2)
            if let prompt = model.prompt {
                question(prompt)
                if prompt.kind != .raw { options(prompt) }
                if prompt.kind == .multiselect { submitBoxes }
            } else if model.error == nil {
                if let tool { block(toolText(tool)) }
                Text("Reading what the terminal asks…").font(.footnote).foregroundStyle(.secondary)
            }
            notice
            actions.dynamicTypeSize(...DynamicTypeSize.accessibility2)
        }
        .padding(.horizontal, 14)
        .padding(.top, 12)
        .padding(.bottom, 8)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background { Palette.ask.ignoresSafeArea(edges: .bottom) }
        .overlay(alignment: .top) { Palette.askLine.frame(height: 1) }
        .task(id: session.statusSince) {
            guard session.status == .blocked else { return }
            do throws(CallError) {
                tool = try await agentNote(store.call, mid: session.mid, paneId: session.paneId).asking
            } catch {
                // Its screen says what it asks.
                logger.warning("could not read what \(session.paneId) asks: \(error.msg)")
            }
        }
    }

    private func send(_ answer: @autoclosure @escaping () -> Answer, as what: AskModel.Sending) {
        guard let shown = model.prompt else { return }
        let wrote = writing
        writing = false
        Task {
            // Letters an input method still holds are put in as the field lets go; until then the
            // words have its marks between them.
            if wrote { _ = await pause(.milliseconds(80)) }
            await model.submit(store.space, looking, to: shown, answer(), as: what)
        }
    }

    // MARK: - Parts

    private var heading: some View {
        HStack(spacing: 7) {
            StatusDot(status: .blocked)
            Text("\(session.name) is asking you").font(.subheadline.weight(.semibold)).lineLimit(2)
            if let heading = model.prompt?.heading {
                Text(verbatim: heading)
                    .font(.caption.monospaced().weight(.medium))
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
                    .padding(.horizontal, 6)
                    .padding(.vertical, 2)
                    .background(Palette.raised, in: .rect(cornerRadius: 5))
            }
            Spacer(minLength: 0)
            Button("Read the terminal again", systemImage: "arrow.clockwise") {
                Task { await model.read(store.space, looking) }
            }
            .labelStyle(.iconOnly)
            .font(.footnote.weight(.semibold))
            .foregroundStyle(.secondary)
            .frame(width: 44, height: 44)
            .contentShape(.rect)
            .disabled(sending || model.reading)
            // Its target is taller than the line.
            .padding(.vertical, -8)
            .padding(.trailing, -8)
        }
    }

    @ViewBuilder private func question(_ prompt: TerminalPrompt) -> some View {
        if prompt.truncated {
            Text("There is more above; see all of it in the terminal.").font(.footnote).foregroundStyle(Palette.warn)
        }
        if !prompt.body.isEmpty { block(prompt.body) }
    }

    private func block(_ text: String) -> some View {
        Capped(height: writing ? 72 : height / 4, fade: Palette.raised) {
            Text(verbatim: text)
                .font(.caption.monospaced())
                .textSelection(.enabled)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 10)
                .padding(.vertical, 7)
        }
        // Another question is read from its start.
        .id(text)
        .background(Palette.raised)
        .clipShape(.rect(cornerRadius: 8))
        .overlay { RoundedRectangle(cornerRadius: 8).strokeBorder(Palette.line, lineWidth: 1) }
    }

    private func toolText(_ tool: ToolUse) -> String {
        [tool.tool, tool.target].compactMap(\.self).joined(separator: "  ")
    }

    private func options(_ prompt: TerminalPrompt) -> some View {
        ScrollViewReader { scroll in
            Capped(height: writing ? 112 : height / 3, fade: Palette.ask) {
                VStack(spacing: 6) {
                    ForEach(prompt.options, id: \.number) { option in
                        if option.writeIn {
                            writeIn(prompt, option)
                        } else if prompt.kind == .menu {
                            pick(prompt, option)
                        } else if option.checked != nil {
                            check(option)
                        } else {
                            inTerminal(option)
                        }
                    }
                }
                .padding(1)
            }
            .onChange(of: writing) { _, now in
                guard now else { return }
                withAnimation { scroll.scrollTo("write", anchor: .bottom) }
            }
        }
        .id(prompt.key)
    }

    private func pick(_ prompt: TerminalPrompt, _ option: PromptOption) -> some View {
        let on = prompt.cursor == .row(option.number)
        return Button {
            send(.pick(option.number), as: .option(option.number))
        } label: {
            OptionRow(option: option, sending: model.sending == .option(option.number), on: on) {
                Text(verbatim: "\(option.number)")
                    .font(.caption2.monospaced().weight(.semibold))
                    .foregroundStyle(on ? AnyShapeStyle(Palette.ask) : AnyShapeStyle(.secondary))
                    .frame(minWidth: 20, minHeight: 20)
                    .background(on ? Palette.accent : Palette.raised2, in: .rect(cornerRadius: 4))
            }
        }
        .buttonStyle(.plain)
        .disabled(sending)
    }

    private func check(_ option: PromptOption) -> some View {
        let on = model.checked.contains(option.number)
        return Button {
            if on { model.checked.remove(option.number) } else { model.checked.insert(option.number) }
        } label: {
            OptionRow(option: option, sending: false, on: on) {
                Image(systemName: on ? "checkmark.square.fill" : "square")
                    .foregroundStyle(on ? AnyShapeStyle(Palette.accent) : AnyShapeStyle(.secondary))
                    .frame(minWidth: 20, minHeight: 20)
            }
        }
        .buttonStyle(.plain)
        .disabled(sending)
        .accessibilityAddTraits(on ? .isSelected : [])
    }

    /// A row that does something of its own, for the terminal.
    private func inTerminal(_ option: PromptOption) -> some View {
        Button(action: openTerminal) {
            OptionRow(option: option, sending: false, on: false) { Image(systemName: "apple.terminal") }
        }
        .buttonStyle(.plain)
        .disabled(sending)
    }

    private func writeIn(_ prompt: TerminalPrompt, _ option: PromptOption) -> some View {
        // Claude Code's own questions name the row alike; its plan's says what the words are for.
        let named: Bool = if case .claude = looking { false } else { option.typed == nil }
        return HStack(spacing: 8) {
            TextField(text: $model.words) {
                if named { Text(verbatim: option.label) } else { Text("Write your own answer") }
            }
            .focused($writing)
            .submitLabel(prompt.kind == .menu ? .send : .done)
            .onSubmit { if prompt.kind == .menu { submitWords() } }
            .padding(.horizontal, 12)
            .padding(.vertical, 10)
            .frame(minHeight: 44)
            .background(Palette.raised, in: .rect(cornerRadius: 10))
            .overlay {
                RoundedRectangle(cornerRadius: 10)
                    .strokeBorder(writing ? Palette.accent : Palette.lineStrong,
                                  style: StrokeStyle(lineWidth: 1, dash: writing ? [] : [4, 3]))
            }
            if prompt.kind == .menu {
                Button(action: submitWords) {
                    Text(LocalizedStringKey(model.sending == .submit ? "Sending…" : "Submit"))
                        .font(.subheadline.weight(.semibold))
                        .frame(minHeight: 30)
                }
                .buttonStyle(.borderedProminent)
                .buttonBorderShape(.roundedRectangle(radius: 10))
                .disabled(sending || trimmedWords.isEmpty)
            }
        }
        .disabled(sending)
        .id("write")
    }

    private var trimmedWords: String { model.words.trimmingCharacters(in: .whitespacesAndNewlines) }

    private func submitWords() {
        guard !trimmedWords.isEmpty else { return }
        send(.writeIn(trimmedWords), as: .submit)
    }

    private var submitBoxes: some View {
        let count = model.checked.count + (trimmedWords.isEmpty ? 0 : 1)
        return Button {
            send(.multi(model.checked, typed: trimmedWords), as: .submit)
        } label: {
            Group {
                if model.sending == .submit {
                    Text("Sending…")
                } else if count > 0 {
                    Text("Submit (\(count) selected)")
                } else {
                    Text("Submit")
                }
            }
            .font(.subheadline.weight(.semibold))
            .frame(maxWidth: .infinity, minHeight: 30)
        }
        .buttonStyle(.borderedProminent)
        .buttonBorderShape(.roundedRectangle(radius: 10))
        .disabled(sending || count == 0)
    }

    @ViewBuilder private var notice: some View {
        Group {
            switch model.notice {
            case .changed?: Text("The question in the terminal changed; this is the one there now.").foregroundStyle(Palette.warn)
            case .stuck?: Text("The terminal did not respond; finish it there.").foregroundStyle(Palette.danger)
            case .failed(let error)?: failure(error).foregroundStyle(Palette.danger)
            case nil: if let error = model.error { failure(error).foregroundStyle(Palette.danger) }
            }
        }
        .font(.footnote)
        .fixedSize(horizontal: false, vertical: true)
    }

    private func failure(_ error: CallError) -> Text {
        switch error.code {
        case "timeout": Text("The machine did not answer in time.")
        case "disconnected": Text("Not connected to the relay.")
        case "machine_offline": Text("The machine is offline.")
        default: Text(verbatim: error.msg)
        }
    }

    // MARK: - Under it

    private var actions: some View {
        let prompt = model.prompt
        // Side by side, or one under another once the text is too large.
        return ViewThatFits(in: .horizontal) {
            HStack(spacing: 8) { buttons(prompt) }
            VStack(spacing: 8) { buttons(prompt) }
        }
        .padding(.top, 2)
    }

    @ViewBuilder private func buttons(_ prompt: TerminalPrompt?) -> some View {
        let back = prompt?.canGoBack == true
        if back {
            Button { send(.back, as: .back) } label: { action(model.sending == .back ? "Sending…" : "Previous question") }
                .buttonStyle(ActionStyle()).disabled(sending)
        }
        if prompt?.canCancel == true {
            Button { send(.cancel, as: .cancel) } label: { action(model.sending == .cancel ? "Sending…" : "Cancel (Esc)") }
                .buttonStyle(ActionStyle()).disabled(sending)
        }
        if prompt == nil || prompt?.kind == .raw {
            Button(action: openTerminal) {
                Label("Answer in the terminal", systemImage: "apple.terminal")
                    .font(.body.weight(.semibold))
                    .lineLimit(1)
                    .frame(maxWidth: .infinity, minHeight: 36)
            }
            .buttonStyle(.borderedProminent)
            .buttonBorderShape(.roundedRectangle(radius: 10))
            .disabled(sending)
        } else {
            Button(action: openTerminal) {
                Label(LocalizedStringKey(back ? "To the terminal" : "Answer in the terminal"), systemImage: "apple.terminal")
                    .font(.subheadline.weight(.medium)).lineLimit(1).foregroundStyle(.secondary)
            }
            .buttonStyle(ActionStyle()).disabled(sending)
        }
    }

    private func action(_ title: LocalizedStringKey) -> some View {
        Text(title).font(.subheadline.weight(.medium)).lineLimit(1)
    }
}

/// An option: its mark, its label and what it does; as tall as its words need.
private struct OptionRow<Mark: View>: View {
    @Environment(\.isEnabled) private var enabled
    let option: PromptOption
    let sending: Bool
    let on: Bool
    @ViewBuilder let mark: Mark

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 10) {
            mark
            VStack(alignment: .leading, spacing: 2) {
                if sending { Text("Sending…") } else { Text(verbatim: option.label) }
                if let description = option.description, !sending {
                    Text(verbatim: description).font(.caption).foregroundStyle(.secondary)
                }
            }
            .multilineTextAlignment(.leading)
            Spacer(minLength: 0)
        }
        .font(.subheadline)
        .padding(.horizontal, 12)
        .padding(.vertical, 10)
        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
        .background(Palette.raised, in: .rect(cornerRadius: 10))
        .overlay { RoundedRectangle(cornerRadius: 10).strokeBorder(on ? Palette.accent.opacity(0.6) : Palette.line, lineWidth: 1) }
        .contentShape(.rect)
        .opacity(enabled || sending ? 1 : 0.55)
    }
}

private struct ActionStyle: ButtonStyle {
    @Environment(\.isEnabled) private var enabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .padding(.horizontal, 8)
            .padding(.vertical, 6)
            .frame(maxWidth: .infinity, minHeight: 44)
            .background(configuration.isPressed ? Palette.raised2 : Palette.raised, in: .rect(cornerRadius: 10))
            .overlay { RoundedRectangle(cornerRadius: 10).strokeBorder(Palette.line, lineWidth: 1) }
            .contentShape(.rect)
            .opacity(enabled ? 1 : 0.55)
    }
}

/// As tall as its content up to `height`, then it scrolls, fading at the bottom while there is more.
private struct Capped<Content: View>: View {
    let height: CGFloat
    let fade: Color
    @ViewBuilder let content: Content
    @State private var more = false

    var body: some View {
        ScrollView { content }
            .frame(maxHeight: height)
            .fixedSize(horizontal: false, vertical: true)
            .scrollBounceBehavior(.basedOnSize)
            .onScrollGeometryChange(for: Bool.self) { $0.visibleRect.maxY < $0.contentSize.height - 4 } action: { _, now in more = now }
            .overlay(alignment: .bottom) {
                LinearGradient(colors: [fade.opacity(0), fade], startPoint: .top, endPoint: .bottom)
                    .frame(height: 30)
                    .opacity(more ? 1 : 0)
                    .allowsHitTesting(false)
            }
    }
}

private let logger = Logger(subsystem: "dev.fmap.isbell", category: "asking")
