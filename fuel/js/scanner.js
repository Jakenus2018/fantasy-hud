// Camera barcode scanning. Uses the browser's BarcodeDetector where it exists
// (Chrome/Android); elsewhere (iPhone Safari, Firefox) loads a ZXing-WASM
// implementation of the same API on first use.
import { normalizeCode, validGtin } from './lookup.js';

const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e'];
const PONYFILL = 'https://cdn.jsdelivr.net/npm/barcode-detector@3.1.3/dist/es/ponyfill.js';
let detectorP = null;

export function getDetector() {
  if (!detectorP) detectorP = (async () => {
    if ('BarcodeDetector' in window) {
      try {
        const sup = await window.BarcodeDetector.getSupportedFormats();
        const f = FORMATS.filter(x => sup.includes(x));
        if (f.length) return new window.BarcodeDetector({ formats: f });
      } catch (e) { /* fall through to the ponyfill */ }
    }
    const mod = await import(PONYFILL);
    return new mod.BarcodeDetector({ formats: FORMATS });
  })().catch(e => { detectorP = null; throw e; });
  return detectorP;
}

function pick(results) {
  for (const r of results || []) {
    const c = normalizeCode(r.rawValue, r.format);
    if (validGtin(c)) return c;
  }
  return null;
}

export class Scanner {
  constructor(video) { this.video = video; this.stream = null; this.running = false; this.track = null; }
  async start(onCode) {
    this.onCode = onCode;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw Object.assign(new Error('Camera not available in this browser'), { code: 'nocam' });
    const det = getDetector();
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
    this.track = this.stream.getVideoTracks()[0];
    try { await this.track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }); } catch (e) { /* optional */ }
    this.video.srcObject = this.stream; this.video.setAttribute('playsinline', ''); this.video.muted = true;
    await this.video.play().catch(() => {});
    this.detector = await det;
    this.running = true; this.last = null; this.hits = 0;
    this.loop();
  }
  async loop() {
    if (!this.running) return;
    try {
      if (this.video.readyState >= 2) {
        const code = pick(await this.detector.detect(this.video));
        if (code) {
          // two matching reads in a row → confident
          if (code === this.last) this.hits++; else { this.last = code; this.hits = 1; }
          if (this.hits >= 2) { this.running = false; this.onCode(code); return; }
        }
      }
    } catch (e) { /* frame not ready */ }
    setTimeout(() => this.loop(), 90);
  }
  torchSupported() {
    try { return !!(this.track && this.track.getCapabilities && this.track.getCapabilities().torch); } catch (e) { return false; }
  }
  async torch(on) { try { await this.track.applyConstraints({ advanced: [{ torch: !!on }] }); return true; } catch (e) { return false; } }
  stop() {
    this.running = false;
    if (this.stream) for (const t of this.stream.getTracks()) t.stop();
    this.stream = null; this.track = null; this.video.srcObject = null;
  }
}

export async function scanImageFile(file) {
  const det = await getDetector();
  const bmp = await createImageBitmap(file);
  try { return pick(await det.detect(bmp)); } finally { if (bmp.close) bmp.close(); }
}
