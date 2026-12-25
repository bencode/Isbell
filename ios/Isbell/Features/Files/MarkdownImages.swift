// The images a Markdown file shows, each as it comes: from the web where they are there, else from under
// the root the file is in. One that cannot be had, or that is no image UIKit knows, does not come.

import IsbellKit
import UIKit
import os

/// Those of `blocks`, which are of the file at `from`, by what they are written as; not those in `had`.
func imagesOf(_ blocks: some Sequence<MarkdownBlock>, from: String, assets: FileAssets, but had: Set<URL>) -> AsyncStream<(URL, UIImage)> {
    let wanted = Set(blocks.flatMap(\.images)).subtracting(had)
    return AsyncStream { found in
        let all = Task {
            await withTaskGroup { group in
                for url in wanted {
                    group.addTask {
                        do {
                            let data = try await dataOf(url, from: from, assets: assets)
                            guard let data, let image = UIImage(data: data) else { return }
                            found.yield((url, image))
                        } catch {
                            logger.info("an image is not shown: \(error)")
                        }
                    }
                }
            }
            found.finish()
        }
        found.onTermination = { _ in all.cancel() }
    }
}

private func dataOf(_ url: URL, from: String, assets: FileAssets) async throws -> Data? {
    switch resolveLink(from, url.absoluteString) {
    case .external: try await URLSession.shared.data(from: url).0
    case .file(let rel): try await assets.data(rel)
    case .anchor, .inert: nil
    }
}

nonisolated private let logger = Logger(subsystem: "dev.fmap.isbell", category: "markdown-images")
