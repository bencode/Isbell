// An image a Markdown file shows: from the web where it is there, else from under the root the file is in.

import IsbellKit
import UIKit
import os

/// The one written as `url` in the file at `from`; nil where it cannot be had, or is no image UIKit knows.
func imageOf(_ url: URL, from: String, assets: FileAssets) async -> UIImage? {
    do {
        switch resolveLink(from, url.absoluteString) {
        case .external: return UIImage(data: try await URLSession.shared.data(from: url).0)
        case .file(let rel): return UIImage(data: try await assets.data(rel))
        case .anchor, .inert: return nil
        }
    } catch {
        logger.info("an image is not shown: \(error)")
        return nil
    }
}

nonisolated private let logger = Logger(subsystem: "dev.fmap.isbell", category: "markdown-images")
