// A live session's page: its conversation as the agent records it, followed while the app is in
// front, and a reply bar under it; while the agent asks, its question to answer instead. Its terminal
// opens full screen from the menu. Looking at a finished session marks it read. As
// web/src/shell/mobile/chat.tsx and features/session/session-parts.tsx.

import IsbellKit
import SwiftUI

struct SessionRoute: Hashable {
    let mid: String
    let paneId: String
    /// Just started: until its agent is made out, the pane is not a session yet.
    var starting = false
    /// The message it was opened from, pinned over the conversation.
    var message: Int64? = nil
}

struct SessionView: View {
    @Environment(SpaceStore.self) private var store
    @Environment(\.scenePhase) private var phase
    let route: SessionRoute
    @State private var model: ChatModel
    @State private var asking: AskModel
    /// The screen's height, whatever the keyboard covers.
    @State private var height: CGFloat = 800
    /// Where the bar above the conversation ends, or the message pinned under it, on the screen.
    @State private var top: CGFloat = 0
    /// What is being said to the agent, which lands in the draft.
    @State private var voice = VoiceInput()
    /// Whether its terminal is open, full screen, from what is on the page; its menu opens it as a card's does.
    @State private var terminal = false
    /// It covers the page, also while it slides away, when a panel that came up would take its colors.
    @State private var covered = false
    /// So does what its menu opened.
    @State private var elsewhere = false
    /// It opens once the panel of models is away.
    @State private var toTerminal = false
    /// The session as last placed: once it was, the page no longer waits for it.
    @State private var last: Placed?
    @State private var unpinned = false

    /// The record is followed again when the status changes, and only while the app is in front.
    private struct FollowKey: Hashable {
        let status: AgentStatus
        let since: UInt64
        let active: Bool
    }

    /// Its screen is read while the agent may ask, in front and not in its terminal.
    private struct WatchKey: Hashable {
        let looking: AskModel.Looking?
        let since: UInt64
    }

    /// Its footer is read while its page is in front and not in its terminal, anew as its status changes.
    private struct ControlsKey: Hashable {
        let kind: String?
        let status: AgentStatus
        let since: UInt64
        let front: Bool
        /// The /model menu came up, or is gone.
        let menu: Bool
    }

    init(route: SessionRoute) {
        self.route = route
        _asking = State(initialValue: AskModel(mid: route.mid, paneId: route.paneId))
        _model = State(initialValue: ChatModel(mid: route.mid, paneId: route.paneId))
    }

