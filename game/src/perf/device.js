// What the device is, and which quality level it starts on.
export function gpuName(gl) {
  const e = gl.getExtension('WEBGL_debug_renderer_info');
  return String((e && gl.getParameter(e.UNMASKED_RENDERER_WEBGL)) || gl.getParameter(gl.RENDERER) || '');
}
// Only a card with memory of its own has room to draw more pixels than the screen shows.
export const isDiscrete = (gl) => /NVIDIA|GeForce|Quadro|Radeon (RX|Pro)|Intel.*Arc.*[AB]\d{3}/i.test(gpuName(gl));
const read = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const LEVELS = ['low', 'medium', 'high'];
export const isPhone = () => matchMedia('(pointer: coarse)').matches;

// Order: explicit choice, then what earlier runs on this device showed. A phone seen for the first time starts light
// whatever its GPU is called; the governor takes it up from there.
// auto: no explicit choice, so the governor may move between levels as well as resize the picture.
export function pickQuality(gl, forced) {
  if (LEVELS.includes(forced)) return { quality: forced, auto: false };
  const set = read('ladeira.q'); if (forced !== 'auto' && LEVELS.includes(set)) return { quality: set, auto: false };
  const learned = loadTuning(gl)?.level;
  if (isPhone()) return { quality: learned === 'medium' ? 'medium' : 'low', auto: true };
  return { quality: LEVELS.includes(learned) ? learned : 'high', auto: true };
}

// Remembered per GPU, so a phone does not start every visit too heavy.
const KEY = 'ladeira.perf.3';
export function loadTuning(gl) { try { const d = JSON.parse(read(KEY) || 'null'); return d && d.gpu === gpuName(gl) ? d : null; } catch { return null; } }
export function saveTuning(gl, d) { try { localStorage.setItem(KEY, JSON.stringify({ gpu: gpuName(gl), ...d })); } catch {} }

export async function describe(gl) {
  let model = '', os = '';
  try { const d = await navigator.userAgentData.getHighEntropyValues(['model', 'platform', 'platformVersion']); model = d.model || ''; os = `${d.platform} ${d.platformVersion}`; } catch {}
  if (!os) { const m = /\(([^)]*)\)/.exec(navigator.userAgent); os = m ? m[1] : ''; }
  return { model: model || 'modelo não informado', os, gpu: gpuName(gl), memory: navigator.deviceMemory || 0, cores: navigator.hardwareConcurrency || 0, screen: `${innerWidth}x${innerHeight} @${+(devicePixelRatio || 1).toFixed(2)}` };
}
