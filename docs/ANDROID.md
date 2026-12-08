# Building the Android app (APK)

The Android app is **the same website** wrapped in a native shell by [Capacitor](https://capacitorjs.com).
No code was rewritten: the files in `js/`, `css/` and `index.html` are copied into the app.

There are two ways to get the APK. **Route A needs no Android Studio.**

## Route A: let GitHub build it (recommended)

1. Push the whole project (including the `.github` folder) to your GitHub repository.
2. On GitHub open the **Actions** tab, choose **Build Android APK** on the left, then **Run workflow**.
3. Wait for the green check. The first build is slow (roughly 10 to 20 minutes, an estimate).
4. Open the finished run, scroll to **Artifacts**, and download **spending-tracker-debug-apk**. Unzip it: inside is `app-debug.apk`.
5. Copy the APK to your phone (USB cable, Google Drive, email, or Bluetooth).
6. On the phone, open the file. Android will ask you to allow installing from this source: allow it for that one app (Files or Chrome), then tap **Install**.
   Google Play Protect may warn that the app is from an unknown developer. This is normal for a class project that is not on the Play Store. Choose **Install anyway**.

To rebuild after you change the website code: commit, push, and run the workflow again.

## Route B: build on your own computer

You need Node.js 22, JDK 21 and Android Studio (which brings the Android SDK).

```
npm install
npm run build:web
npx cap add android
```

Copy the app icons into the new Android project:

- macOS or Linux: `cp -r native/android-res/. android/app/src/main/res/`
- Windows (Command Prompt): `xcopy /E /Y native\android-res\* android\app\src\main\res\`

Then:

```
npx cap sync android
npx cap open android
```

In Android Studio press the green Run button (emulator or a phone with USB debugging), or use **Build, Build Bundle(s) / APK(s), Build APK(s)**.
The APK appears at `android/app/build/outputs/apk/debug/app-debug.apk`.
After later code changes run `npm run android:sync` and build again.

## What is different inside the app

| Topic | In the browser | In the Android app |
|---|---|---|
| Install button | Shown when the browser allows it | Hidden (it is already installed) |
| Offline | Service worker caches the files | Not needed: the files are inside the APK |
| Export JSON, CSV, Excel | Downloads a file | Opens the phone's share sheet (save to Drive, send by email, and so on) |
| Backup reminder | Counts a backup when the file is downloaded | Counts it only if you finish the share sheet (closing it does not count) |
| Back button | Browser back | Closes the open form, then goes back through screens, then leaves the app |
| Your data | Stored by the browser for the website | Stored inside the app. It is **separate** from the website's data |
| Security header (CSP) | Sent by Vercel | Not applied. See limits below |

To move data from the website to the app: on the website use **Export backup**, then in the app use **Import backup**.

## Limits and honesty notes

- **What was tested:** the app's behavior inside a *simulated* Android shell (a fake Capacitor object in an automated browser test). Those tests prove our code calls the plugins correctly.
- **What was not tested:** the real Gradle build, the real plugins, installing on a real phone, the app icon on a real launcher, and how the top bar sits under the status bar on Android 15 and newer.
- **This is a debug APK.** It is signed with a throwaway debug key, which is fine for sideloading and class demos. The Google Play Store needs a release-signed bundle, which this project does not produce.
- **No CSP header inside the app.** A meta-tag policy could block Capacitor's own bridge on some devices, and we could not test that, so we left it out. The app loads only its bundled files, and user text is still escaped with `esc()`.
- **Data can be lost:** uninstalling the app deletes its data. Export a backup first.
- **Android only.** An iPhone app needs a Mac with Xcode and an Apple developer account.

## Troubleshooting

| Problem | What to try |
|---|---|
| The workflow fails at `npm install` with "No matching version" | Open `package.json` and check the `@capacitor/...` versions exist on npmjs.com; make them all the same major version |
| The workflow fails at `cap add android` or Gradle | Open the failed step in the Actions log, copy the red error lines, and ask for help with them |
| Gradle says an SDK or licence is missing | Local build: open Android Studio, SDK Manager, install the SDK it names, and accept the licences |
| Phone says "App not installed" | Uninstall any older copy first (a different signing key blocks updates), then install again |
| The top bar is hidden under the phone's status bar | Android 15+ edge-to-edge issue. In `capacitor.config.json` the key `adjustMarginsForEdgeToEdge` is already set to `force`; if it still overlaps, tell us your Android version |
| Exports show no "Save to device" option | Choose Drive, Files or Gmail in the share sheet; the sheet's options depend on your phone |
| Records are missing in the app | The app has its own storage. Import a JSON backup from the website |
