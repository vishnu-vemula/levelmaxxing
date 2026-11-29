# Levelmaxing Kotlin for Android

This Android client uses Kotlin and Android views. It installs side by side with the React Native app as `org.levelmaxing.kotlin`. The Flutter Android client shares the Kotlin workspace, weight, and local account services in `workspace/src/main/kotlin`.

## Build and test

Use JDK 17, Android SDK Platform 36 and the checked-in Gradle wrapper. Build from this directory.

```powershell
.\gradlew.bat :app:assembleDebug
```

From the repository root, start the local synthetic API with `pnpm dev:setup` and `pnpm dev:api`. Use Android Studio or authorized ADB to install `app/build/outputs/apk/debug/app-debug.apk`, forward device TCP port 4321 to the local API with `adb reverse tcp:4321 tcp:4321`, and launch **Levelmaxing Kotlin**. Enter a participant token from the ignored `.local/access.env` file and use synthetic records.

The Kotlin protocol journey can run with JDK 17, Kotlin 2.2 or later, a JVM `org.json` JAR and Node 24. From the repository root, compile `WorkspaceJourney.kt` together with `FeatureData.kt`, `LocalWorkspace.kt`, `WeightLog.kt`, `WorkspaceValidation.kt` and `AccountViews.kt`. Run `org.levelmaxing.kotlin.WorkspaceJourneyKt` with the compiled classes, Kotlin standard library and JSON JAR on the classpath. The test starts the actual backend request handler in a child process and exchanges requests over standard input and output. It performs no migrations and stores synthetic state in memory.

## Parity status

The development build supports account access, resumable onboarding, training programs and sets, rest deadlines, manual and package-label food logging, typed barcode lookup, food copy, recipes, groceries, daily check-ins and activity, weight logging, coach review, library guides, archive and export. The Android storage adapter uses account-scoped files encrypted with an Android Keystore key. Workspace, weight, and archive retries preserve the queued operation bytes.

The [delivery ledger](../../docs/engineering/delivery-status.md) records the observed build result and open acceptance work. Pixel comparisons, native storage and accessibility acceptance, hosted Firebase access, account-data migration from the React Native install, and full interaction parity remain open.
