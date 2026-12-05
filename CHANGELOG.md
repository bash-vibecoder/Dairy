# ADiaryT 1.15

- Show the original Added date and time below every task in Todolist and Finished, including seconds and the selected clock format.
- Keep the task creation time unchanged when editing, completing, reopening, restarting, or restoring an encrypted backup.
- Show that the added time is unavailable for older imported tasks without a recorded creation time.
- Android version 1.15 (version code 25), packaged as `ADiaryT-v1.15.apk`.

# ADiaryT 1.14

- Show each finished task's full completion date and time, including seconds and the selected 12-hour or 24-hour clock format.
- Allow editing and unchecking for five minutes after completion, then lock the text and checkbox automatically. Edits do not extend the deadline.
- Preserve task locks across restarts, clock changes, and encrypted restore. Existing finished tasks older than five minutes lock when loaded.
- Keep already locked finished tasks when importing older copies of the same task.
- Android version 1.14 (version code 24), packaged as `ADiaryT-v1.14.apk`.

# ADiaryT 1.13

- Add Todolist next to Notes, with editable tasks that persist across dates, midnight, and app restarts.
- Add a checkbox to each task. Checked tasks move to Finished and display a green checked box; unchecking returns them to Todolist.
- Autosave tasks offline with five-minute word history and include both task tabs in encrypted exports and imports.
- Preserve tasks added only on the device during import, and keep the current task list when restoring an older backup without tasks.
- Android version 1.13 (version code 23), packaged as `ADiaryT-v1.13.apk`.

# ADiaryT 1.12

- Add an offline encrypted backup export and import flow for all dates, Diary entries, Notes, and autosave word history.
- Encrypt backups with AES-256-GCM and a password-derived key (PBKDF2-SHA-256); save as `.adiary` instead of plain text.
- Require a password to decrypt imports and confirm before restoring. Matching dates are replaced; other dates on the device are preserved.
- Android version 1.12 (version code 22), packaged as `ADiaryT-v1.12.apk`.

# ADiaryT 1.11

- Add separate Diary and Notes tabs to every date, with independent text, autosave times, and five-minute word history.
- Keep Diary editable today only; Notes stay editable today and on future dates. Past Notes and all non-today Diary entries are read only.
- Selecting a calendar date opens its Notes tab, including future dates. Future diary entries stay locked, and past diary entries stay read only.
- Label selected and calendar-preview dates by their distance from today, in days.
- Preserve existing diary data while adding Notes; include both labeled sections in local text exports.
- Android version 1.11 (version code 21), packaged as `ADiaryT-v1.11.apk`.

# ADiaryT 1.10

- Combine autosave history and added words into five-minute blocks, such as 18:30–18:34 and 18:35–18:39, instead of one entry per minute.
- Merge existing one-minute logs into five-minute blocks while retaining save counts, word anchors, and the latest edited line and save timestamp.
- Keep normal autosaving after typing pauses; tapping a block closes the log and highlights its surviving added words directly in the diary for five seconds.
- Android version 1.10 (version code 20), packaged as `ADiaryT-v1.10.apk`.

# ADiaryT 1.9

- Tapping a save time closes the log and highlights new words directly inside the diary text for five seconds.
- Keep the diary visible during review, including words added above earlier paragraphs; hide the highlight when typing or switching entries.
- Remove highlighted additions when the user deletes or replaces them before the minute's next autosave.
- Clear inline review marks when typing, switching dates, or after five seconds; no separate word-results window.
- Android version 1.9 (version code 19), packaged as `ADiaryT-v1.9.apk`.

# ADiaryT 1.8

- Automatically show today’s entry when a new local device date begins, whether ADiaryT stays open across midnight or is reopened later.
- Keep yesterday’s saved entry intact and read only in the entry history.
- Android version 1.8 (version code 18), packaged as `ADiaryT-v1.8.apk`.

# ADiaryT 1.7

