// Sharing a file read by link: the mark in its bar, and a sheet with first what the link opens and for
// how long, then the link to copy, open in Safari or send, how long it has left, and how to stop it.
// As web/src/shell/mobile/files/share-sheet.tsx.

import IsbellKit
import SwiftUI
import UIKit

struct FileShareButton: View {
    @Environment(SpaceStore.self) private var store
    let route: FileRoute
    @State private var open = false
    @State private var lasts = ShareLasts.default

    var body: some View {
        if let entry = store.space.machines.first(where: { $0.id == route.mid }), entry.online, canShare(entry.state) {
            Button { open = true } label: {
                if entry.state.shares?.contains(where: { $0.path == route.path }) == true {
                    HStack(spacing: 5) {
                        Circle().fill(Palette.accent).frame(width: 7, height: 7)
                        Text("Sharing")
                    }
                    .font(.footnote.weight(.medium))
                    .foregroundStyle(Palette.accent)
                } else {
                    Label("Share link", systemImage: "link")
                }
            }
            .sheet(isPresented: $open) { ShareSheet(route: route, lasts: $lasts) }
        }
    }
}

private struct ShareSheet: View {
    @Environment(SpaceStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    let route: FileRoute
    @Binding var lasts: ShareLasts
    @State private var link: URL?
    @State private var copied = false
    @State private var busy = false
    @State private var error: CallError?

    var body: some View {
        // Started or stopped, the machine's state brings the change, and the sheet follows it.
        let share = store.space.machines.first { $0.id == route.mid }?.state.shares?.first { $0.path == route.path }
        NavigationStack {
            List {
                Group {
                    if let share { sharing(share) } else { start }
                    if let error {
                        Text(verbatim: error.msg).font(.footnote).foregroundStyle(Palette.danger)
                    }
                }
                .listRowBackground(Palette.raised)
            }
            .paletteList()
            .navigationTitle(share == nil ? LocalizedStringKey("Share this file") : LocalizedStringKey("Sharing"))
            .navigationBarTitleDisplayMode(.inline)
        }
        .presentationDetents([.medium, .large])
        .task(id: share?.id) { await readLink(share) }
    }

    @ViewBuilder private var start: some View {
        Section {
            lastsPicker(selection: $lasts)
        } header: {
            Text("Link lasts")
        } footer: {
            Text("Anyone with the link can open this file, and the files beside it under \(route.root) except hidden ones, while this machine is online. Nothing else on it.")
        }
        Section {
            Button("Share") { Task { await share() } }
                .disabled(busy)
                .frame(maxWidth: .infinity)
                .fontWeight(.semibold)
        }
    }

    @ViewBuilder private func sharing(_ share: FileShare) -> some View {
        Section {
            HStack {
                Text(verbatim: link?.absoluteString ?? "")
                    .font(.footnote.monospaced())
                    .lineLimit(1)
                    .truncationMode(.middle)
                Spacer(minLength: 8)
                Button(copied ? LocalizedStringKey("Copied") : LocalizedStringKey("Copy")) {
                    UIPasteboard.general.string = link?.absoluteString
                    copied = true
                }
                .buttonStyle(.borderless)
                .disabled(link == nil)
            }
            if let link {
                Button("Open in Safari", systemImage: "safari") { openURL(link) }
                ShareLink(item: link) { Label("Send…", systemImage: "square.and.arrow.up") }
            }
        } header: {
            HStack {
                Text("Link")
                Spacer()
                TimelineView(.periodic(from: .now, by: 60)) { context in left(share.expiresAt, now: context.date) }
            }
        }
        Section {
            // A new end, from now, for the same link.
            lastsPicker(selection: Binding(get: { lasts }, set: { lasts = $0; Task { await self.share() } }))
                .disabled(busy)
        } header: {
            Text("Link lasts")
        } footer: {
            Text("Changing how long it lasts keeps the link. Stopping ends it at once.")
        }
        Section {
            Button("Stop sharing", role: .destructive) { Task { await stop(share) } }
                .disabled(busy)
                .frame(maxWidth: .infinity)
        }
    }

    private func lastsPicker(selection: Binding<ShareLasts>) -> some View {
        Picker("Link lasts", selection: selection) {
            ForEach(ShareLasts.allCases, id: \.self) { Text(label($0)).tag($0) }
        }
        .pickerStyle(.segmented)
        .labelsHidden()
    }

    private func share() async {
        busy = true
        error = nil
        defer { busy = false }
        do throws(CallError) {
            _ = try await startShare(store.call, mid: route.mid, path: route.path, root: route.root, lasts: lasts)
        } catch {
            self.error = error
        }
    }

    /// Asked for here, as the machine's state does not carry it: that is kept by the relay.
    private func readLink(_ share: FileShare?) async {
        link = nil
        copied = false
        guard let share else { return }
        do throws(CallError) {
            let started = try await shareLink(store.call, mid: route.mid, id: share.id)
            link = shareURL(origin: SpaceStore.webURL, key: started.key, entry: started.entry)
        } catch {
            self.error = error
        }
    }

    private func stop(_ share: FileShare) async {
        busy = true
        error = nil
        defer { busy = false }
        do throws(CallError) {
            try await stopShare(store.call, mid: route.mid, id: share.id)
            dismiss()
        } catch {
            self.error = error
        }
    }
}

private func label(_ lasts: ShareLasts) -> LocalizedStringKey {
    switch lasts {
    case .hour: "1 hour"
    case .day: "1 day"
    case .week: "7 days"
    }
}

/// How long a share has left, to the minute.
private func left(_ expiresAt: UInt64, now: Date) -> Text {
    let minutes = max(0, (Int64(expiresAt) - Int64(now.timeIntervalSince1970 * 1000)) / 60_000)
    let (d, h, m) = (minutes / 1440, minutes / 60 % 24, minutes % 60)
    return d > 0 ? Text("\(d)d \(h)h left") : Text("\(h)h \(m)m left")
}
