# Daily Reading

One chapter a day, with notes and a place to reflect. It's an installable web app (PWA) that works offline on iPhone, iPad and Mac, and syncs through your own Google Drive.

- **Plan:** Navigators 5x5x5 New Testament, by default a paragraph a day (about 4 verses, a minute, split at the BSB's own paragraph breaks), with "Keep going" for more. A section a day and a chapter a day are one tap away under Plan and place; your place carries over between them. Writing is optional: a line if something stood out, or just tap Done. Plans are data files, so more can be added (see below).
- **Text:** Berean Standard Bible (public domain), with ESV and NLT links that open the Bible app.
- **Notes:** Tyndale Open Study Notes (CC BY-SA 4.0), plus book walk-throughs, chapter orientation and explainers written for this app.
- **Reflection:** one line a day, with SOAP (Scripture, Observation, Application, Prayer) folded underneath. Tap verses to pin them. Drafts save as you type.
- **Vineyard:** the top of the Shelf is an ink-wash row of vines, one plant per book in Bible order and one vine per kind of book. Every day you write on grows a leaf, sized by how much you wrote; every finished book hangs a bunch of grapes. Leaves start light green and deepen over a few months, and turn gold after a year. Tap a leaf to read that day. On the done screen, today's leaf unfurls. Drawn by `js/vine.js`.
- **Shelf:** every book is a spine that fills as you read and write. Finish a book and bind it: say what it's about in your own words and pick its key verse. Milestones mark the way.
- **Idea cards are retired.** Older cards, links and structure notes stay in your data and sync, but the app no longer asks for them.
- **Map:** built for you from what you write, nothing extra to do. Every day you wrote is a dot; days connect when they pin the same verse, when their verses point to each other by cross-reference, or when you read the same passage again. Words you keep coming back to across chapters, and any #tags you type in a reflection, become themes that grow into hubs. It settles like Obsidian's graph: drag a dot and its neighbours follow, tap to focus. See `js/graph.js` and `js/map.js`.
- **Echoes:** while you read, earlier reflections connected to the passage wait under "From your notes", folded away until you open them.
- **Key-verse deck:** each bound book adds its key verse; a short spaced review brings them back.
- **Notebook:** everything you've written, book by book, ready to print or save as PDF.
- **Short days:** "Short on time? Read just the next section" stops at the end of the next section and still counts as a day. Next time picks up at the following verse.
- **Looking back:** each Sunday, last week's reflections wait on the Shelf (a dot on the tab). Star the day that mattered most; starred days stand out on the map. Or skip.

## Install on your devices

1. **iPhone / iPad:** open the site in Safari → Share → **Add to Home Screen**.
2. **Mac:** open it in Safari → File → **Add to Dock**. In Chrome, use the install icon in the address bar.

After the first visit it works with no connection. Bible text and notes for every book in your plan download in the background.

## Set up sync (once)

Sync is optional. Without it, everything stays on the device you use.

1. Go to [script.new](https://script.new) to make a new Apps Script project. Name it "Daily Reading sync".
2. Replace the contents of `Code.gs` with [`backend/Code.gs`](backend/Code.gs) and save.
3. Pick `setup` in the function menu and click **Run**. Approve access to your Drive. The execution log prints your **key**.
4. **Deploy → New deployment →** type **Web app**. Execute as **Me**; who has access **Anyone**. Deploy and copy the **web app URL** (it ends in `/exec`).
5. In the app, open **Sync**, paste the URL and key, and tap **Connect**.
6. Tap **Link another device** and open that link on your other devices. They connect in one tap.

Your data lives in one file in your Drive, `daily-reading-data.json`. Anyone without the key is refused. If you edit `Code.gs` later, use **Deploy → Manage deployments → Edit → New version** so the URL stays the same.

### How sync works

Each device keeps a full copy and works offline. When it's online, it sends its copy and gets back the merged result. Sync runs when the app opens, a couple of seconds after any change, when you switch away, and every few minutes. For each record (position in a plan, a finished reading, a draft, settings), the most recently changed copy wins. Finished readings are never deleted by sync. The rules live in `js/merge.js` and are copied into `backend/Code.gs`.

## Using it from the Today app and a widget

Both apps live on `chanpark1998.github.io`, so in Safari the Today app can read Daily Reading's summary directly:

```js
const { dailyReadingSummary } = await import('/daily-reading/share/summary.js');
const s = await dailyReadingSummary();
// { label: "Acts 7", detail: "from verse 17", done: false, day: 23, of: 260,
//   weekCount: 2, weekGoal: 5, url: "https://chanpark1998.github.io/daily-reading/#today" }
```

Show it as a step in the morning routine: `📖 ${s.label} ${s.detail}`, checked when `s.done`, linking to `s.url`. It reads this browser's copy and, if sync is set up in Safari, asks your Apps Script for the latest, so readings done on another device count. It never changes your data.

For the Scriptable widget, `share/scriptable-widget.js` has `dailyReadingLine()` (returns text like `📖 Acts 7 · 2/5 this week`) and a one-time `setupDailyReading()` that stores the sync URL and key in Scriptable's Keychain.

## Project layout

```
index.html, css/, js/        the app (plain ES modules, no build step)
  js/app.js                  page logic
  js/store.js                your data on this device
  js/sync.js                 talks to the Apps Script backend
  js/merge.js                merge rules (shared with the backend)
  js/refs.js                 reading references like "MAT 5:1-26"
  js/data.js                 loads content from data/
sw.js                        offline support (service worker)
backend/Code.gs              Apps Script sync backend
data/                        generated content: Bible text, notes, plans, guides
content/                     source text for the guides (edit these)
tools/                       build, stamp and check scripts
```

## Adding or changing a plan

A plan is a JSON file in `data/plans/` plus an entry in `data/plans/index.json`:

```json
{
  "id": "gospels-90",
  "name": "The Gospels in 90 days",
  "short": "Gospels",
  "description": "…",
  "daysPerWeek": 7,
  "readings": ["MRK 1", "MRK 2", "MAT 5:1-26", "…"]
}
```

Each reading is a book code from `data/books.json` (USFM codes such as `MRK`, `1CO`, `PSA`) and a chapter, optionally with a verse range. The whole Bible text and Tyndale notes are included, so plans can use any book. The written guides (walk-throughs, explainers) currently cover the New Testament; other books show Tyndale's introduction and notes. Each plan keeps its own place, so switching plans and coming back doesn't lose anything.

To make a section-a-day version of any chapter plan (and refresh verse counts in `books.json`):

```sh
python3 -I tools/make_section_plan.py <chapter plan id> <new plan id>
python3 -I tools/make_paragraph_plan.py <chapter plan id> <new plan id>   # a paragraph a day
```

Run it again after `build_data.py`, which rewrites `books.json`.

## Before you push a change

```sh
node tools/check.mjs     # merge rules, plan references, data files
python3 tools/stamp.py   # refreshes the offline copy on every device
```

`stamp.py` changes `sw.js`'s version, which is what tells installed apps to pick up the new version.

## Rebuilding data/

`tools/build_data.py` regenerates `data/` from:
- the BSB USFM files: <https://github.com/usfm-bible/examples.bsb>
- Tyndale Open Study Notes XML: <https://github.com/TyndaleDigitalProduct/CrossTrails> (`data/tor_xml/Tyndale Open Study Notes`)
- the guide text in `content/`

```sh
python3 -I tools/build_data.py <bsb_dir> <tyndale_dir> content/notes content/walk content/explain data <openbible_cross_references.txt>
```

## Credits

- Scripture: *The Holy Bible, Berean Standard Bible* (BSB), dedicated to the public domain.
- Study notes and book introductions: Tyndale Open Study Notes, © 2022 Tyndale House Publishers, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Reformatted; wording unchanged.
- Reading plan: The Navigators 5x5x5 New Testament Bible Reading Plan, reprinted for non-commercial use.
- Cross-references: OpenBible.info, CC BY (filtered to stronger links).
- Fonts: Literata and Inter (SIL Open Font License).
