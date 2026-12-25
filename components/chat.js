'use client';
// Messages live here, in this browser on this device (IndexedDB). The server only carries them over.
const mem = new Map();
let dbp = null;
let who = null;
export function openChat(userId) {
  if (who === userId && dbp) return dbp;
  who = userId;
  dbp = new Promise((ok) => {
    try {
      const r = indexedDB.open('khata-chat-' + userId, 1);
      r.onupgradeneeded = () => { r.result.createObjectStore('msgs', { keyPath: 'uid' }).createIndex('chat', 'chat'); };
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ok(null);
    } catch { ok(null); }
  });
  return dbp;
}
const run = async (mode, fn) => {
  const db = await dbp;
  if (!db) return fn(null);
  return new Promise((ok, no) => { const tx = db.transaction('msgs', mode); const out = fn(tx.objectStore('msgs')); tx.oncomplete = () => ok(out?.result ?? out); tx.onerror = () => no(tx.error); });
};
export const saveMsgs = (list) => run('readwrite', (s) => { for (const m of list) { if (s) s.put(m); else mem.set(m.uid, m); } });
export const allMsgs = async () => ((await run('readonly', (s) => (s ? s.getAll() : [...mem.values()]))) || []).sort((a, b) => a.at.localeCompare(b.at));
export const dropMsgs = (uids) => run('readwrite', (s) => { for (const u of uids) { if (s) s.delete(u); else mem.delete(u); } });
export const newUid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`);
