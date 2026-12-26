# Isbell for iOS

A native iPhone client for an Isbell space. It talks to the same relay as the web client and
reads the same protocol, checked against `crates/isbell-proto/tests/vectors.json`. Like the web
client, it opens a WebRTC direct link to each machine when it can, and uses the relay otherwise.

Work in progress: it joins a space, lists its sessions, projects and machines, and reads a
session's conversation as its agent records it.

## Layout

```text
ios/
├── Isbell.xcodeproj    the app target; Isbell/ is a synchronized folder
├── Isbell/             the app (SwiftUI, main-actor by default)
│   ├── Core/           the space key, the connection, what views observe
│   ├── Shell/          the root and the screens around the features
│   └── Features/       one folder per feature
├── IsbellKit/          the protocol: frames, identity, machine state, the relay connection,
│                       direct links once open and when to use them, agents' records as chat
└── IsbellRTC/          setting up a direct link over WebRTC
```

IsbellKit is a Swift package with no UI and no third-party dependencies, so it builds and tests
on the Mac alone. WebRTC ([stasel/WebRTC](https://github.com/stasel/WebRTC), pinned by
`Package.resolved`) is used only by IsbellRTC, which the app hands to IsbellKit. Markdown is read by
the system's parser and shown by the app's own views, in `Isbell/Components/Markdown`; its formulas
are drawn by [swiftui-math](https://github.com/gonzalezreal/swiftui-math), kept at 0.1.0, as the app
asks it for sizes by an interface not meant for all.

## Requirements

Xcode 27 or later, with an iOS 26 or later simulator.

## Test the protocol

```sh
cd ios/IsbellKit
swift test
```

## Run the app

Open `ios/Isbell.xcodeproj` in Xcode and run the `Isbell` scheme on a simulator, or build from the
command line:

```sh
xcodebuild -project ios/Isbell.xcodeproj -scheme Isbell \
  -destination 'platform=iOS Simulator,name=iPhone 17' -skipPackagePluginValidation build
```

SwiftTerm comes with a build plugin that writes its version and terminfo tables: Xcode asks to trust
it on the first build, and the command line needs `-skipPackagePluginValidation`.

On first launch, paste the key that `isbell space show` prints on any of your machines, or a link
carrying it as `#k=…`. The key is kept in the iPhone's Keychain, on this device only.

To run on a device, pick your own team under Signing & Capabilities; leave that change out of
commits.
