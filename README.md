# Horus 0.1%

Android planner with a daily schedule, sleep alarms, medicine reminders, workouts, tasks, subscriptions, CS2 and YouTube tracking, and home screen widgets.

Version **1.18** (19) uses package `com.nightshift.planner` and requires Android 8.0 (API 26) or newer. The original package name and storage keys are retained for upgrades. The WebView UI lives in `work/nightshift/app/src/main/assets`. Native Java code and Android resources are alongside it in `java` and `res`.

## Test

From the repository root, use Node.js 22 or newer.

```powershell
node --test work/nightshift/tests/*.test.cjs
```

For phone-size browser checks, install Playwright and point `CHROME_PATH` at a local Chrome executable if it is outside the default Windows location.

```powershell
npm install --no-save --package-lock=false playwright
node work/check-118.cjs
```

The browser checks use sample data and exercise both themes. They do not test Android alarms. The separate instrumentation runner in `work/deviceqa` changes app data. Use it only on a disposable emulator.

## Build on Windows

Use PowerShell 7.4+, JDK 17, Android SDK Platform 35 and Build Tools 35.0.0. Set `JAVA_HOME` and `ANDROID_HOME` to the JDK and SDK folders. The script invokes Android tools directly without Gradle.

```powershell
$signing = Join-Path $env:LOCALAPPDATA 'HorusTestSigning'
$apk = Join-Path $PWD 'outputs/Horus-test.apk'
./work/nightshift/Build.ps1 -Jdk $env:JAVA_HOME `
  -BuildTools "$env:ANDROID_HOME/build-tools/35.0.0" `
  -AndroidJar "$env:ANDROID_HOME/platforms/android-35/android.jar" `
  -SigningDirectory $signing -Apk $apk
```

An empty signing directory creates a fresh test identity. Keep signing files outside the repository. A test signature cannot update a differently signed installation.

For an in-place update, set `$signing` to the existing external directory containing the original `nightshift.p12` (alias `nightshift`) and matching `signing.dpapi` for the current Windows user. Check that both files exist before building, choose a separate output path, and use a higher version code than the installed build. Compare the signer certificate SHA-256 of both APKs using `apksigner verify --print-certs` before installing. Keep the original installation and its data intact.
