import SwiftData
import SwiftUI

/// Decides what a launch opens onto.
///
/// `StoreMetadata` exists only once an organization has been mirrored, so its
/// absence is the one honest signal that this device has nothing yet.
struct RootView: View {
    let lock: LocalLock
    let clientSupport: ClientSupport

    @Query private var metadata: [StoreMetadata]

    private var hasMirroredOrg: Bool { !metadata.isEmpty }

    var body: some View {
        // An empty store holds nothing worth gating, and a biometric prompt
        // before the app has explained itself teaches people to dismiss the
        // one that matters later.
        LocalLockGate(lock: lock, isArmed: hasMirroredOrg) {
            Group {
                if hasMirroredOrg {
                    MainTabs()
                } else {
                    FirstRunView()
                }
            }
            // On both branches: a walled build's first sync 426s, and without
            // the wall the empty screen would never say why.
            .updateWall(clientSupport)
        }
        // Lagoon buttons are pills. Set once here, it reaches every screen and
        // sheet below.
        .buttonBorderShape(.capsule)
    }
}

/// Machines for the route, Products for pricing and shopping. Each tab keeps
/// its own navigation stack; the last one used is where the app reopens.
private struct MainTabs: View {
    private enum Destination: String {
        case machines
        case products
    }

    @SceneStorage("mainTab") private var selection = Destination.machines

    var body: some View {
        TabView(selection: $selection) {
            Tab("Machines", systemImage: "mappin.and.ellipse", value: Destination.machines) {
                LocationListView()
            }
            Tab("Products", systemImage: "tag", value: Destination.products) {
                ProductListView()
            }
        }
    }
}

/// Shown until this device has mirrored an organization.
///
/// The only screen that routes to sign-in rather than waiting to be found —
/// and only because there is nothing else to show. Once the store has content
/// it never appears again, signed in or not.
private struct FirstRunView: View {
    @Environment(ClerkSession.self) private var session

    var body: some View {
        NavigationStack {
            content
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(.appBackground)
        }
    }

    @ViewBuilder
    private var content: some View {
        Group {
            if session.isSignedIn {
                // This is the one signed-in screen with no other way back to
                // Sign Out, so it gets LocationListView's toolbar too.
                ContentUnavailableView(
                    "Nothing synced yet",
                    systemImage: "arrow.trianglehead.2.clockwise",
                    description: Text("This organization's machines will appear once they sync.")
                )
                .toolbar {
                    ToolbarItem(placement: .topBarTrailing) {
                        NavigationLink(destination: AccountView()) {
                            Image(systemName: "person.crop.circle")
                        }
                        .accessibilityLabel("Account")
                    }
                }
            } else {
                ContentUnavailableView {
                    Label("Welcome to Zenvend", systemImage: "shippingbox")
                } description: {
                    Text("Sign in to pull your organization's machines onto this device.")
                } actions: {
                    NavigationLink("Sign In") { SignInView() }
                        .buttonStyle(.borderedProminent)
                }
            }
        }
    }
}
