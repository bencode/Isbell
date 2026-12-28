// A Markdown file read as it is meant to look, by what the chat shows Markdown with: its images read
// from the root it is in, or from the web; a link to a file under the root opening it, one to the web
// going out to it, and the rest going nowhere. As web/src/shell/mobile/files/reader.tsx.

import IsbellKit
import SwiftUI

struct MarkdownFile: View {
    let text: String
    let route: FileRoute
    let assets: FileAssets
    /// Opens a file under the root a link goes to.
    let open: (FileRoute) -> Void
    /// Laid out as they are scrolled to: long prose whole takes seconds, and more memory than there is.
    @State private var sections: [[MarkdownBlock]]?
    @State private var images: [URL: UIImage] = [:]

    var body: some View {
        Group {
            if let sections {
                ScrollView {
                    LazyVStack(spacing: 0) {
                        ForEach(sections.indices, id: \.self) { i in
                            MarkdownView(blocks: sections[i], style: .file, after: i > 0 ? sections[i - 1].last : nil, images: images)
                        }
                    }
                    .padding(16)
                }
            } else {
                ProgressView()
            }
        }
        .task {
            // Once: the task starts again each time the page shows.
            let sections = if let sections { sections } else { await sectionsOf(text) }
            self.sections = sections
            await withTaskGroup { group in
                for url in Set(sections.joined().flatMap(\.images)).subtracting(images.keys) {
                    group.addTask { (url, await imageOf(url, from: route.rel, assets: assets)) }
                }
                for await case (let url, let image?) in group { images[url] = image }
            }
        }
        .environment(\.openURL, OpenURLAction { url in
            switch resolveLink(route.rel, url.absoluteString) {
            case .file(let rel):
                open(FileRoute(mid: route.mid, path: joinPath(route.root, rel), rel: rel, branch: route.branch,
                               outside: route.outside))
                return .handled
            case .external:
                return .systemAction
            case .anchor, .inert:
                return .discarded
            }
        })
    }
}

/// Off the main thread: a long file takes a while to read.
@concurrent private nonisolated func sectionsOf(_ text: String) async -> [[MarkdownBlock]] {
    markdownSections(markdownBlocks(markdown(text), images: true))
}
