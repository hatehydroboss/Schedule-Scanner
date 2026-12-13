# ✦ Schedule Scanner

![Review, Today, Week and Courses screens](docs/screenshots/phones.png)

**Scan your TIP registration form and your class schedule organizes itself.**
Take a photo of the schedule table and the app turns it into a timetable, with class reminders and a home-screen widget. Everything runs on your phone, offline. Nothing is uploaded.

**Try it:** https://schedule-scanner-tip.web.app · **Android app:** `apk/Schedule-Scanner.apk`

---

## How the app works

### 1. Open the app
A short splash screen appears, then the **Welcome** screen. A new install has no schedule and no sample data. Everyone starts with their own.

### 2. Scan your schedule
Tap **Take a photo** or **Choose a picture**, and pick a photo of the schedule table on your registration form. A screenshot from the student portal works best.
Turn the photo upright if needed, then tap **Scan this photo**. Reading the photo takes about 10–30 seconds on a phone.

### 3. Check the results
The app shows every course it found: code, title, section, units, and each day, time and room.
- Anything the scanner wasn't sure about is **highlighted in amber**. Fix it, or tap **Looks right**.
- **View photo** shows your photo so you can compare.
- You can add, remove or recolor courses and class times.

Don't want to scan? **Or type it in yourself** lets you enter the schedule by hand.

### 4. Save. The schedule organizes itself
| Screen | What it shows |
|---|---|
| **Today** | Your next class (or the one you're in), today's classes, and how far you are into the term |
| **Week** | A Monday–Saturday timetable of all your classes |
| **Courses** | Every course with its code, section, units and weekly hours |

In the Android app you also get:
- **Reminders:** a notification 10 minutes before each class, and when a lab moves to another room. It shows on the lock screen and clears itself when the class ends.
- **Widget:** your current or next class on the home screen. Long-press the home screen, choose **Widgets**, then **Sched Scanner**.

### 5. New term, new scan
When the term ends, the app reminds you to scan your new registration form:
- A banner on Today, starting a week before the last day of the term.
- A notification the morning after the term ends (Android).
- The widget shows **"Term over · tap to scan new schedule"**.

Scan the new form and it replaces the old schedule, reminders and widget.

Use the **⋮** menu anytime to edit, rescan or delete your schedule.

---

## Your data
- The photo is read **on your device**. It is never uploaded.
- Your schedule is stored only on your phone (or in your browser on the website). It isn't backed up or copied to a new phone.
- Uninstalling the app or clearing browser data deletes it.

---

## What the scanner reads

It reads the schedule table on a TIP registration form:

```
Full Term (Aug 10, 2026 to Dec 18, 2026)
MATH 101  College Algebra          A1    Mo  08:00 AM - 09:30 AM  R-101   3
                                         We  08:00 AM - 09:30 AM  R-101
ENG 102   Purposive Communication  B2    Tu  10:00 AM - 11:30 AM  R-204   3
...                                               TOTAL CREDIT UNITS:   18
```

That's course code, title (including titles that wrap to a second line), section, units, every day / time / room row, the term dates and the total units.

### How it handles phone photos
- **Cleans up the photo first:** grayscale, shadow removal and contrast boost.
- **Reads three times and votes:** the photo is read at three sizes, and each field takes the reading most passes agree on. Fields where the passes disagreed are highlighted.
- **Fixes common mistakes**, each one highlighted so you can check it:
  - 6 / 8 mix-ups in times, caught because a class can't end before it starts.
  - Sections rebuilt from the pattern your other sections share.
  - Room numbers with a letter at the end.
  - Typos in course titles.
- **Safety checks:** overlapping classes, times that end before they start, and a units total that doesn't match the form.

### Tips for a good scan
- Lay the form flat in good light, with no shadows across the table.
- Fill the frame with the table, from the term line down to *Total credit units*.
- A portal screenshot beats a photo of paper.
- On a blurry photo, expect to fix a course code or a room number.

---

## Troubleshooting
| Problem | Fix |
|---|---|
| "The text reader could not start" (Android) | Update **Android System WebView** (or Chrome) from the Play Store, then try again. |
| Nothing found | Make sure the table is upright and fills the frame. Retake it in even light, or use a portal screenshot. |
| No reminders | Allow notifications for Sched Scanner. On Xiaomi, Oppo, Vivo or Samsung phones, also turn off battery optimization for the app. |
| Website is slow the first time | The first visit downloads the text reader (about 11 MB). Later visits load it from your browser. |

---

## For developers

### Project layout
```
web/        the app: index.html (screens + styles), app.js (views, review/edit), scan.js (image clean-up, OCR, parser)
web/vendor/tesseract/   offline text reader (Tesseract.js 5, English model)
android/    WebView wrapper: manifest, Java source, icons, splash, widget layouts, build script
apk/        the built, signed APK
firebase.json   Firebase Hosting settings (serves web/)
```

### Run the website locally
The text reader won't load from `file://`, so serve the folder instead of opening the file directly:
```
cd web
python -m http.server 8000
```
Open http://localhost:8000.

### Deploy the website
```
firebase deploy --only hosting
```

### Build the APK
You need JDK 17+, the Android SDK (`build-tools;35.0.0`, `platforms;android-35`) and Git Bash on Windows. Gradle isn't used.

1. Create `android/signing.properties` containing `KEYSTORE_PASS=<password>`.
2. Run `sh android/build.sh`.

The first build creates `android/release.keystore`. **Back it up.** Every update has to be signed with the same key. Both signing files are git-ignored.

---

## Credits
Text recognition: [Tesseract.js](https://github.com/naptha/tesseract.js) (Apache 2.0). Fonts: Unbounded, Manrope, JetBrains Mono (SIL Open Font License).
