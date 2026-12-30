// Everything lives in this phone's IndexedDB. Nothing is uploaded.
let dbp;
const open = () => dbp ||= new Promise((ok, no) => {
  const r = indexedDB.open('fieldline', 1);
  r.onupgradeneeded = () => { const d = r.result;
    d.createObjectStore('acts', { keyPath: 'id' }); d.createObjectStore('pts', { keyPath: 'id' });
    d.createObjectStore('live', { autoIncrement: true }); d.createObjectStore('kv'); };
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
async function tx(stores, mode, fn) {
  const d = await open();
  return new Promise((ok, no) => { const t = d.transaction(stores, mode), r = fn(t);
    t.oncomplete = () => ok(r?.result); t.onerror = t.onabort = () => no(t.error || Error('Storage failed')); });
}
export const kv = {
  get: async (k, d) => (await tx('kv', 'readonly', t => t.objectStore('kv').get(k))) ?? d,
  set: (k, v) => tx('kv', 'readwrite', t => t.objectStore('kv').put(v, k)),
};
export const live = {
  add: p => tx('live', 'readwrite', t => t.objectStore('live').add(p)),
  all: () => tx('live', 'readonly', t => t.objectStore('live').getAll()),
  clear: () => tx(['live', 'kv'], 'readwrite', t => { t.objectStore('live').clear(); t.objectStore('kv').delete('live'); }),
};
export const acts = {
  all: async () => (await tx('acts', 'readonly', t => t.objectStore('acts').getAll())).sort((a, b) => b.start - a.start),
  pts: async id => (await tx('pts', 'readonly', t => t.objectStore('pts').get(id)))?.pts || [],
  // Summary and track are written together, so one can never exist without the other.
  save: (a, pts) => tx(['acts', 'pts'], 'readwrite', t => { t.objectStore('acts').put(a); if (pts) t.objectStore('pts').put({ id: a.id, pts }); }),
  del: id => tx(['acts', 'pts'], 'readwrite', t => { t.objectStore('acts').delete(id); t.objectStore('pts').delete(id); }),
};
