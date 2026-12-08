// Daily Reading line for a Scriptable widget.
//
// Paste dailyReadingLine() into your existing Scriptable widget script and
// call it while building the widget. Once, run setupDailyReading() from the
// Scriptable app and paste your web app URL and key when asked. They are
// kept in Scriptable's Keychain, not in the script.

const DR_SITE = 'https://chanpark1998.github.io/daily-reading/';

async function setupDailyReading() {
  const a = new Alert();
  a.title = 'Daily Reading sync';
  a.addTextField('Web app URL (…/exec)');
  a.addTextField('Key');
  a.addAction('Save');
  await a.present();
  Keychain.set('dr-url', a.textFieldValue(0).trim());
  Keychain.set('dr-key', a.textFieldValue(1).trim());
}

/** e.g. { text: "📖 Acts 7 · 2/5 this week", done: false, url } */
async function dailyReadingLine() {
  if (!Keychain.contains('dr-url')) return { text: '📖 Set up Daily Reading', done: false, url: DR_SITE };
  const post = new Request(Keychain.get('dr-url'));
  post.method = 'POST';
  post.headers = { 'Content-Type': 'text/plain;charset=utf-8' };
  post.body = JSON.stringify({ key: Keychain.get('dr-key'), state: {} });
  const res = await post.loadJSON();
  if (!res.ok) return { text: '📖 Daily Reading', done: false, url: DR_SITE };
  const s = res.state;
  const plans = await new Request(DR_SITE + 'data/plans/index.json').loadJSON();
  const meta = plans.find((p) => p.id === (s.settings || {}).plan) || plans[0];
  const plan = await new Request(DR_SITE + 'data/plans/' + meta.file).loadJSON();
  const books = await new Request(DR_SITE + 'data/books.json').loadJSON();
  const prog = (s.progress || {})[plan.id] || {};
  const pos = (prog.pos || 0) % plan.readings.length;
  const [b, c] = plan.readings[pos].split(' ');
  const name = (books.find((x) => x.id === b) || {}).name || b;
  const pad = (n) => String(n).padStart(2, '0');
  const key = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const entries = Object.values(s.entries || {}).filter((e) => !e.deleted);
  const done = entries.some((e) => e.date === key(new Date()) && e.planId === plan.id);
  const sun = new Date(); sun.setDate(sun.getDate() - sun.getDay());
  const week = new Set(entries.filter((e) => e.date >= key(sun)).map((e) => e.date)).size;
  const goal = plan.daysPerWeek || 7;
  return {
    text: done ? `✓ Read today · ${week}/${goal} this week` : `📖 ${name} ${c} · ${week}/${goal} this week`,
    done,
    url: DR_SITE,
  };
}
