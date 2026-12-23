/* HORIZON garage demonstration. Simulated: connects to nothing.
   Built from src/ by build.mjs; edit src/, not this file. */
(function () {
'use strict';
// ── Garage door picture: what to draw, from what the opener reports ────────
// Pure functions, no DOM (HORIZON-005). The opener tells Sentinel its door
// state (OPEN / CLOSED / UNKNOWN) and its current operation (OPENING /
// CLOSING / IDLE); it reports no position, and nothing here makes one up for
// display. The photograph follows the report:
//
//   • A closed door is drawn closed only once the opener says CLOSED, an open
//     door fully open only once it says OPEN and IDLE.
//   • While the opener reports OPENING or CLOSING the door surface travels
//     that way at a typical door's pace, slows, and holds short of the end
//     (never past HOLD) until the opener confirms where it stopped. It shows
//     which way the door is going, not where it is: no percentage is shown
//     anywhere, and the words on the card are the opener's.
//   • A door first seen already moving has no known starting point: it shows
//     the approved intermediate artwork and an arrow, not an animation.
//   • A movement that ends OPEN after CLOSING (stopped, or reversed) holds
//     where the picture is, partly open: the door is not closed.
//   • Unknown or offline: a neutral picture and the words, never a position.
//   • Preparing to close (HORIZON-005A final garage refinement): the opener's
//     CLOSING report is optimistic. The Konnected blaQ publishes it when its
//     pre-close warning starts and runs the motor only when the warning ends.
//     For an opener known to report its motor (Security+ motor frames), a
//     CLOSING door whose motor is not running holds its picture, open, until
//     the motor starts; then the closing animation begins. An opener that has
//     never reported its motor is drawn as before, from CLOSING: no delay is
//     guessed for it.
//
// Model: { kind, p0, t0, dir, from } where p is the drawn openness (0 closed,
// 1 open). doorPos(model, now) gives it at any instant, so the picture can be
// rebuilt at any moment (a card re-render) and continue exactly where it was.

const TRAVEL_MS = 13000;   // a typical residential door's full travel
const SOFT = 0.8;          // linear travel up to here…
const HOLD = 0.93;         // …then slows towards here and waits for the opener
const EASE_MS = 3500;      // the slow-down's time constant
const SETTLE_MS = 700;     // finishing to a confirmed end

// The operation to draw from an opener's state: the opener's own
// current_operation, except 'PREPARING' for a door that is reported CLOSING
// but still open with its motor not running, on an opener that reports its
// motor (state.motorSeen, from the server). Shared by the picture and by
// every card's words, so they always agree.
function doorOp(st) {
  const op = st?.door?.operation || 'IDLE';
  if (op === 'CLOSING' && st?.door?.state === 'OPEN' && st?.motorSeen === true && st?.motor?.state !== 'ON') return 'PREPARING';
  return op;
}

// The report, reduced to one of: closed, open, opening, closing, preparing,
// unknown, offline.
function reportKind({ verdict, op, live = true }) {
  if (!live) return 'unknown';
  if (verdict === 'offline') return 'offline';
  if (verdict !== 'secure' && verdict !== 'alert') return 'unknown';
  if (op === 'OPENING') return 'opening';
  if (op === 'CLOSING') return 'closing';
  if (op === 'PREPARING') return verdict === 'alert' ? 'preparing' : 'closed';
  return verdict === 'alert' ? 'open' : 'closed';
}

const clamp = p => Math.max(0, Math.min(1, p));

// Drawn openness of a travelling door `t` ms after it set off from p0.
function travel(p0, dir, t) {
  // Distance covered at the nominal pace before the slow-down starts.
  const soft = dir > 0 ? SOFT : 1 - SOFT, hold = dir > 0 ? HOLD : 1 - HOLD;
  const lin = p0 + dir * t / TRAVEL_MS;
  if (dir > 0 ? (p0 >= soft || lin >= soft) : (p0 <= soft || lin <= soft)) {
    // Past the linear part: approach `hold` exponentially, never reaching it.
    const start = dir > 0 ? Math.max(p0, soft) : Math.min(p0, soft);
    if (dir > 0 ? start >= hold : start <= hold) return start;   // already beyond: wait there
    const tSoft = Math.max(0, (start - p0) * dir * TRAVEL_MS);
    return hold - (hold - start) * Math.exp(-(t - tSoft) / EASE_MS);
  }
  return lin;
}

function doorPos(m, now) {
  if (!m || m.p0 == null) return null;
  const t = Math.max(0, now - m.t0);
  if (m.kind === 'opening' || m.kind === 'closing') return clamp(travel(m.p0, m.kind === 'opening' ? 1 : -1, t));
  if (m.settleTo != null) {
    const k = Math.min(1, t / SETTLE_MS);
    const e = 1 - Math.pow(1 - k, 3);   // ease-out
    return m.p0 + (m.settleTo - m.p0) * e;
  }
  return m.p0;
}

// Next model from the previous one and a fresh report.
function step(prev, report, now) {
  const kind = reportKind(report);
  const p = doorPos(prev, now);
  const known = p != null && !prev?.static;
  if (prev && prev.kind === kind && !(kind === 'open' && prev.from === 'closing')) return prev;   // nothing new
  // A closing door never goes back to "preparing": once its motor has run, it
  // is drawn closing until the opener says where it stopped.
  if (kind === 'preparing' && prev?.kind === 'closing') return prev;

  switch (kind) {
    case 'closed':
      return known ? { kind, p0: p, settleTo: 0, t0: now } : { kind, p0: 0, t0: now };
    case 'open':
      if (prev?.kind === 'closing' && known) return { kind, p0: p, t0: now, from: 'closing' };   // stopped or reversed while closing: hold
      if (prev?.kind === 'open' && prev.from === 'closing') return prev;
      return known ? { kind, p0: p, settleTo: 1, t0: now } : { kind, p0: 1, t0: now };
    case 'preparing':
      // Held where it is drawn (finishing any settle), or open if first seen
      // now: the opener says OPEN and the motor is not running.
      if (known) return prev.settleTo != null ? { kind, p0: p, settleTo: prev.settleTo, t0: now } : { kind, p0: p, t0: now };
      return { kind, p0: 1, t0: now };
    case 'opening':
    case 'closing':
      // Only a door whose position we have been drawing can be animated from it.
      if (known && prev.kind !== 'unknown' && prev.kind !== 'offline') return { kind, p0: p, t0: now };
      return { kind, p0: null, t0: now, static: true };
    default:
      return { kind, p0: null, t0: now };
  }
}

// What the card shows for a model.
//   art:   'layered' (open scene + door surface at p) | 'closed' | 'open' | 'moving' | 'neutral'
//   arrow: 'up' | 'down' | null   (the static picture's direction marker)
//   label: the words that go with the picture (never a position)
function picture(m, now, { reducedMotion = false } = {}) {
  const kind = m?.kind || 'unknown';
  if (kind === 'unknown') return { art: 'neutral', badge: 'unknown', label: 'Door state unknown' };
  if (kind === 'offline') return { art: 'neutral', badge: 'offline', label: 'Opener offline; door state unknown' };
  const moving = kind === 'opening' || kind === 'closing';
  const arrow = moving ? (kind === 'opening' ? 'up' : 'down') : null;
  const label = moving ? (kind === 'opening' ? 'Door opening' : 'Door closing')
    : kind === 'preparing' ? 'Preparing to close'
    : kind === 'open' ? (m.from === 'closing' ? 'Door open; it stopped while closing' : 'Door open') : 'Door closed';
  if (reducedMotion || m.static || m.p0 == null) {
    // The approved stills: closed, open, and the intermediate picture for a
    // door in motion or stopped part-way.
    const art = moving || m.from === 'closing' ? 'moving'
      : kind === 'preparing' ? (m.p0 != null && m.p0 < 0.999 ? 'moving' : 'open') : kind;
    return { art, arrow, label };
  }
  return { art: 'layered', p: doorPos(m, now), arrow: null, label };
}

// Keyframes for the door surface from `now`, sampled from doorPos: the
// browser plays them on the compositor (transform only) with no script
// running per frame. Returns [{ offset, p }] and the duration.
function keyframes(m, now, { span = 30000, every = 500 } = {}) {
  const moving = m.kind === 'opening' || m.kind === 'closing';
  const dur = moving ? span : m.settleTo != null ? Math.max(0, SETTLE_MS - (now - m.t0)) : 0;
  if (!dur) return { duration: 0, frames: [{ offset: 0, p: doorPos(m, now) }, { offset: 1, p: doorPos(m, now) }] };
  const frames = [];
  const n = Math.max(2, Math.ceil(dur / (moving ? every : 50)));
  for (let i = 0; i <= n; i++) frames.push({ offset: i / n, p: doorPos(m, now + dur * i / n) });
  return { duration: dur, frames };
}

// ── Simulated garage door opener ───────────────────────────────────────────
// A pretend opener that lives only in this page. It talks to nothing: no
// network, no storage, no hardware. It keeps its own door position and
// reports the same few facts a real opener reports to Sentinel (door state,
// current operation, motor), in the same order. It never reports a position,
// because the real one doesn't; the picture is drawn by door-motion.js from
// the reports, exactly as in the product.
//
//   open   OPEN + OPENING, motor on → travel → OPEN + IDLE
//   close  OPEN + CLOSING, motor OFF (the pre-close warning) → motor on →
//          travel → CLOSED + IDLE
//   stop   motor off, IDLE; the door stays where it is. During the warning,
//          stop cancels the close before the door has moved.

const SIM_WARNING_MS = 5000;    // the opener's default pre-close warning
const SIM_TRAVEL_MS = 12000;    // full travel, closed to open

function createOpener({ onReport, warningMs = SIM_WARNING_MS, travelMs = SIM_TRAVEL_MS }) {
  let pos = 0;            // 0 closed … 1 open. Private: never reported.
  let run = null;         // { dir, from, at } while the motor runs
  let timer = 0;
  let openedAt = null;    // when the door last left closed
  let closedAt = null;    // when it last closed, in this visit
  const st = { door: { state: 'CLOSED', operation: 'IDLE' }, motor: { state: 'OFF' }, motorSeen: true };

  const report = (event) => onReport({ door: { ...st.door }, motor: { ...st.motor }, motorSeen: true, openedAt, closedAt }, event);

  function halt() {       // the motor stops; the door stays where it got to
    clearTimeout(timer);
    if (run) pos = Math.max(0, Math.min(1, run.from + run.dir * (Date.now() - run.at) / travelMs));
    run = null;
    st.motor.state = 'OFF';
  }

  function start(dir) {
    const to = dir > 0 ? 1 : 0;
    run = { dir, from: pos, at: Date.now() };
    st.motor.state = 'ON';
    timer = setTimeout(() => {
      run = null; pos = to;
      st.motor.state = 'OFF';
      st.door = { state: to ? 'OPEN' : 'CLOSED', operation: 'IDLE' };
      if (!to) { openedAt = null; closedAt = Date.now(); }
      report('arrived');
    }, Math.abs(to - pos) * travelMs);
  }

  return {
    open() {
      if (st.door.operation === 'OPENING') return;
      if (pos === 1 && st.door.operation === 'IDLE') return;        // already fully open
      halt();
      if (st.door.state === 'CLOSED') openedAt = Date.now();
      if (pos === 1) { st.door = { state: 'OPEN', operation: 'IDLE' }; report('stop'); return; }   // cancelled the warning
      st.door = { state: 'OPEN', operation: 'OPENING' };
      start(1);
      report('open');
    },
    close() {
      if (st.door.state === 'CLOSED' || st.door.operation === 'CLOSING') return;
      halt();
      st.door = { state: 'OPEN', operation: 'CLOSING' };
      timer = setTimeout(() => { start(-1); report('motor'); }, warningMs);
      report('close');
    },
    stop() {
      if (st.door.operation === 'IDLE') return;
      halt();
      st.door.operation = 'IDLE';
      report('stop');
    },
    reset() {
      halt();
      pos = 0; openedAt = null; closedAt = null;
      st.door = { state: 'CLOSED', operation: 'IDLE' };
      report('reset');
    },
  };
}

// ── The garage card ────────────────────────────────────────────────────────
// HORIZON's Garages card (views/garages.js) and its layered photograph
// (ui/garage-photo.js), adapted to stand alone: one door, fed by the simulated
// opener. Words, colours, artwork, geometry and motion are the product's.

const PERIODS = ['dawn', 'day', 'golden', 'twilight', 'night'];
const ART_FADE_MS = 450;
const PHOTO_SIZES = '(min-width: 1000px) 660px, 100vw';
// The open picture's garage opening, as fractions of the 2720 × 1530 master:
// where the door surface is drawn (ui/artwork.js).
const OPENING = { x: 672 / 2720, y: 548 / 1530, w: 1368 / 2720, h: 677 / 1530 };

const svg = body => `<svg class="hzg-ic" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const ICON = {
  garage: svg('<path d="M3 9.5 12 4l9 5.5"/><path d="M5 8.5V20h14V8.5"/><path d="M7.5 20v-8.5h9V20M7.5 14.3h9M7.5 17.1h9"/>'),
  up: svg('<path d="m6 15 6-6 6 6"/>'),
  stop: svg('<rect x="7" y="7" width="10" height="10" rx="1.5"/>'),
  down: svg('<path d="m6 9 6 6 6-6"/>'),
};

// 42s · 6m 48s · 2h 14m · 1d 3h (core/truth.js fmtDurFriendly)
function friendly(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ${m % 60}m`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}
function clock(ts) {
  const d = new Date(ts), h = d.getHours();
  return `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
}

const TEMPLATE = `
  <div class="hzg-scene" aria-hidden="true"></div>
  <article class="hzg-card" data-tone="secure" aria-label="Main Garage, simulated demonstration"><div class="hzg-in">
    <div class="hzg-head"><span class="hzg-card-icon">${ICON.garage}</span>
      <div><h3 class="hzg-title">Main Garage</h3><div class="hzg-sub">Simulated opener</div></div>
      <span class="hzg-pill" data-tone="secure">Closed</span></div>
    <div class="hzg-photo"><div class="hzg-stage" role="img"><div class="hzg-overlay"></div></div></div>
    <div class="hzg-side">
      <p class="hzg-status"></p>
      <div class="hzg-ctrl" role="group" aria-label="Main Garage door, simulated">
        <button type="button" class="hzg-btn" data-cmd="open">${ICON.up}Open</button>
        <button type="button" class="hzg-btn" data-cmd="stop">${ICON.stop}Stop</button>
        <button type="button" class="hzg-btn" data-cmd="close">${ICON.down}Close</button>
      </div>
    </div>
  </div></article>
  <div class="hzg-foot">
    <p class="hzg-note">Simulation only. No real door is connected. In Sentinel, Open and Close ask you to confirm first.</p>
    <button type="button" class="hzg-btn hzg-btn-small" data-cmd="reset">Start over</button>
  </div>
  <p class="hzg-sr" role="status"></p>`;

function mount(root, scriptBase) {
  if (root.dataset.hzgReady) return;
  root.dataset.hzgReady = '1';
  const base = (root.dataset.assets || scriptBase).replace(/\/?$/, '/');
  const period = PERIODS.includes(root.dataset.period) ? root.dataset.period : 'day';
  const ms = (v, d) => (v !== undefined && v !== '' && Number.isFinite(+v) && +v >= 0 ? +v : d);
  const motionQuery = matchMedia('(prefers-reduced-motion: reduce)');
  const reduced = () => motionQuery.matches;

  root.classList.add('hzg');
  root.innerHTML = TEMPLATE;
  const $ = s => root.querySelector(s);
  const card = $('.hzg-card'), pill = $('.hzg-pill'), status = $('.hzg-status'), live = $('.hzg-sr');
  const stage = $('.hzg-stage'), overlay = $('.hzg-overlay'), scene = $('.hzg-scene');

  let st = null, model = null, art = null, anims = [], visible = false, spoken = null;

  // ── The photograph ──
  const image = (cls, name) => {
    const im = new Image(), f = `${base}img/garage-${period}-${name}`;
    im.className = cls; im.alt = ''; im.decoding = 'async';
    im.sizes = PHOTO_SIZES; im.srcset = `${f}-960.webp 960w, ${f}.webp 1600w`; im.src = `${f}.webp`;
    return im;
  };

  function frame(kind) {
    const f = document.createElement('div');
    f.className = 'hzg-frame';
    f.dataset.art = kind;
    f.append(image('hzg-base', kind === 'layered' ? 'open' : kind));
    if (kind === 'layered') {
      const box = document.createElement('div'), door = document.createElement('div'), edge = document.createElement('span');
      box.className = 'hzg-door-box'; door.className = 'hzg-door'; edge.className = 'hzg-door-edge';
      Object.assign(box.style, { left: `${OPENING.x * 100}%`, top: `${OPENING.y * 100}%`, width: `${OPENING.w * 100}%`, height: `${OPENING.h * 100}%` });
      door.append(image('hzg-door-img', 'door'), edge);
      box.append(door); f.append(box);
    }
    return f;
  }

  // A new frame is decoded first, then faded in over the old one, which is
  // dropped once it is covered: never a blank picture between two states.
  function show(kind, first) {
    const f = frame(kind);
    f.style.opacity = '0';
    stage.insertBefore(f, overlay);
    Promise.all([...f.querySelectorAll('img')].map(i => (i.decode ? i.decode().catch(() => {}) : null))).then(() => {
      if (!f.isConnected) return;
      const a = f.animate([{ opacity: 0 }, { opacity: 1 }], { duration: first || reduced() ? 0 : ART_FADE_MS, easing: 'ease-in-out', fill: 'forwards' });
      a.finished.then(() => {
        f.style.opacity = '1'; a.cancel();
        while (f.previousElementSibling) f.previousElementSibling.remove();
      }, () => {});
    });
  }

  function drive(now) {
    for (const a of anims) a.cancel();
    anims = [];
    if (model.p0 == null) return;
    const k = keyframes(model, now), tf = p => `translateY(${(-p * 100).toFixed(3)}%)`;
    for (const door of stage.querySelectorAll('.hzg-door')) {
      door.style.transform = tf(k.frames[k.frames.length - 1].p);
      if (k.duration) anims.push(door.animate(k.frames.map(x => ({ offset: x.offset, transform: tf(x.p) })), { duration: k.duration, easing: 'linear', fill: 'forwards' }));
    }
  }

  function draw() {
    const now = Date.now();
    const pic = picture(model, now, { reducedMotion: reduced() });
    // The still for a door stopped part-way (reduced motion).
    if (model.stopped && reduced()) pic.art = 'moving';
    stage.setAttribute('aria-label', `${pic.label} (illustration)`);
    if (visible) {
      if (pic.art !== art) { const first = art === null; art = pic.art; show(art, first); }
      drive(now);
    }
    overlay.innerHTML = pic.arrow ? `<span class="hzg-arrow" data-dir="${pic.arrow}">${pic.arrow === 'up' ? ICON.up : ICON.down}</span>` : '';
  }

  // ── The words ──
  function words() {
    const op = doorOp(st), open = st.door.state === 'OPEN';
    const moving = op !== 'IDLE';
    const tone = moving ? 'moving' : open ? 'warn' : 'secure';
    const label = op === 'OPENING' ? 'Opening' : op === 'PREPARING' ? 'Preparing to close…' : op === 'CLOSING' ? 'Closing' : open ? 'Open' : 'Closed';
    const d = open ? `<b>${friendly(Date.now() - st.openedAt)}</b>` : '';
    let line, say;
    if (op === 'OPENING') line = 'The door is opening.';
    else if (op === 'PREPARING') line = 'Preparing to close… The opener sounds its warning before the door moves. Stop cancels it.';
    else if (op === 'CLOSING') line = 'The door is closing.';
    else if (open && model.from === 'closing') { line = `The door stopped or turned back while closing. It is open (${d}).`; say = 'The door stopped while closing. It is open.'; }
    else if (open) { line = `Open for ${d}.`; say = 'The door is open.'; }
    else if (st.closedAt) { line = `Closed since <b>${clock(st.closedAt)}</b>.`; say = 'The door is closed.'; }
    else line = 'The door is closed.';
    if (card.dataset.tone !== tone) card.dataset.tone = pill.dataset.tone = tone;
    if (pill.textContent !== label) pill.textContent = label;
    if (status.innerHTML !== line) status.innerHTML = line;
    // Screen readers hear each change of state once, not every tick of the timer.
    say = say || line;
    if (spoken !== null && say !== spoken) live.textContent = say;
    spoken = say;
  }

  // ── Reports in, picture and words out ──
  function onReport(next, event) {
    const now = Date.now(), prev = model, at = doorPos(prev, now);
    st = next;
    model = step(event === 'reset' ? null : prev, { verdict: st.door.state === 'OPEN' ? 'alert' : 'secure', op: doorOp(st) }, now);
    // DEMO ONLY. A real opener stopped part-way reports just "open", so the
    // product draws it fully open unless it was closing. This opener is
    // simulated and its position is known, so Stop always holds the picture.
    if (event === 'stop' && model.settleTo === 1 && at < 0.999 && prev.settleTo !== 1) model = { kind: 'open', p0: at, t0: now, stopped: true };
    draw(); words();
  }

  const opener = createOpener({ onReport, warningMs: ms(root.dataset.warningMs, SIM_WARNING_MS), travelMs: ms(root.dataset.travelMs, SIM_TRAVEL_MS) });
  opener.reset();

  root.addEventListener('click', e => {
    const b = e.target.closest('[data-cmd]');
    if (b && root.contains(b)) opener[b.dataset.cmd]();
  });
  motionQuery.addEventListener('change', draw);
  setInterval(() => { if (!document.hidden && st.door.state === 'OPEN') words(); }, 250);

  // Pictures are fetched only when the card is near the screen.
  const reveal = () => {
    visible = true;
    const bg = new Image();
    bg.alt = ''; bg.decoding = 'async'; bg.src = `${base}img/residence-${period}-1280.webp`;
    scene.append(bg);
    draw();
  };
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { io.disconnect(); reveal(); } }, { rootMargin: '600px 0px' });
    io.observe(root);
  } else reveal();
}

const SCRIPT_BASE = new URL('.', document.currentScript.src).href;
const mountAll = () => document.querySelectorAll('[data-horizon-garage]').forEach(el => mount(el, SCRIPT_BASE));
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountAll); else mountAll();
})();
