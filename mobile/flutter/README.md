# Levelmaxing Flutter for Android

This project implements the mobile interface in Dart widgets and runs side by side with the other clients as `org.levelmaxing.flutter`. An Android method channel connects the app to the shared Kotlin services for synthetic account access, encrypted persistence, and the Levelmaxing API.

Use Flutter 3.47 or later, JDK 17 and Android SDK Platform 36. From this directory run:

```powershell
flutter pub get
flutter analyze
flutter test
flutter build apk --debug
```

The APK is written to `build/app/outputs/flutter-apk/app-debug.apk`. The USB and synthetic API setup is described in the [Kotlin client instructions](../kotlin/README.md#build-and-test). For an Android emulator using the host alias, run `flutter run --dart-define=LEVELMAXING_LOCAL_HOST=10.0.2.2`.

The Dart source covers the synthetic account, profile, training, food, progress, journal, settings, coaching, library, recipes, groceries, archive and export flows. Flutter compilation, widget tests, device runs, visual parity and hosted authentication remain open. The app currently has an Android host. See the [delivery ledger](../../docs/engineering/delivery-status.md) for evidence.
