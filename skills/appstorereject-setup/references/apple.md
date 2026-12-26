# iOS release target

Use this to confirm an iOS target. You don't need App Store Connect access.

## Find the bundle ID

| Project | Where to look |
|---|---|
| Expo, no `ios/` folder | `expo.ios.bundleIdentifier` in `app.json` or `app.config.*` |
| Expo with an `ios/` folder | Both the Expo config and the Xcode project. If they differ, ask which one the release build uses |
| React Native CLI | The Xcode project in `ios/` |
| Native iOS | `PRODUCT_BUNDLE_IDENTIFIER` for the Release configuration of the app target |

Ignore test targets, widgets, extensions, and watch apps. If staging and production use different IDs, ask which one goes to App Review.

## What stays with the developer

Ask the developer to do these in App Store Connect themselves:

- Enter the reviewer's demo account under App Review Information → Sign-In Information
- Read reviewer messages, attach recordings, and submit

Never ask for an Apple Account password, a verification code, or a `.p8` key. If they offer one, don't open or repeat it. No check in these skills uses it.
