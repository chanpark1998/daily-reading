// Daily Reading summary for other apps on the same site (your Today app).
//
// Today lives at chanpark1998.github.io/Calendar/ and Daily Reading at
// chanpark1998.github.io/daily-reading/, so in Safari they share storage and
// Today can import this file directly:
//
//   const { dailyReadingSummary } = await import('/daily-reading/share/summary.js');
//   const s = await dailyReadingSummary();
//   // s = { label: "Acts 7", detail: "from verse 17", done: false, day: 23, of: 260,
//   //       weekCount: 2, weekGoal: 5, url: "https://…/daily-reading/#today" }
//
// It reads what this browser has saved. If sync is set up here, it also asks
// your Apps Script for the latest copy, so readings finished on another device
// count. It only reads: it never changes your data.

import { mergeStates } from '../js/merge.js';

const BASE = new URL('../', import.meta.url);

const pad = (n) => String(n).padStart(2, '0');
const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function local(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}

async function remote(cfg) {
  if (!cfg?.url || !cfg?.key || !navigator.onLine) return null;
  try {
    // Sending an empty copy merges nothing in, and the reply is the stored copy.
    const res = await fetch(cfg.url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ key: cfg.key, state: {} }), redirect: 'follow' });
    const body = await res.json();
    return body.ok ? body.state : null;
  } catch { return null; }
}

export async function dailyReadingSummary() {
  const state = mergeStates(local('daily-reading:state'), await remote(local('daily-reading:sync')));
  const [books, plans] = await Promise.all([
    fetch(new URL('data/books.json', BASE)).then((r) => r.json()),
    fetch(new URL('data/plans/index.json', BASE)).then((r) => r.json()),
  ]);
  const meta = plans.find((p) => p.id === state.settings?.plan) ?? plans[0];
  const plan = await fetch(new URL(`data/plans/${meta.file}`, BASE)).then((r) => r.json());
  const prog = state.progress?.[plan.id] ?? {};
  const pos = (prog.pos ?? 0) % plan.readings.length;
  const name = (ref) => { const [b, c] = ref.split(' '); return `${books.find((x) => x.id === b)?.name ?? b} ${c}`; };

  const entries = Object.values(state.entries ?? {}).filter((e) => !e.deleted);
  const today = dayKey(new Date());
  const doneToday = entries.some((e) => e.date === today && e.planId === plan.id);
  const sunday = new Date(); sunday.setDate(sunday.getDate() - sunday.getDay());
  const weekDays = new Set(entries.filter((e) => e.date >= dayKey(sunday)).map((e) => e.date));
  const resume = prog.resume && prog.resume.idx === pos ? prog.resume.from : null;

  return {
    label: name(plan.readings[pos]),
    detail: resume ? `from verse ${resume}` : '',
    done: doneToday,
    day: pos + 1,
    of: plan.readings.length,
    weekCount: weekDays.size,
    weekGoal: plan.daysPerWeek ?? 7,
    url: new URL('#today', BASE).href,
  };
}
