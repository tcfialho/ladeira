import { freshTotals } from './data.js';
// Progress lives in this browser and, when the page offers it, in the player's private cloud record.
const KEY = 'ladeira.save';
const fresh = () => ({ v: 1, xp: 0, level: 1, totals: freshTotals(), done: {}, best: { time: 0, score: 0, ghost: [], splits: [] }, missions: [], daily: null, lastDay: '', gear: { tyre: 'misto', shock: 'padrao', bar: 'largo', kit: 'base' }, set: { volume: 0.8, shake: 1, mount: 'helmet', sense: 1, assist: null, control: null, lefty: 0, pad: 1, haptic: 1, quality: 'auto' }, tips: {}, seen: 0, at: 0 });
const fill = (d) => { const f = fresh(); const o = { ...f, ...d }; for (const k of ['totals', 'best', 'gear', 'set']) o[k] = { ...f[k], ...(d?.[k] || {}) }; if (d?.set && !('control' in d.set) && o.set.assist === 1) o.set.assist = null; return o; }; // 1 was only the old default
export function merge(a, b) { // never lose progress made on another device
  const [n, o] = a.at >= b.at ? [a, b] : [b, a], m = fill(structuredClone(n)); m.level = Math.max(a.level, b.level); m.xp = a.level === b.level ? Math.max(a.xp, b.xp) : (a.level > b.level ? a : b).xp;
  for (const k of Object.keys(m.totals)) m.totals[k] = Math.max(a.totals[k] || 0, b.totals[k] || 0); m.done = { ...o.done, ...n.done }; m.tips = { ...o.tips, ...n.tips };
  const t = [a, b].filter((x) => x.best.time > 0 && x.best.track === n.best.track).sort((x, y) => x.best.time - y.best.time)[0]; if (t) Object.assign(m.best, { time: t.best.time, ghost: t.best.ghost, splits: t.best.splits }); m.best.score = Math.max(a.best.score, b.best.score); return m;
}
export function openSave(onChange) {
  let data; try { data = fill(JSON.parse(localStorage.getItem(KEY) || '{}')); } catch { data = fill({}); }
  let doc = null, writing = false, again = false;
  const cloud = async () => { if (!doc) return; if (writing) { again = true; return; } writing = true; try { await doc.set(JSON.parse(JSON.stringify(data))); } catch {} writing = false; if (again) { again = false; cloud(); } };
  const api = { get data() { return data; }, write() { data.at = Date.now(); try { localStorage.setItem(KEY, JSON.stringify(data)); } catch {} cloud(); }, cloud: false };
  (async () => {
    const c = window.claude; if (!c?.use) return; const [db, user] = await Promise.all([c.use('db'), c.use('user')]); if (!db || !user) return;
    const id = await user.id(); if (!id) return; const d = db.doc(`data/users/${id}/save`), snap = await d.get(); if (!snap.exists && snap.metadata?.fromCache) return;
    if (snap.exists) { data = merge(data, fill(structuredClone(snap.data()))); try { localStorage.setItem(KEY, JSON.stringify(data)); } catch {} onChange?.(); }
    doc = d; api.cloud = true; if (data.totals.runs) cloud();
  })().catch(() => {});
  return api;
}
