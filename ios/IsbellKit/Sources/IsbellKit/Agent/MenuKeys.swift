// Works the menu an agent's /model opens, a key at a time: each is pressed only on the menu as it was
// shown, or as the key before it left it, so that a key dropped cannot choose another model than the
// one tapped. As web/src/model/model-menu/drive.ts.

import Foundation

public enum MenuEnd: Sendable, Equatable {
    /// The menu as it is now.
    case menu(ModelMenu)
    /// It is gone, as it was answered.
    case done
    /// Not as expected, to be finished in the terminal.
    case lost
    /// No longer wanted here: nothing more was pressed.
    case left
}

public enum MenuMove: Sendable, Equatable {
    /// To the row of this id; taken too, where nothing more is set in this menu.
    case pick(String)
    /// Takes the row under the cursor.
    case take
    case effort(up: Bool)
    /// To the rows past those shown.
    case more(up: Bool)
    case search(String)
}

private let quick: Duration = .milliseconds(120), quickPolls = 10
// Choosing may load a model's details, or save something.
private let slow: Duration = .milliseconds(200), slowPolls = 25
private let tries = 3
private let maxMoves = 60
// Codex has three menus, one over another.
private let maxLevels = 4

/// The menu once a key has changed it, or how it ended: gone once two readings in a row find none and
/// the agent's input box back, as it is away for a moment while the next is drawn. A key already
/// pressed is waited for though the page is left, or what comes of it would be left there.
@MainActor
private func after(_ io: KeyIo<String>, _ kind: String, _ was: ModelMenu, _ every: Duration, _ polls: Int)
    async throws(CallError) -> MenuEnd
{
    var now: ModelMenu?
    var away = false
    for _ in 0..<polls {
        await io.pause(every)
        let screen = try await io.read()
        switch lookForMenu(kind, screen) {
        case .menu(let menu):
            if menu.fingerprint != was.fingerprint { return .menu(menu) }
            (now, away) = (menu, false)
        case .unreadable: (now, away) = (nil, false)
        case .none:
            let back = readFooter(kind, screen) != nil
            if back && away { return .done }
            (now, away) = (nil, back)
        }
    }
    return now.map(MenuEnd.menu) ?? .lost
}

/// The menu once keys pressed together have all shown, or `enough` says that it is as wanted.
@MainActor
private func settled(_ io: KeyIo<String>, _ kind: String, _ was: ModelMenu, _ enough: (ModelMenu) -> Bool)
    async throws(CallError) -> MenuEnd
{
    var now = was
    for _ in 0..<quickPolls {
        await io.pause(quick)
        guard case .menu(let menu) = lookForMenu(kind, try await io.read()) else { return .lost }
        let still = menu.fingerprint == now.fingerprint && menu.fingerprint != was.fingerprint
        now = menu
        if still || enough(menu) { break }
    }
    return .menu(now)
}

/// Waits for the menu that `ask`, sending /model, opens. One already up is taken as it is. `lost` where
/// the agent shows no input box for /model to be typed in.
@MainActor
public func openMenu(_ io: KeyIo<String>, kind: String, ask: @escaping @MainActor () async throws(CallError) -> Void)
    async throws(CallError) -> MenuEnd
{
    let before = try await io.read()
    switch lookForMenu(kind, before) {
    case .menu(let menu): return .menu(menu)
    case .unreadable: return .lost
    case .none: if readFooter(kind, before) == nil { return .lost }
    }
    guard io.live() else { return .left }
    guard io.connected() else { throw CallError(code: "disconnected", msg: "not connected to the relay") }
    // Answered only once the agent has settled, which may be long after the menu is up.
    var failed: CallError?
    Task { do throws(CallError) { try await ask() } catch { failed = error } }
    for _ in 0..<slowPolls {
        await io.pause(slow)
        if case .menu(let menu) = lookForMenu(kind, try await io.read()) { return .menu(menu) }
        if let failed { throw failed }
    }
    return .lost
}

