# ✦ Schedule Scanner

![Review, Today, Week and Courses screens](docs/screenshots/phones.png)

Take a photo of the schedule table on a TIP registration form and get the same Today / Week / Courses app as the [2nd Sem Schedule](../2nd%20Sem%20Schedule) prototype, built from your own schedule. Anyone with this format can use it. Runs as a web page or as an Android app, fully offline.

## How it works

1. **Take a photo** or **choose a picture** of the schedule table (a portal screenshot works best).
2. Turn it upright if needed, then tap **Scan this photo**. Scanning takes about 10–30 seconds on a phone. Nothing is uploaded.
3. **Check your schedule.** Anything the scanner wasn't sure about is highlighted in amber. Compare with **View photo**, fix the field or tap **Looks right**. You can add, remove or recolor courses and class times.
4. **Save.** The app shows Today, Week and Courses. In the Android app, class reminders and the home-screen widget follow the saved schedule.

Use the ⋮ menu to edit, rescan or delete the schedule. **Or type it in yourself** skips scanning entirely.

### What the scanner reads

```
Full Term (Nov 11, 2026 to Apr 10, 2027)
CS 409   Mobile Computing             IT32S1   Mo  12:30 PM - 01:30 PM  Q-5315  3
                                               We  10:30 AM - 01:30 PM  Q-5213
IT 001   Information Assurance and    IT32S2   Mo  11:30 AM - 12:30 PM  Q-5411  3
         Security 1                            Th  10:30 AM - 01:30 PM  Q-3205
...                                                 TOTAL CREDIT UNITS:   24
```

Course code, title (including wrapped lines), section, units, each day / time / room row, the term dates, and the total units.

How it copes with phone photos:

- **Clean-up first:** grayscale, shadow removal (dividing out the paper's shading), contrast stretch.
- **Three passes, then a vote:** the photo is read at three sizes and each field takes the majority reading. Any field where the passes disagreed is highlighted for review.
- **Auto-fixes**, each one highlighted for review:
  - 6 ↔ 8 swaps in times, caught because a class can't end before it starts and a lab normally starts when its lecture ends.
  - Sections rebuilt from the pattern your other sections share ("T3282" → IT32S2).
  - Rooms with a letter suffix ("Q-53078" → Q-5307B).
  - Title typos corrected against a list of common course words.
- **Safety checks:** overlapping classes, a time that ends before it starts, and a units total that doesn't match the form.

On a blurry photo, expect to fix a course code or a room. Days and times came through correct on the test photo.

## Project layout

```
web/       the app: index.html (screens + styles), app.js (views, review/edit), scan.js (image clean-up, OCR, parser)
web/vendor/tesseract/   offline text reader (Tesseract.js 5, English LSTM model)
android/   WebView wrapper: manifest, Java source, icons, widget layouts, build script
apk/       the built, signed APK (after you build it)
```

To try the web version on a computer, serve the folder rather than double-clicking the file, because the text reader won't load from `file://`:

```
cd web
python -m http.server 8000
```

Then open http://localhost:8000.

## Building the APK

Same toolchain as the prototype: JDK 17+, the Android SDK (`build-tools;35.0.0`, `platforms;android-35`) and Git Bash on Windows. No Gradle.

1. Create `android/signing.properties` containing `KEYSTORE_PASS=<choose a password>`.
2. Run `sh android/build.sh`.

The first build creates `android/release.keystore`. Keep it, because updates must be signed with the same key. The APK is about 15 MB because the text reader is bundled, and it installs next to the 2nd Sem Schedule app (package `com.schedscan.app`).

## Android extras

- **Camera / gallery:** "Take a photo" opens the camera app; "Choose a picture" opens the gallery or files.
- **Reminders:** a notification 10 minutes before each class, and when a lab moves rooms. It shows in full on the lock screen and clears itself when the class ends. Notification permission is requested after the first save.
- **Widget:** shows the current or next class, and can be resized from small to large. Long-press the home screen, choose Widgets, then Sched Scanner.

## Troubleshooting

- **"The text reader could not start"** in the Android app: update *Android System WebView* (or Chrome) from the Play Store, then try again.
- **Nothing found:** make sure the table is upright and fills the frame. Retake in even light, or use a portal screenshot.

## Credits

Text recognition: [Tesseract.js](https://github.com/naptha/tesseract.js) (Apache 2.0). Fonts: Unbounded, Manrope, JetBrains Mono (SIL Open Font License).
