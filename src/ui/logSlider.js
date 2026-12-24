/* a lil-gui number whose slider is not linear: v = min (max / min) ^ (t ^ bias), so the low values, where a metre matters, get the room. Typing keeps the exact number; dragging, the arrow keys and
   the wheel move in steps that fit the value. (lil-gui 0.21 maps the mouse to a value and hands it to _snapClampSetValue; only that hand-over is translated, and only while the slider is dragged.) */
export const stepOf = v => (v < 20 ? 0.1 : v < 100 ? 0.5 : v < 500 ? 5 : v < 2000 ? 25 : 100);
export const toValue = (t, min, max, bias = 1.5) => min * (max / min) ** (Math.min(1, Math.max(0, t)) ** bias);
export const toShare = (v, min, max, bias = 1.5) => (Math.log(Math.min(max, Math.max(min, v)) / min) / Math.log(max / min)) ** (1 / bias);
export function logSlider(c, bias) {
 let drag = false;
 const style = c._setDraggingStyle.bind(c), set = c._snapClampSetValue.bind(c), show = c.updateDisplay.bind(c);
 c._setDraggingStyle = (on, axis = 'horizontal') => ((drag = on && axis === 'horizontal'), style(on, axis));
 c._snap = v => ((s) => +(Math.round(v / s) * s).toFixed(2))(stepOf(v));
 c._snapClampSetValue = v => set(drag ? toValue((v - c._min) / (c._max - c._min), c._min, c._max, bias) : v);
 c.updateDisplay = () => (show(), c.$fill && (c.$fill.style.width = toShare(c.getValue(), c._min, c._max, bias) * 100 + '%'), c);
 c._stepExplicit = false; /* a typed number is not rounded */
 c._arrowKeyMultiplier = e => (e.shiftKey ? 10 : 1);
 c._normalizeMouseWheel = e => Math.sign(e.deltaX - e.deltaY) * (e.shiftKey ? 10 : 1);
 Object.defineProperty(c, '_step', { get: () => stepOf(c.getValue()), set() {} });
 return c.updateDisplay();
}
