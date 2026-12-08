/**
 * Daily Reading sync backend (Google Apps Script).
 *
 * Keeps one JSON file, "daily-reading-data.json", in your Google Drive.
 * Each device sends its copy; this script merges it with the stored copy
 * (newer record wins, see mergeStates) and sends the result back.
 *
 * Setup (once):
 *   1. Run `setup` from the editor. It creates the key and the Drive file
 *      and prints the key in the execution log.
 *   2. Deploy > New deployment > Web app. Execute as: Me. Who has access:
 *      Anyone. Copy the web app URL (ends in /exec).
 *   3. In the app: Sync > paste the URL and key > Connect.
 *
 * "Anyone" only means the URL is reachable; every request must carry the key.
 */

const FILE_NAME = 'daily-reading-data.json';

function setup() {
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('KEY')) {
    props.setProperty('KEY', Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, ''));
  }
  dataFile_();
  Logger.log('Your key: ' + props.getProperty('KEY'));
}

function doGet() {
  return json_({ ok: true, app: 'daily-reading', version: 1 });
}

function doPost(e) {
  let body;
  try {
    body = JSON.parse(e.postData.contents);
  } catch (err) {
    return json_({ ok: false, error: 'Bad request' });
  }
  const key = PropertiesService.getScriptProperties().getProperty('KEY');
  if (!key || body.key !== key) return json_({ ok: false, error: 'Wrong key' });

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return json_({ ok: false, error: 'Busy, try again' });
  try {
    const file = dataFile_();
    const stored = JSON.parse(file.getBlob().getDataAsString() || '{}');
    const merged = mergeStates(stored, body.state);
    const text = JSON.stringify(merged);
    if (text !== JSON.stringify(stored)) file.setContent(text);
    return json_({ ok: true, state: merged });
  } finally {
    lock.releaseLock();
  }
}

function dataFile_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('FILE_ID');
  if (id) {
    try { return DriveApp.getFileById(id); } catch (err) { /* deleted: make a new one */ }
  }
  const file = DriveApp.createFile(FILE_NAME, '{}', 'application/json');
  props.setProperty('FILE_ID', file.getId());
  return file;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// Copied from js/merge.js. Keep the two identical (tools/check.mjs verifies it).
// MERGE-START
function mergeStates(a, b) {
  a = a || {};
  b = b || {};
  const newer = (x, y) => {
    if (!x) return y;
    if (!y) return x;
    return (y.updatedAt || 0) > (x.updatedAt || 0) ? y : x;
  };
  const mergeMap = (x, y) => {
    const out = {};
    const keys = new Set([...Object.keys(x || {}), ...Object.keys(y || {})]);
    for (const k of keys) out[k] = newer((x || {})[k], (y || {})[k]);
    return out;
  };
  // settings is one record; every other top-level key is a map of records by id.
  const out = { v: 1, settings: newer(a.settings, b.settings) || {} };
  const kinds = new Set(['progress', 'entries', 'drafts', 'cards', 'links', 'bound', 'deck', 'structures', 'reviews',
    ...Object.keys(a), ...Object.keys(b)]);
  for (const k of kinds) {
    if (k === 'v' || k === 'settings') continue;
    out[k] = mergeMap(a[k], b[k]);
  }
  return out;
}
// MERGE-END
