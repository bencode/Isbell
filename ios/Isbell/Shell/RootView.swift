import SwiftUI

struct RootView: View {
    @Environment(AppModel.self) private var app

    var body: some View {
        switch app.phase {
        case .join:
            NavigationStack { WelcomeView() }
        case .joined(let store):
            MainTabs().environment(store)
        }
    }
}
