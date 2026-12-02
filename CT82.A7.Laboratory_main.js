/* CT82.A7.Laboratory — main: the frame loop, the right-hand controls, keys, pointer, MIDI (the CT45 layer) and the movie recorder
 * (the CT55/CT61/CT71 one, WebCodecs, no sound). Adapted from CT71.A5.S360SCP_main.js.
 * (c) 2026 Michael Wahrman. All rights reserved.
 */
'use strict';
(function () {
const LABEL = 'CT82.A7.Laboratory', DEV_PORT = '8828';
const qs = new URLSearchParams(location.search);
const $ = (id) => document.getElementById(id);
const L = window.CT82L;
const canvas = $('gl'), stage = $('stage');
let G;
try { G = CT82GL.create(canvas); }
catch (e) { $('toast').textContent = 'WebGL could not start here: ' + (e && e.message || e); $('toast').classList.add('on'); throw e; }
const S = { recording: false };
const SR = 48000;

// ------------------------------------------------------------------ sizing
let PW = 0, PH = 0;
function fit() {
  if (S.recording) return;
  const w = Math.max(1, stage.clientWidth), h = Math.max(1, stage.clientHeight), pr = qs.get('pr') ? Math.max(0.25, Math.min(2, +qs.get('pr'))) : Math.min(window.devicePixelRatio || 1, 2);   // ?pr=1 renders fewer pixels on a slow GPU
  G.resize(w, h, pr); PW = canvas.width; PH = canvas.height;
  prepareRecorder();
}
new ResizeObserver(() => fit()).observe(stage);

let toastT = 0;
function toast(msg, ms = 3500) { const t = $('toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), ms); }

// ------------------------------------------------------------------ recording (unchanged recorder from CT71.A5; picture only)
let FPS = qs.get('fps') === '60' ? 60 : qs.get('fps') === '30' ? 30 : 24;      // A5 (item 25): 24 fps by default, on screen and in movies
let take = null, recBusy = false, recReady = '', lastMovie = null;
function recSize() { const s = Math.min(1, 3840 / PW, 2160 / PH); return [Math.max(320, Math.floor(PW * s / 2) * 2), Math.max(180, Math.floor(PH * s / 2) * 2)]; }
let prepT = 0;
function prepareRecorder() {
  clearTimeout(prepT);
  prepT = setTimeout(async () => {
    if (!CT61Rec.supported()) { recReady = 'this browser cannot make movies (use Chrome or Edge)'; syncUI(); return; }
    recReady = 'preparing…'; syncUI();
    const [w, h] = recSize(), f = FPS;
    const pk = await CT61Rec.prepare(w, h, f, SR);
    if (w === recSize()[0] && h === recSize()[1] && f === FPS) recReady = pk ? `${pk.name} (no sound)` : 'no video encoder works at this size';
    syncUI();
  }, 600);
}
async function startRecording() {
  if (recBusy || S.recording) return;
  if (!CT61Rec.supported()) { toast('This browser cannot make movies — use Chrome or Edge. Everything else works.'); return; }
  recBusy = true; toast('Starting the recorder…');
  const [w, h] = recSize();
  let pk = CT61Rec.cached(w, h, FPS);
  if (pk === undefined) pk = await CT61Rec.prepare(w, h, FPS, SR);
  recBusy = false;
  if (!pk) { toast('No video encoder works at ' + w + '×' + h + ' here. (' + CT61Rec.tried.slice(-3).join('; ') + ')', 8000); return; }
  if (w !== canvas.width || h !== canvas.height) G.sizeExact(w, h);
  try { take = CT61Rec.Take(canvas, w, h, FPS, SR, pk, null); }
  catch (e) { toast('The recorder could not start: ' + (e && e.message || e)); fit(); return; }
  S.recording = true; document.body.classList.add('recording');
  toast(`● Recording ${w}×${h}, ${FPS} fps, ${pk.name}, no sound. Press Record again to stop; the MP4 downloads.`, 5000);
  syncUI();
}
async function stopRecording() {
  if (!S.recording || !take) return;
  const t = take; take = null; S.recording = false; document.body.classList.remove('recording'); syncUI();
  if (t.frames === 0) { t.abort(); toast('Nothing was recorded.'); fit(); return; }
  toast(`Finishing the movie (${t.frames} frames)…`, 60000);
  let blob;
  try { blob = await t.finish(); } catch (e) { toast('The movie failed in the browser encoder: ' + (e && e.message || e), 12000); fit(); return; }
  const name = `${LABEL}_movie_${stamp()}.mp4`, url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 120000);
  lastMovie = { name, bytes: blob.size, frames: t.frames, seconds: t.seconds, w: t.w, h: t.h, fps: t.fps, codec: t.codec };
  $('toast').innerHTML = `Movie downloaded: <b>${name}</b> — ${t.seconds.toFixed(1)} s, ${t.w}×${t.h}, ${t.fps} fps, ${(blob.size / 1048576).toFixed(1)} MB (in your Downloads folder)`;
  $('toast').classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => $('toast').classList.remove('on'), 12000);
  fit();
}
function stamp() { const d = new Date(), p2 = (x) => String(x).padStart(2, '0'); return `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`; }
/** a still, drawn and read in the same task. With tools/serve_dev.js it is saved into images/. */
async function savePicture(name) {
  G.render(0); const url = canvas.toDataURL('image/jpeg', 0.92);
  name = name || `${LABEL}_${stamp()}.jpg`;
  if (location.protocol.startsWith('http') && location.port === DEV_PORT) {
    try { const r = await fetch('/save/' + name, { method: 'POST', body: url }); toast(await r.text()); return; } catch { /* fall through */ }
  }
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); toast('Picture saved: ' + name);
}

// ------------------------------------------------------------------ actions (buttons, keys and MIDI all come here)
const hand = (sw) => () => { L.setAuto(false); L.toggle(sw); };
const ACT = {
  restart: () => { L.reset(); G.ride.s = 0; G.ride.on = true; G.setView('ride'); toast('Reset: the ride starts again from the first corridor.'); },
  record: () => (S.recording ? stopRecording() : startRecording()),
  info: () => document.body.classList.toggle('info'),
  auto: () => { L.setAuto(!L.S.auto); toast(L.S.auto ? 'Automatic show: on (from the beginning).' : 'Automatic show: off. The switches are yours.'); },
  main: hand('main'), coil: hand('coil'), ladder: hand('ladder'), over: hand('over'),
  halt: () => { L.S.halt = !L.S.halt; },
  ride: () => { G.ride.on = !G.ride.on; },
  smoke: () => { G.look.smoke = !G.look.smoke; },          // A7 (item 35)
  shadows: () => { G.look.shadows = !G.look.shadows; },
  picture: () => savePicture(),
  midi: () => startMidi(),
  bar: () => document.body.classList.toggle('nobar'),
};
document.querySelectorAll('[data-a]').forEach(b => b.addEventListener('click', () => { ACT[b.dataset.a](); syncUI(); }));
$('barBtn').onclick = () => ACT.bar();

// ------------------------------------------------------------------ the right-hand column
const SLIDERS = ['ride', 'voltage', 'rate', 'shafts', 'exposure'];
$('sliders').innerHTML = SLIDERS.map(k => `<label class="sl">${L.NAMES[k]} <output id="o_${k}"></output><input type="range" id="s_${k}" min="0" max="1" step="0.001"></label>`).join('');
for (const k of SLIDERS) $('s_' + k).oninput = (e) => { if (k === 'voltage' && L.S.auto) { L.setAuto(false); toast('Automatic show off: the voltage is yours.'); } L.P[k] = +e.target.value; syncUI(); };
$('tone').innerHTML = Object.keys(G.TONES).map(h => `<option value="${h}">${h[0].toUpperCase() + h.slice(1)}</option>`).join('');
$('view').innerHTML = G.VIEW_NAMES.map(v => `<option value="${v}">${v[0].toUpperCase() + v.slice(1)}</option>`).join('') + '<option value="">(free)</option>';
$('tone').onchange = (e) => { L.S.tone = e.target.value; };
$('view').onchange = (e) => { if (e.target.value) G.setView(e.target.value); };
$('fps').value = String(FPS); $('fps').onchange = (e) => { FPS = +e.target.value; prepareRecorder(); };
const fmt = (k) => Math.round(L.P[k] * 100) + ' %';
let lastSync = 0;
function syncUI() {
  lastSync = performance.now();
  for (const k of SLIDERS) { const s = $('s_' + k); if (document.activeElement !== s) s.value = L.P[k]; $('o_' + k).textContent = fmt(k); }
  for (const k of L.SW) $('b_' + k).classList.toggle('on', L.S[k]);
  $('b_auto').classList.toggle('on', L.S.auto); $('b_auto').textContent = L.S.auto ? 'Show: on' : 'Show: off';
  $('b_ride').classList.toggle('on', G.ride.on); $('b_ride').textContent = G.ride.on ? 'Ride: going' : 'Ride: stopped';
  $('b_halt').classList.toggle('on', L.S.halt); $('b_halt').textContent = L.S.halt ? 'Paused' : 'Pause';
  $('b_smoke').classList.toggle('on', G.look.smoke); $('b_smoke').textContent = G.look.smoke ? 'Smoke: on' : 'Smoke: off';
  $('b_shadows').classList.toggle('on', G.look.shadows); $('b_shadows').textContent = G.look.shadows ? 'Shadows: on' : 'Shadows: off';
  $('tone').value = L.S.tone; $('view').value = G.viewName;
  $('b_record').classList.toggle('on', S.recording); $('b_record').textContent = S.recording ? 'Stop rec' : 'Record';
  $('recSt').textContent = S.recording && take ? `● ${take.w}×${take.h} @ ${take.fps} · ${take.codec}` : `Movie: ${recSize().join('×')} @ ${FPS} fps · ${recReady}`;
  $('midiSt').textContent = midi.status;
}

// ------------------------------------------------------------------ pointer: the panel's switches and knobs, else look around
const pointers = new Map(); let drag = null, pinch = null;
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId); pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) }; drag = null; return; }
  const h = G.pick(e.clientX, e.clientY);
  drag = { x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, moved: false, pan: e.button === 2 || e.shiftKey, hit: h };
  if (h && h.knob) { drag.knob = h.knob; drag.v0 = h.knob.get(); } else G.setDrag(true);
});
canvas.addEventListener('pointermove', (e) => {
  if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pinch && pointers.size === 2) { const [a, b] = [...pointers.values()], d = Math.hypot(a.x - b.x, a.y - b.y); G.zoom(pinch.d / d); pinch.d = d; return; }
  if (!drag) { const h = G.pick(e.clientX, e.clientY); canvas.style.cursor = h ? 'pointer' : 'grab'; canvas.title = h ? h.tip || '' : ''; return; }
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  if (Math.hypot(dx, dy) > 5) drag.moved = true;
  if (drag.knob) { if (drag.moved) { drag.knob.set(Math.max(0, Math.min(1, drag.v0 - dy / 150 + dx / 300))); syncUI(); } return; }
  if (drag.moved) { const mx = e.clientX - drag.lx, my = e.clientY - drag.ly; if (drag.pan) G.pan(mx, my); else G.orbit(mx, my); canvas.style.cursor = 'grabbing'; }
  drag.lx = e.clientX; drag.ly = e.clientY;
});
function endPointer(e) {
  pointers.delete(e.pointerId); if (pointers.size < 2) pinch = null;
  if (drag && !drag.moved && drag.hit) { drag.hit.fn(); syncUI(); }
  else if (drag && drag.moved && !drag.knob) syncUI();
  drag = null; G.setDrag(false);
}
canvas.addEventListener('pointerup', endPointer); canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('wheel', (e) => { e.preventDefault(); G.zoom(Math.exp(e.deltaY * 0.0012)); syncUI(); }, { passive: false });
canvas.addEventListener('dblclick', (e) => { if (G.pick(e.clientX, e.clientY)) return; G.setView('ride'); syncUI(); });

