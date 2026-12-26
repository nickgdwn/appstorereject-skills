# Android release target

Use this to confirm an Android target. You don't need Play Console access.

## Find the package name

| Project | Where to look |
|---|---|
| Expo, no `android/` folder | `expo.android.package` in `app.json` or `app.config.*` |
| Expo with an `android/` folder | Both the Expo config and `android/app/build.gradle`. If they differ, ask which one the release build uses |
| React Native CLI | `applicationId` in `android/app/build.gradle` or `build.gradle.kts` |
| Native Android | `applicationId` in the app module's Gradle file |

Use `applicationId`, not `namespace`. Product flavors and `applicationIdSuffix` can produce several package names, so ask which one goes to Google Play.

## What stays with the developer

Ask the developer to do these in Play Console themselves:

- Complete app access instructions, the Data safety form, and content declarations
- Read policy messages, appeal, and submit

Never ask for a Google password, a verification code, or a service account key. If they offer one, don't open or repeat it. No check in these skills uses it.