    var body: some View {
        let placed = store.projects.lazy
            .flatMap { p in p.sessions.map { Placed(session: $0, project: p) } }
            .first { $0.session.mid == route.mid && $0.session.paneId == route.paneId }
        Group {
            if let placed {
                content(placed)
                    .safeAreaInset(edge: .top) {
                        if let pinned {
                            PinnedMessage(mid: route.mid, message: pinned) { withAnimation { unpinned = true } }
                        }
                    }
                    .chatPaths(placed.project, cwd: placed.session.cwd, held: store.filesHeld(on: route.mid))
                    .toolbar {
                        ToolbarItem(placement: .principal) { heading(placed) }
                        ToolbarItem(placement: .topBarTrailing) {
                            Menu("More", systemImage: "ellipsis.circle") { SessionMenu(placed: placed) }
                        }
                    }
                    .sessionActions()
                    .fullScreenCover(isPresented: $terminal, onDismiss: { covered = false }) { TerminalScreen(placed: placed) }
            } else if route.starting && last == nil {
                ProgressView("Starting…")
            } else if route.starting, let last {
                // Started here and gone since: the agent quit, and its pane says why.
                ContentUnavailableView {
                    Label("This session has ended", systemImage: "checkmark.circle")
                } description: {
                    Text("Its terminal shows what the agent said last.")
                } actions: {
                    Button("Open terminal") { terminal = true }
                }
                .fullScreenCover(isPresented: $terminal, onDismiss: { covered = false }) { TerminalScreen(placed: last) }
            } else {
                ContentUnavailableView("This session has ended", systemImage: "checkmark.circle")
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Palette.bg)
        .onGeometryChange(for: CGFloat.self) { $0.size.height + $0.safeAreaInsets.top + $0.safeAreaInsets.bottom } action: { height = $0 }
        .onChange(of: placed, initial: true) { _, now in if let now { last = now } }
        .navigationTitle(placed.map(placedTitle) ?? "")
        .navigationBarTitleDisplayMode(.inline)
        .toolbarVisibility(.hidden, for: .tabBar)
        // A recording left behind is dropped; iOS would cut it off in the background anyway.
        .onDisappear {
            voice.discard()
            asking.front = false
            controls?.menu.leave(store.space)
        }
        .onAppear { asking.front = phase == .active && !terminal }
        .onChange(of: terminal) { _, open in
            asking.front = phase == .active && !open
            if open {
                covered = true
                controls?.menu.toTerminal()
            }
        }
        .onChange(of: phase) { _, now in
            asking.front = now == .active && !terminal
            if now == .background {
                voice.discard()
                controls?.menu.leave(store.space)
            }
        }
    }

    /// The message it was opened from, as the book has it now; nil once gone from it, or unpinned.
    private var pinned: MessageEntry? {
        guard let id = route.message, !unpinned else { return nil }
        return store.space.messages[route.mid]?.messages.first { $0.id == id }
    }

    private var controls: ControlsModel? { last.map { store.controls($0.session) } }

    /// Its role with its face, and under it its title; without a role its title, and under it where it
    /// runs after its status. The second line is the relay link while that is down. In the bar's middle,
    /// as a subtitle would drop the colors.
    @ViewBuilder private func heading(_ placed: Placed) -> some View {
        let down = linkLine(store.space.status)
        if let role = store.space.roleOf(placed)?.name {
            HStack(spacing: 8) {
                RoleAvatar(name: role, status: placed.session.status, ground: Palette.bg)
                VStack(alignment: .leading, spacing: 1) {
                    Text(verbatim: role).font(.subheadline.weight(.semibold))
                    (down ?? Text(verbatim: placedTitle(placed))).font(.caption).foregroundStyle(.secondary)
                }
                .lineLimit(1)
            }
        } else {
            VStack(spacing: 1) {
                Text(placedTitle(placed)).font(.subheadline.weight(.semibold)).lineLimit(1)
                HStack(spacing: 5) {
                    if let down {
                        down
                    } else {
                        StatusDot(status: placed.session.status)
                        Text(verbatim: placedWhere(placed))
                    }
                }
                .font(.caption)
                .foregroundStyle(.secondary)
                .lineLimit(1)
            }
        }
    }

    private func content(_ placed: Placed) -> some View {
        let session = placed.session
        let controls = store.controls(session)
        // The model menu may ask too, in its panel.
        let looking = controls.menu.holds ? nil : looking(session)
        let front = phase == .active && !terminal && !covered && !elsewhere
        // Codex's plan waits without herdr telling of it, so only its screen does.
        let asks = looking != nil && (looking != .codexPlan || asking.codexPlanUp)
            && !codexTakesReply(session.kind, session.status, dialog: asking.codexDialog)
        return Group {
            switch model.record {
            case .found where model.turns != nil:
                ChatList(model: model, mid: session.mid, kind: session.kind, live: (asks ? .blocked : session.status, session.statusSince)) {
                    if let kind = session.kind { model.earlier(store.space, kind: kind) }
                }
            case .unrecorded where route.starting:
                // Just started here: nothing is recorded until something is said, and what the agent says
                // before, such as that it is not logged in, is only in its terminal.
                ContentUnavailableView {
                    Label("Say something to start", systemImage: "text.bubble")
                } description: {
                    Text("The conversation shows here as it goes.")
                } actions: {
                    Button("Open terminal") { terminal = true }
                }
            case .unrecorded:
                ContentUnavailableView {
                    Label("No conversation recorded", systemImage: "text.bubble")
                } description: {
                    Text("What is said shows here once the agent records it. If its terminal has a conversation that never shows here, its record can't be found (start Codex with --no-daemon).")
                } actions: {
                    Button("Open terminal") { terminal = true }.buttonStyle(.borderedProminent)
                }
            case .unreadable:
                ContentUnavailableView("The record can't be read", systemImage: "doc.questionmark",
                                       description: Text("It is gone, or too large."))
            case .finding, .found:
                VStack(spacing: 12) {
                    ProgressView("Reading its record…")
                    if let error = model.error { Text(verbatim: error.msg).font(.footnote).foregroundStyle(.red) }
                }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .onGeometryChange(for: CGFloat.self) { $0.frame(in: .global).minY } action: { top = $0 }
        .contentShape(.rect)
        // Beside what it taps: a link still opens, a fold still folds.
        .simultaneousGesture(TapGesture().onEnded { putKeyboardAway() })
        .safeAreaInset(edge: .bottom) {
            if asks, let looking {
                AskingDock(session: session, model: asking, looking: looking, height: height) { terminal = true }
            } else {
                ReplyBar(session: session, about: pinned?.id, project: placed.project.path, draft: store.draft(session),
                         voice: voice, controls: controls, model: model.turns?.last { $0.model != nil }?.model, front: { asking.front }, top: top,
                         openTerminal: { terminal = true }) { model.didSend($0) }
            }
        }
        .task(id: FollowKey(status: session.status, since: session.statusSince, active: phase == .active)) {
            guard phase == .active else { return }
            if session.status == .done { store.prefs.markSeen(session.id, at: session.statusSince) }
            await model.follow(store.space, session: session, project: placed.project)
        }
        .task(id: WatchKey(looking: phase == .active && !terminal ? looking : nil, since: session.statusSince)) {
            guard phase == .active, !terminal, let looking else { return }
            await asking.watch(store.space, looking)
        }
        .task(id: ControlsKey(kind: session.kind, status: session.status, since: session.statusSince, front: front,
                              menu: controls.menu.holds)) {
            guard front else { return }
            await controls.watch(store.space, status: session.status)
        }
        .onChange(of: session.statusSince) { asking.codexDialog = nil }
        .onChange(of: asks) { _, now in if !now { asking.over() } }
        .background(MenuWatch(elsewhere: $elsewhere))
        .sheet(isPresented: Binding { controls.menu.panel } set: { if !$0 { controls.menu.close(store.space) } }, onDismiss: {
            if toTerminal { terminal = true }
            toTerminal = false
        }) {
            ModelSheet(kind: session.kind, model: controls.menu, height: height) {
                toTerminal = true
                controls.menu.toTerminal()
            }
        }
    }

    /// What the agent may ask, if anything: Claude Code's question, which stays one to its record while
    /// herdr takes it for done, whatever herdr says it waits on, or Codex's plan, just put to the user.
    private func looking(_ session: Session) -> AskModel.Looking? {
        let turns = model.turns ?? []
        if session.kind == "claude", let ask = openAsk(turns) { return .claude(ask) }
        if session.status == .blocked { return .blocked(kind: session.kind) }
        let stopped = session.status == .idle || session.status == .done
        return session.kind == "codex" && stopped && planPending(turns) ? .codexPlan : nil
    }
}

/// Tells when what the page's menu opened covers it, until that has slid away.
private struct MenuWatch: View {
    @Environment(SessionActions.self) private var actions
    @Binding var elsewhere: Bool

    var body: some View {
        let open = actions.terminal != nil || actions.info != nil || actions.ending != nil
        Color.clear.task(id: open) {
            if open { elsewhere = true } else if elsewhere, await pause(.milliseconds(600)) { elsewhere = false }
        }
    }
}