/// Does `move` on the menu shown, unless the screen has another by now, which is then what to show.
@MainActor
public func work(_ io: KeyIo<String>, kind: String, shown: ModelMenu, _ move: MenuMove) async throws(CallError) -> MenuEnd {
    guard case .menu(let menu) = lookForMenu(kind, try await io.read()) else {
        // Answered in the terminal meanwhile, or gone on from there.
        return try await after(io, kind, shown, quick, quickPolls)
    }
    guard io.live() else { return .left }
    guard menu.fingerprint == shown.fingerprint else { return .menu(menu) }
    switch move {
    case .pick(let id):
        let there = try await moveTo(io, kind, menu, id)
        // The keys are read again once there: Codex's differ by the row.
        guard case .menu(let at) = there, !movesOnly(kind, menu) else { return there }
        return at.title == menu.title && at.rows.contains { $0.at && $0.id == id } ? try await work(io, kind: kind, shown: at, .take) : there
    case .take:
        guard let key = commitKey(menu), !menu.rows.isEmpty else { return .lost }
        try await io.press([key])
        let next = try await after(io, kind, menu, slow, slowPolls)
        if case .menu(let same) = next, same.fingerprint == menu.fingerprint { return .lost }
        return next
    case .effort(let up):
        try await io.press([up ? "right" : "left"])
        return try await after(io, kind, menu, quick, quickPolls)
    case .more(let up):
        guard let at = menu.rows.firstIndex(where: \.at) else { return .menu(menu) }
        let (edge, past) = up ? (at, menu.above) : (menu.rows.count - 1 - at, menu.below)
        guard past > 0 else { return .menu(menu) }
        // Together, as they choose nothing. One more than said where the menu does not say how many.
        try await io.press(Array(repeating: up ? "up" : "down", count: edge + min(past, menu.rows.count)))
        return try await settled(io, kind, menu) { _ in false }
    case .search(let words):
        let wanted = trimmed(words.replacing(/\s+/, with: " "))
        if menu.search == wanted { return .menu(menu) }
        let keys = wanted.map { $0 == " " ? "space" : String($0) }
        try await io.press((menu.search ?? "").isEmpty ? keys : ["ctrl+u"] + keys)
        return try await settled(io, kind, menu) { $0.search == wanted }
    }
}

/// Moves the cursor to the row `id`; the menu as it is if another came up on the way.
@MainActor
private func moveTo(_ io: KeyIo<String>, _ kind: String, _ from: ModelMenu, _ id: String) async throws(CallError) -> MenuEnd {
    var menu = from
    var missed = 0, late = false
    for _ in 0..<maxMoves {
        guard menu.title == from.title else { return .menu(menu) }
        guard let to = menu.rows.firstIndex(where: { $0.id == id }), let at = menu.rows.firstIndex(where: \.at) else { return .lost }
        if to == at {
            if !late { return .menu(menu) }
            // An arrow taken for lost may only be late, and would move the cursor on.
            late = false
            await io.pause(.seconds(1))
            guard case .menu(let still) = lookForMenu(kind, try await io.read()) else { return .lost }
            menu = still
            continue
        }
        guard io.live() else { return .left }
        try await io.press([to > at ? "down" : "up"])
        guard case .menu(let next) = try await after(io, kind, menu, quick, quickPolls) else { return .lost }
        missed = next.fingerprint == menu.fingerprint ? missed + 1 : 0
        if missed > 0 { late = true }
        if missed == tries { return .lost }
        menu = next
    }
    return .lost
}

/// Backs out of the menu, a level at a time; nothing is pressed where none is up. `coming`: one may
/// still be, as /model or a choice went out and was not seen taken.
@MainActor
public func leaveMenu(_ io: KeyIo<String>, kind: String, coming: Bool) async throws(CallError) -> MenuEnd {
    var sight = MenuSight.none, back = false
    for poll in 0..<(coming ? slowPolls : 2) where sight == .none {
        if poll > 0 { await io.pause(slow) }
        let screen = try await io.read()
        sight = lookForMenu(kind, screen)
        back = readFooter(kind, screen) != nil
    }
    // Something else may be up, or the menu as it cannot be made out.
    if sight == .none, coming, !back { return .lost }
    for _ in 0..<maxLevels {
        if sight == .none { return .done }
        let was = sight
        try await io.press(["esc"])
        var away = false
        for _ in 0..<slowPolls {
            await io.pause(slow)
            let screen = try await io.read()
            sight = lookForMenu(kind, screen)
            if sight == .none {
                if away { return .done }
                away = true
            } else {
                away = false
                if !same(sight, was) { break }
            }
        }
        if same(sight, was) { return .lost }
    }
    return sight == .none ? .done : .lost
}

private func same(_ a: MenuSight, _ b: MenuSight) -> Bool {
    if case .menu(let a) = a, case .menu(let b) = b { return a.fingerprint == b.fingerprint }
    return a == b
}