// ------------------------------------------------------------------ keys
addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k === 'm') ACT.main(); else if (k === 'c') ACT.coil(); else if (k === 'j') ACT.ladder(); else if (k === 'o') ACT.over();
  else if (k === 'a') ACT.auto(); else if (k === 'g') ACT.ride(); else if (k === 'p') ACT.halt();
  else if (k === 'r') ACT.restart(); else if (k === 'v') ACT.record();
  else if (k === 'h') ACT.bar(); else if (k === 'i' || k === '?') ACT.info();
  else if (k >= '1' && k <= String(G.VIEW_NAMES.length)) G.setView(G.VIEW_NAMES[+k - 1]);
  else if (k === 'f') { document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen().catch(() => {}); }
  else if (k === ']' || k === '[') { L.setAuto(false); L.P.voltage = L.clamp(L.P.voltage + (k === ']' ? 0.05 : -0.05), 0, 1); }
  else return;
  syncUI();
});

// ------------------------------------------------------------------ MIDI (the CT45 layer)
const midi = { hub: null, status: 'MIDI off', order: new Map() };
const KNOB_PARAMS = ['ride', 'voltage', 'rate', 'shafts', 'exposure', 'orbit'];
const BUTTON_ACTIONS = [['Main', ACT.main], ['Coil', ACT.coil], ['Ladder', ACT.ladder], ['Overload', ACT.over], ['Show on/off', ACT.auto], ['Ride go/stop', ACT.ride],
  ['Record', ACT.record], ['Next view', () => G.setView(G.VIEW_NAMES[(G.VIEW_NAMES.indexOf(G.viewName) + 1) % G.VIEW_NAMES.length])], ['Reset', ACT.restart]];