- Tap an autosave minute to view words added during it, grouped by the actual edited line; new words highlight green for five seconds.
- Track additions inserted into earlier lines without repeating unchanged later words.
- Mark word history from older builds as unavailable rather than guessing.
- Bundle Lora and Noto Naskh Arabic fonts and their SIL notices locally for offline English and Persian diary text.
- Android version 1.7 (version code 17), packaged as `ADiaryT-v1.7.apk`.

# ADiaryT 1.6

- Tap an autosave minute to view words added in that minute, grouped by edited line; highlight additions green for five seconds.
- Track word additions across edits anywhere in the entry, including changes inserted into earlier lines.
- Bundle Lora for Latin diary prose and Noto Naskh Arabic for Persian/Arabic text, under the SIL Open Font License 1.1, for offline use.
- Show autosave history at minute-level precision, grouping saves within the same minute and displaying their count and last edited line.
- Keep saving entry text at each autosave and preserve the exact last save time internally; seconds no longer make duplicate visible rows.
- Merge existing same-minute log entries when loading older saved state.
- Android version 1.6 (version code 16), packaged as `ADiaryT-v1.6.apk`.

# ADiaryT 1.5

- Tap the saved time at the bottom right to open the selected day's autosave time log.
- Keep time logs on the device across restarts, with newest times first and the chosen 12-hour or 24-hour clock format.
- Include the line where the last edit ended with each new autosave; show “Line not recorded” for older saves that have no line metadata.
- Record saves when text actually changes, including clearing text and saving pending edits when leaving the day or backgrounding the app.
- Preserve the last known save time from older app versions, clearly noting that earlier times were not recorded.
- Android version 1.5 (version code 15), packaged as `ADiaryT-v1.5.apk`.

# ADiaryT 1.4

- Keep one shared bottom navigation bar visible on the diary and full-page calendar.
- Remove Settings from the navigation bar and three-dot menu.
- Add direct Dark mode and Clock format options to the three-dot menu on both pages.
- Persist both preferences without replacing or resetting diary text.
- Android version 1.4 (version code 14), packaged as `ADiaryT-v1.4.apk`.

# ADiaryT 1.3

- Open the calendar as a full page with a back button, instead of a popup window.
- Show the corresponding Solar Hijri month names in smaller text below the Gregorian month heading.
- Show both Solar months when a Gregorian month crosses their boundary, including both years at Nowruz.
- Keep future-date previews, two-row day numbers, and read-only past entries.
- Android version 1.3 (version code 13), packaged as `ADiaryT-v1.3.apk`.

# ADiaryT 1.2

- Browse future calendar months and years, and tap future dates to preview their Gregorian and Solar Hijri dates.
- Keep future previews inside the calendar; diary writing remains limited to today, and past entries stay read only.
- Preserve the two-row calendar layout with the smaller Solar Hijri day below the Gregorian day.
- Set the Android app version to 1.2 and version code to 12 for upgrades from earlier builds.
- Derive the APK filename from the app version and verify that the packaged version matches: `ADiaryT-v1.2.apk`.
- Add browser checks for calendar navigation, date previews, read-only history, offline loading, and phone/tablet layout.

## Upstream editor history: AnoteP 1.0

First Android release. Independent Notepad++ inspired editor with a black
adaptive launcher icon featuring a penguin, classic light and optional dark
themes, and two rows of menus and tool icons.

- Fully local editing, all language modes bundled, no Internet permission,
  no accounts or analytics, and Android cloud backup disabled.
- Tabs, local unsaved-work recovery, syntax highlighting, automatic language
  detection from filenames and contents, and per-document language overrides.
- Literal and regex find/replace, capture groups, search in open tabs and local
  folders, bookmarks, folding, split views, line transforms, and macros.
- Shift/Ctrl/Alt modifier buttons, an inverted T arrow cluster, shortcut keys,
  and symbols. Menus stay open when the Android keyboard dismisses.
- Local Android file/folder pickers, text encoding and line-ending controls,
  and a conflict prompt when a file changes outside AnoteP.

Android 8.0+ and a current Android System WebView. 8 MB per file, 30 tabs,
32 MB recovery workspace. Desktop Notepad++ plugins and full feature parity
are outside this release.
