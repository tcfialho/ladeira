// Shape of the ground under the wheels, shared by the offline builder and the game (surface.js imports the same file).
// Everything is a pure function of course distance s and side offset d, driven by the lists in track.json (T.rel).
export function makeRelief(T) {
  const R = T.rel, B = 4, pick = (list, a, b) => { const m = new Map(); for (const q of list) for (let k = Math.floor(a(q) / B); k <= Math.floor(b(q) / B); k++) { if (!m.has(k)) m.set(k, []); m.get(k).push(q); } return m; };
  const holes = pick(R.holes, (q) => q[0] - q[2] * 1.5, (q) => q[0] + q[2] * 1.5), patches = pick(R.patches, (q) => q[0] - q[2] - .1, (q) => q[0] + q[2] + .1), gut = R.gutters, sl = R.slabs, none = [];
  const ss = (a, b, v) => { v = (v - a) / (b - a); v = v < 0 ? 0 : v > 1 ? 1 : v; return v * v * (3 - 2 * v); };
  const slabAt = (s) => { let a = 0, b = sl.length - 1; if (b < 0 || s < sl[0][0]) return null; while (a < b) { const m = (a + b + 1) >> 1; if (sl[m][0] <= s) a = m; else b = m - 1; } return sl[a]; };
  // height in metres to add to the smooth course; info (optional) receives how much of a hole, patch or gutter is here
  const relief = (s, d, kind, info) => {
    if (info) info.hole = info.patch = info.gutter = 0;
    if (kind === 'stairs' || kind === 'wood') return 0;
    let v = kind==='asphalt'?asphaltCrown(s,d,T):0; const dirt = kind === 'dirt', q = slabAt(s);
    v += dirt ? .022 * Math.sin(s * 1.9 + d * .8) + .016 * Math.sin(s * 4.3 - d * 2.1) + .02 * Math.sin(d * 3.1 + s * .35) - .035 * Math.exp(-((d - .5 * Math.sin(s * .13)) ** 2) / .05)
      : .007 * Math.sin(s * 2.3 + d * 1.7) + .005 * Math.sin(s * 5.1 - d * 3.3) + .004 * Math.sin(d * 7.3 + s * 1.1);
    if (q && !dirt && kind !== 'asphalt') { const side = d > q[3] + .05 * Math.sin(s * 3); v += (side ? q[2] : q[1]) + (s - q[0] - 1) * q[4]; }
    const k = Math.floor(s / B), bend = Math.sin(d * 9 + s * 7) * .12;
    for (const h of holes.get(k) || none) { const e = Math.hypot((s - h[0]) / h[2], (d - h[1]) / h[3]) + bend; if (e < 1.25) { const f = 1 - ss(.55, 1.05, e); v -= h[4] * f; v += h[4] * .16 * Math.exp(-(((e - 1.08) / .1) ** 2)); if (info) info.hole = Math.max(info.hole, f); } }
    for (const h of patches.get(k) || none) { const e = Math.max(Math.abs(s - h[0]) - h[2], Math.abs(d - h[1]) - h[3]) + bend * .25; const f = 1 - ss(-.05, .02, e); v += h[4] * f; if (info) info.patch = Math.max(info.patch, f); }
    for (const g of gut) if (s > g[0] && s < g[1]) { const e = Math.abs(d - g[2]), f = 1 - ss(g[3] * .32, g[3] * .5, e); v -= g[4] * f; if (info) info.gutter = Math.max(info.gutter, f); }
    return v;
  };
  // smooth cement strip poured along one side of some stairs, for wheelbarrows and motorbikes
  const strip = (s, d) => { for (const q of R.strips) if (s > q[0] && s < q[1] && d > q[2] && d < q[3]) return true; return false; };
  return { relief, strip };
}

// Broad humps and shallow compaction under the wheel paths, in metres.
// Fade to the authored surface at transitions, kerbs and ramp footings.
export function asphaltCrown(s,d,track){
  const end=s<700?629:894,start=s<700?587:846;
  let fade=Math.min(1,(s-start)*1.5,(end-s)*1.5, (track.w[Math.round(s/track.ds)]*.5-.28-Math.abs(d))*3);
  if(!(fade>0))return 0;
  for(const ramp of track.ramps){
    const gap=Math.max(ramp.s-s,s-ramp.s-ramp.len);
    fade*=Math.max(0,Math.min(1,gap*2));
  }
  const drift=.15*Math.sin(.79*s);
  const crown=.019*Math.sin(1.47*s+1.8*d+.6*Math.sin(3.2*d))+.012*Math.sin(.67*s-3.3*d);
  const rut=Math.abs(d+drift)-.71;
  return fade*(crown-.019*Math.exp(-rut*rut*13)+.007*Math.cos(s*3.5+d*6.8));
}