$('midiHelp').innerHTML = `Knobs, encoders, faders (in the order the device lists them): ${KNOB_PARAMS.map(k => k === 'orbit' ? 'Camera angle' : L.NAMES[k]).join(', ')}, then round again.<br>
  Buttons, in order: ${BUTTON_ACTIONS.map(a => a[0]).join(', ')}.`;
function ctlIndex(dev, ctl, types) {
  const key = dev.id + '|' + types.join(','); let list = midi.order.get(key);
  if (!list || !list.includes(ctl)) { list = (dev.profile.controls || []).filter(c => types.includes(c.type) && !c.parent).map(c => c.id); if (!list.includes(ctl)) list.push(ctl); midi.order.set(key, list); }
  return list.indexOf(ctl);
}
let orbitKnob = 0.5;
function setKnob(k, v) {
  v = Math.max(0, Math.min(1, v));
  if (k === 'orbit') { G.orbit(-(v - orbitKnob) * 2.2 / 0.005, 0); orbitKnob = v; return; }
  if (k === 'voltage') L.setAuto(false);
  L.P[k] = v;
}
const getKnob = (k) => (k === 'orbit' ? orbitKnob : L.P[k]);
function onMidi(e) {
  const d = e.device;
  if (['encoder', 'knob', 'fader', 'bender'].includes(e.type)) {
    const k = KNOB_PARAMS[ctlIndex(d, e.control, ['encoder', 'knob', 'fader', 'bender']) % KNOB_PARAMS.length];
    if (e.type === 'encoder' && e.delta !== undefined) setKnob(k, getKnob(k) + e.delta * 0.02);
    else if (e.type === 'bender') setKnob(k, (e.value + 1) / 2); else setKnob(k, e.value);
  } else if (e.type === 'button' && e.action === 'press') BUTTON_ACTIONS[ctlIndex(d, e.control, ['button']) % BUTTON_ACTIONS.length][1]();
  syncUI();
}
async function startMidi() {
  if (!window.CT45 || !navigator.requestMIDIAccess) { midi.status = 'No Web MIDI in this browser (use Chrome or Edge)'; syncUI(); return; }
  if (!midi.hub) { midi.hub = new CT45.MidiHub(); midi.hub.on('input', onMidi);
    midi.hub.on('connect', () => { midi.status = 'MIDI: ' + midiNames(); syncUI(); }); midi.hub.on('disconnect', () => { midi.status = 'MIDI: ' + (midiNames() || 'no devices'); syncUI(); }); }
  try { const r = await midi.hub.start(); midi.status = r.ok ? ('MIDI on: ' + (midiNames() || 'no devices yet, plug one in')) : ('MIDI: ' + r.error); }
  catch (err) { midi.status = 'MIDI: ' + err.message; }
  syncUI();
}
function midiNames() { try { return [...midi.hub.devices.values()].map(d => d.name).join(', '); } catch (_) { return ''; } }

