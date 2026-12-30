// Switches come from ?a=b (development) or #a=b (published page, where the query does not arrive)
const q = new URLSearchParams(location.search), h = new URLSearchParams(location.hash.slice(1));
export const param = (k) => (q.has(k) ? q.get(k) : h.has(k) ? h.get(k) : null);
export const flag = (k) => { const v = param(k); return v !== null && v !== '0'; };
