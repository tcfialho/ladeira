// Times frames. `interval` is what the player sees; `busy` runs from the start of the frame until the GPU
// has finished it (a WebGL fence), so it still shows the spare time when frames are held to 30 per second.
export function createMeter(gl) {
  const N = 1024, interval = new Float32Array(N), busy = new Float32Array(N), js = new Float32Array(N);
  let n = 0, nb = 0, fence = null, start = 0, last = 0, tick = 0, fine = false;
  const chan = new MessageChannel(), sort = new Float32Array(N);
  chan.port1.onmessage = () => poll();
  const again = () => (fine ? chan.port2.postMessage(0) : setTimeout(poll, 1));
  function drop() { if (fence) { gl.deleteSync(fence); fence = null; } }
  function poll() {
    if (!fence) return;
    if (gl.getSyncParameter(fence, gl.SYNC_STATUS) === gl.SIGNALED) { busy[nb++ % N] = performance.now() - start; drop(); }
    else if (performance.now() - start > 1000 || gl.isContextLost()) drop();
    else again();
  }
  const pct = (a, count, q) => { const c = Math.min(count, N); if (!c) return 0; const s = sort.subarray(0, c); s.set(a.subarray(0, c)); s.sort(); return s[Math.min(c - 1, Math.floor(q * c))]; };
  return {
    get pending() { return !!fence; }, get frames() { return n; }, get samples() { return nb; },
    setFine(v) { fine = v; },
    reset() { n = nb = 0; last = 0; drop(); },
    begin(now) {
      const d = last ? now - last : 0; last = now;
      if (d > 0 && d < 1000) interval[n++ % N] = d;
      return d;
    },
    end(t0) {
      js[Math.max(0, n - 1) % N] = performance.now() - t0;
      if (!fence && (fine || tick++ % 4 === 0)) { start = t0; fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); if (fence) again(); }
    },
    interval: (q) => pct(interval, n, q), busy: (q) => pct(busy, nb, q), js: (q) => pct(js, n, q),
    mean() { const c = Math.min(n, N); let s = 0; for (let i = 0; i < c; i++) s += interval[i]; return c ? s / c : 0; },
    share(over) { const c = Math.min(n, N); let k = 0; for (let i = 0; i < c; i++) if (interval[i] > over) k++; return c ? k / c : 0; },
  };
}
