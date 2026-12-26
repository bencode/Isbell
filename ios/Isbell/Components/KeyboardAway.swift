// Putting the keyboard away.

import SwiftUI

@MainActor func putKeyboardAway() {
    UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
}

/// A slide down puts the keyboard away. UIKit's, as SwiftUI's DragGesture beside the text's own gestures
/// also takes the slide that scrolls the text, or that moves its cursor after a long press.
struct SlideKeyboardAway: UIGestureRecognizerRepresentable {
    final class Coordinator: NSObject, UIGestureRecognizerDelegate {
        /// Mostly down, from where nothing under the finger can still scroll that way.
        func gestureRecognizerShouldBegin(_ gesture: UIGestureRecognizer) -> Bool {
            guard let pan = gesture as? UIPanGestureRecognizer, let view = pan.view else { return false }
            let speed = pan.velocity(in: view)
            guard speed.y > abs(speed.x) else { return false }
            let touched = view.hitTest(pan.location(in: view), with: nil) ?? view
            return !sequence(first: touched, next: \.superview).contains { above in
                guard let scroll = above as? UIScrollView else { return false }
                return scroll.contentOffset.y > 1 - scroll.adjustedContentInset.top
            }
        }

        /// Beside the text's scrolling, which takes a slide even at its top.
        func gestureRecognizer(_ gesture: UIGestureRecognizer,
                               shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool {
            other is UIPanGestureRecognizer && other.view is UIScrollView
        }
    }

    func makeCoordinator(converter: CoordinateSpaceConverter) -> Coordinator { Coordinator() }

    func makeUIGestureRecognizer(context: Context) -> UIPanGestureRecognizer {
        let pan = UIPanGestureRecognizer()
        pan.maximumNumberOfTouches = 1
        pan.delegate = context.coordinator
        return pan
    }

    func handleUIGestureRecognizerAction(_ pan: UIPanGestureRecognizer, context: Context) {
        if pan.state == .began { putKeyboardAway() }
    }
}