// ------------------------------------------------------------------ the frame loop
const perf = { fps: 0, acc: 0, n: 0 };
let lastTick = 0, lastState = '', due = 0;
function frame(dt) {
  L.step(dt);
  G.render(dt);
  const st = L.SW.map(k => L.S[k] ? 1 : 0).join('') + (L.S.auto ? 'a' : '') + G.viewName + G.ride.on;
  if (st !== lastState || performance.now() - lastSync > 400) { lastState = st; syncUI(); }
}
function tick(now) {
  requestAnimationFrame(tick);
  if (S.recording && take) {
    if (now - lastTick < 1000 / FPS - 2) return;
    if (take.busy()) return;
    lastTick = now; frame(1 / FPS); take.add(null);
    $('recTime').textContent = `${Math.floor(take.seconds / 60)}:${String(Math.floor(take.seconds) % 60).padStart(2, '0')}`;
  } else {
    if (now < due - 2) return;                                   // A5 (item 25): draw at most FPS frames a second (24 by default)
    due = now - due > 1000 / FPS ? now + 1000 / FPS : due + 1000 / FPS;
    const dt = lastTick ? Math.min(0.1, Math.max(0.001, (now - lastTick) / 1000)) : 1 / FPS;
    lastTick = now; frame(dt);
  }
  perf.acc += 1; if (now - perf.n > 500) { perf.fps = perf.acc * 1000 / (now - perf.n || 1); perf.acc = 0; perf.n = now;
    $('fpsSt').textContent = `Achieved: ${perf.fps.toFixed(1)} fps (target ${FPS})`;          // A5 (item 29)
    $('fpsOn').textContent = `${perf.fps.toFixed(1)} fps`;                                     // item 34: on the picture while playing
    if (document.body.classList.contains('info')) $('hud').textContent = `${LABEL}  ·  ${L.SW.filter(k => L.S[k]).map(k => L.SW_NAMES[k]).join(' + ') || 'all off'}${L.S.auto ? '  ·  show ' + L.S.showT.toFixed(0) + ' s' : ''}\n${perf.fps.toFixed(0)} fps · ${canvas.width}×${canvas.height} px · charge ${(L.S.charge * 100).toFixed(0)} % · ${L.bolts.length} bolts · ride ${G.ride.s.toFixed(0)}/${G.trackLen.toFixed(0)} m · ${G.renderer.info.render.calls} draws\n${midi.status}`; }
}

// ------------------------------------------------------------------ start
if (innerWidth < 760 || qs.get('bar') === '0') document.body.classList.add('nobar');
if (qs.get('info') === '1') document.body.classList.add('info');
if (qs.get('auto') === '0') L.setAuto(false);
if (qs.get('s')) G.ride.s = G.ride.lastS = +qs.get('s');                                            // start the ride this many metres along the track
if (qs.get('t')) { const t = +qs.get('t'); L.S.showT = 0; for (let i = 0; i < t * 30; i++) L.step(1 / 30); }      // jump ahead in the show (for testing and stills)
if (qs.get('view')) G.setView(qs.get('view'), true);
fit(); syncUI();
if (qs.get('midi') !== '0') startMidi();
requestAnimationFrame(tick);
window.CT82 = { L, G, S, act: ACT, syncUI, savePicture, frame, get take() { return take; }, get lastMovie() { return lastMovie; }, get recReady() { return recReady; } };
})();
