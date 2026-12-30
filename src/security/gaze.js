// Gaze proposes, muscle disposes. A squeeze only counts for the target that was
// already being looked at BEFORE the muscle fired; this removes the "Midas
// touch" (everything you look at gets chosen) and ties the click to one item.

export class GazeBinder {
  constructor({ settleMs = 300, staleMs = 400 } = {}) {
    Object.assign(this, { settleMs, staleMs });
    this.spans = [];            // { id, from, to }
  }
  /** Report the target under the gaze at time t (null = none). */
  look(id, t) {
    const last = this.spans.at(-1);
    if (last && last.id === id && t - last.to <= this.staleMs) last.to = t;
    else this.spans.push({ id, from: t, to: t });
    if (this.spans.length > 200) this.spans.shift();
  }
  clear() { this.spans = []; }
  /** Target fixated for at least settleMs up to the instant of onset, or null. */
  targetAt(onset) {
    for (let i = this.spans.length - 1; i >= 0; i--) {
      const s = this.spans[i];
      if (s.from > onset) continue;
      const alive = onset <= s.to + this.staleMs && onset - s.from >= this.settleMs;
      return alive ? s.id : null;
    }
    return null;
  }
}

/**
 * Adapter for DeeprVoice, which broadcasts gaze with window.postMessage as
 *   { deeprControl: 'mirada', tipo: 'punto', x, y, errorPx, ... }
 * in SCREEN pixels. `hit(x, y, errorPx)` maps a viewport point to a target id.
 * Only same-window, same-origin messages with finite numbers are accepted.
 */
export function listenToDeeprVoice(win, hit, onLook) {
  const handler = (e) => {
    const d = e.data;
    if (e.source !== win || e.origin !== win.location.origin) return;
    if (!d || d.deeprControl !== 'mirada' || d.tipo !== 'punto') return;
    if (!Number.isFinite(d.x) || !Number.isFinite(d.y)) return;
    // Same conversion as DeeprVoice's own extension/cursor.js, zoom included.
    const border = Math.max(0, (win.outerWidth - win.innerWidth) / 2), ratio = win.outerWidth / win.innerWidth;
    const zoom = Math.abs(ratio - 1) > 0.05 && border > 20 ? ratio : 1, side = zoom === 1 ? border : 0;
    const x = (d.x - win.screenX - side) / zoom;
    const y = (d.y - win.screenY - Math.max(0, win.outerHeight - win.innerHeight * zoom - side)) / zoom;
    onLook(hit(x, y, Number.isFinite(d.errorPx) ? d.errorPx : 0), x, y);
  };
  win.addEventListener('message', handler);
  return () => win.removeEventListener('message', handler);
}
