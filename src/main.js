import '@fontsource-variable/gabarito';
import './style.css';
import { ROOMS, HOMES, STUFF, GUESSES, makePlan, crewFor, clock, boxesIn } from './plan.js';
import { readTwist, twists } from './twist.js';
import { COLORS } from './furniture.js';
import { createHouse, between } from './house.js';

const $ = (s) => document.querySelector(s);
const el = (tag, props = {}, ...kids) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
};
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const FROM = 480;
const TO = 1260;
const PACE_LIMITS = [5, 60];
const CREW_LIMITS = [1, 10];
const DAY_SECONDS = 15; // how long a whole day takes to play

const state = { home: 'medium', stuff: 'some', crew: 4, pace: GUESSES.minutesPerBox, boxes: {}, twists: [] };
const opened = restore();

let plan = makePlan({ ...state });
let time = FROM; // where the day is
let shown = FROM; // where the picture is, on its way to `time`
let playing = false;
let atEnd = false;
let idle = 0;
let was = null; // the finish before the last change
let film = 0;
let pointed = null; // the room under the mouse

const endOf = (p) => p.finish ?? GUESSES.dayEnd;

const lanes = new Map();

/* ---------- the house ---------- */

let house = null;
let lost = 0;
function openHouse() {
  try {
    house = createHouse($('#house'), { still });
  } catch {
    house = null;
  }
  $('#house').hidden = $('#tag').hidden = !house;
  $('#nogl').hidden = !!house;
  // Phones sometimes take the graphics away from a page. Start again on a clean canvas.
  $('#house').addEventListener('webglcontextlost', () => {
    const old = house;
    house = null;
    $('#house').replaceWith($('#house').cloneNode());
    old?.close();
    if (++lost > 3) return void ($('#nogl').hidden = false);
    setTimeout(() => {
      openHouse();
      fitHouse();
      house?.setPlan(plan);
      wake();
    }, 250);
  }, { once: true });
}
const stage = $('.stage');
const fitHouse = () => {
  const r = stage.getBoundingClientRect();
  if (r.width && r.height) house?.resize(r.width, r.height);
};
openHouse();
new ResizeObserver(() => {
  fitHouse();
  if (lanes.size) renderLanes();
  wake();
}).observe(stage);

/* ---------- words ---------- */

const SKY = [
  { t: 480, top: '#a9dcff', low: '#fff3d6' },
  { t: 600, top: '#9fd8ff', low: '#e6f6ff' },
  { t: 960, top: '#a6dcff', low: '#f3f8f4' },
  { t: 995, top: '#d9efff', low: '#fff3cf' },
  { t: 1030, top: '#ffe08a', low: '#fff6dc' },
  { t: 1060, top: '#ffd073', low: '#fff0cf' },
  { t: 1110, top: '#ffb59a', low: '#ffe3bd' },
  { t: 1170, top: '#cdb4f5', low: '#ffd0c9' },
  { t: 1260, top: '#a8a9ee', low: '#d9cdfa' },
];
const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const blend = (a, b, k) => `rgb(${hex(a).map((v, i) => Math.round(v + (hex(b)[i] - v) * k)).join()})`;

function paintSky(t) {
  const [a, b, k] = between(SKY, t);
  const s = document.documentElement.style;
  s.setProperty('--sky-top', blend(a.top, b.top, k));
  s.setProperty('--sky-low', blend(a.low, b.low, k));
  const day = (t - FROM) / (TO - FROM);
  const down = Math.max(0, (t - 1080) / 180);
  const sun = $('#sun').style;
  sun.left = `${4 + day * 92}%`;
  sun.top = `${50 - Math.sin(Math.min(1, day * 1.15) * Math.PI) * 42 + down * 14}%`;
  sun.background = blend('#ffd43b', '#ff8a5c', Math.min(1, Math.max(0, (t - 960) / 150)));
}

const the = (id) => ROOMS[id].name;
const minutes = (m) => {
  m = Math.round(m / 5) * 5;
  if (m < 60) return `${m} minutes`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  const hours = `${h === 1 ? 'an hour' : `${h} hours`}`;
  return rest === 0 ? hours : rest === 30 ? (h === 1 ? 'an hour and a half' : `${h} and a half hours`) : `${h === 1 ? '1 hour' : `${h} hours`} ${rest} minutes`;
};

function say(text, offer) {
  const p = $('#say');
  p.replaceChildren(text);
  if (offer) p.append(' ', el('button', { type: 'button', textContent: offer.text, onclick: offer.go }));
}

// One more useful step, only if there is one.
function offerCrew(p) {
  const good = (q) => !q.late.length && q.finish !== null && q.finish <= GUESSES.dinner;
  if (good(p)) return null;
  const crew = crewFor(state, good);
  return crew && { text: `Before dinner with ${crew}`, go: () => change({ crew }) };
}

function sayTwist(before, twist) {
  const missed = plan.late.find((id) => twist.effects.some((e) => e.kind === 'by' && e.room === id));
  if (missed) {
    const r = plan.rooms[missed];
    const crew = crewFor(state, (q) => !q.late.includes(missed));
    const lands = r.end === null ? `${the(missed)} won’t fit into this day` : `${the(missed)} is ready at ${clock(r.end)}, not by ${clock(r.by)}`;
    say(`${lands}.${crew ? '' : ' More people won’t fit in there.'}`, crew && { text: `In time with ${crew}`, go: () => change({ crew }) });
    return;
  }
  const by = twist.effects.find((e) => e.kind === 'by');
  if (by) {
    const old = before.rooms[by.room]?.end;
    const now = plan.rooms[by.room].end;
    const sooner = old && old - now >= 10 ? ` That was ${clock(old)}.` : '';
    say(`${ROOMS[by.room].ready} by ${clock(now)}.${sooner}`, offerCrew(plan));
    return;
  }
  say(`${twist.say}.`, offerCrew(plan));
}

function sayChange(before, what) {
  const offer = offerCrew(plan);
  if (what.crew !== undefined && before.finish && plan.finish) {
    const gain = before.finish - plan.finish;
    const many = state.crew - before.state.crew;
    const who = many === 1 ? 'One more organizer' : many > 1 ? `${many} more organizers` : `${-many === 1 ? 'One' : -many} fewer`;
    if (many > 0 && gain < 15) return say(`${who} only saves ${minutes(Math.max(5, gain))}. The rooms are full.`);
    const dinner = before.finish > GUESSES.dinner && plan.finish <= GUESSES.dinner;
    if (many > 0) return say(`${who}, ${minutes(gain)} sooner.${dinner ? ' Dinner’s at home.' : ''}`);
    return say(`${who}, ${minutes(-gain)} later.`, offer);
  }
  if (!plan.finish) return say('More than a day’s worth for this crew.', offerCrew(plan));
  if (what.home || what.stuff || what.boxes) return say(`${plan.totalBoxes} boxes to open.`, offer);
  if (what.pace) return say(`At ${state.pace} minutes a box.`, offer);
  say('', offer);
}

/* ---------- changing the day ---------- */

function change(what, { twist, rewind = false, quiet = false } = {}) {
  const before = plan;
  Object.assign(state, what);
  plan = makePlan({ ...state });
  was = before.finish !== plan.finish ? before.finish : was;
  if (atEnd) time = endOf(plan);
  time = Math.min(time, endOf(plan));
  if (!quiet) twist ? sayTwist(before, twist) : sayChange(before, what);
  if (rewind && !still) {
    time = FROM;
    atEnd = false;
    playing = true;
    hold = 1.1;
  }
  house?.setPlan(plan);
  render();
  save();
  wake();
}
let hold = 0; // a breath before the day runs, so the new order can be seen

function addTwist(text, result) {
  const answered = $('#ask').contains(document.activeElement);
  const twist = { text, effects: result.effects, say: result.say };
  state.twists = [...state.twists.filter((t) => t.text.toLowerCase() !== text.toLowerCase()), twist];
  closeAsk();
  $('#twist').value = '';
  $('#twist').placeholder = 'Anything else?';
  change({}, { twist, rewind: true });
  if (answered) $('#notes li:last-child button').focus({ preventScroll: true });
}

function submitTwist(text) {
  text = text.trim().replace(/\s+/g, ' ');
  if (!text) return;
  consider(text, readTwist(text, state.home));
}
function consider(text, result) {
  if (!result.ask) return addTwist(text, result);
  playing = false;
  const box = $('#ask');
  box.hidden = false;
  $('#ideas').hidden = true;
  box.replaceChildren(
    el('p', { textContent: result.question }),
    ...result.choices.map((c) => {
      const b = el('button', { type: 'button', textContent: c.label, onclick: () => consider(text, result.answer(c.id)) });
      if (COLORS[c.id]) b.style.setProperty('--c', COLORS[c.id]), b.classList.add('room');
      return b;
    }),
    el('button', { type: 'button', className: 'plain', textContent: 'Never mind', onclick: () => { closeAsk(); $('#twist').focus(); } }),
  );
  box.querySelector('button').focus({ preventScroll: true });
  box.scrollIntoView({ block: 'nearest', behavior: still ? 'auto' : 'smooth' });
  renderPlay();
}
function closeAsk() {
  $('#ask').hidden = true;
  $('#ask').replaceChildren();
}

function roomFirst(id) {
  endFilm();
  const text = `${the(id)} first`;
  const on = state.twists.some((t) => t.text === text);
  if (on) return removeTwist(state.twists.findIndex((t) => t.text === text));
  addTwist(text, twists.first([id]));
}
function removeTwist(i) {
  const gone = state.twists[i];
  state.twists = state.twists.filter((_, k) => k !== i);
  const held = $('#notes').contains(document.activeElement);
  change({}, { quiet: true });
  if (held) ($('#notes button') ?? $('#twist-form button')).focus({ preventScroll: true });
  say(`Without “${gone.text}”.`, offerCrew(plan));
}

/* ---------- drawing the panel ---------- */

const pct = (t) => ((t - FROM) / (TO - FROM)) * 100;

function render() {
  const f = $('#finish');
  f.replaceChildren(plan.finish ? 'Settled by ' : 'Needs a ', el('b', { textContent: plan.finish ? clock(plan.finish) : 'second day' }));
  $('#crew').textContent = state.crew;
  $('#pace').textContent = state.pace;
  document.querySelector('[data-crew="-1"]').disabled = state.crew <= CREW_LIMITS[0];
  document.querySelector('[data-crew="1"]').disabled = state.crew >= CREW_LIMITS[1];
  document.querySelector('[data-pace="-1"]').disabled = state.pace <= PACE_LIMITS[0];
  document.querySelector('[data-pace="1"]').disabled = state.pace >= PACE_LIMITS[1];
  for (const k of ['home', 'stuff']) for (const i of document.querySelectorAll(`#${k} input`)) i.checked = i.value === state[k];
  $('#ideas').hidden = !$('#ask').hidden;
  for (const b of $('#ideas').children) b.hidden = state.twists.some((t) => t.text === b.textContent);
  $('#notes').replaceChildren(
    ...state.twists.map((t, i) =>
      el('li', {}, el('span', {}, el('b', { textContent: t.text }), t.say.replace(/ first$/, '') === t.text.replace(/ first$/, '') ? '' : el('span', { textContent: t.say })),
        el('button', { type: 'button', textContent: '×', ariaLabel: `Remove “${t.text}”`, onclick: () => { endFilm(); removeTwist(i); } }))),
  );
  renderLanes();
  renderSheet();
  renderPlay();
}

function renderLanes() {
  const box = $('#lanes');
  if (!box.firstChild) {
    box.append(el('div', { className: 'axis' }, ...[[480, '8'], [600, '10'], [720, 'noon'], [840, '2'], [960, '4'], [1080, 'dinner'], [1200, '8']].map(([t, text]) => {
      const s = el('span', { textContent: text });
      s.style.left = `${pct(t)}%`;
      return s;
    })), el('div', { className: 'marks' }, el('i', { className: 'lunch' }), el('i', { className: 'dinner' }), el('i', { className: 'was' }, el('span')), el('i', { className: 'done' }), el('i', { className: 'now' })));
  }
  box.style.setProperty('--n', plan.order.length);
  for (const [id, l] of lanes) if (!plan.rooms[id]) (l.root.remove(), lanes.delete(id));
  plan.order.forEach((id, i) => {
    let l = lanes.get(id);
    if (!l) {
      const root = el('div', { className: 'lane' });
      const name = el('button', { type: 'button', onclick: () => roomFirst(id) }, el('span', { textContent: the(id) }));
      name.onpointerenter = name.onfocus = () => { house?.hover(id); wake(); };
      name.onpointerleave = name.onblur = () => { house?.hover(null); wake(); };
      root.style.setProperty('--c', COLORS[id]);
      const bars = el('div', { className: 'bars' });
      root.append(name, bars);
      root.style.setProperty('--i', i);
      box.append(root);
      lanes.set(id, (l = { root, bars, name }));
    }
    const r = plan.rooms[id];
    l.root.style.setProperty('--i', i);
    l.name.setAttribute('aria-label', `${the(id)}: ${r.skipped ? 'stays packed' : r.end === null ? 'not finished today' : `ready ${clock(r.end)}`}. Do it first`);
    l.name.setAttribute('aria-pressed', state.twists.some((t) => t.text === `${the(id)} first`));
    // Join stints that touch and have the same number of people
    const runs = [];
    for (const s of r.stints) {
      const last = runs.at(-1);
      if (last && last.to === s.from && last.people === s.people) last.to = s.to;
      else runs.push({ ...s });
    }
    l.bars.replaceChildren(...runs.map((s) => {
      const b = el('i', { title: `${s.people} ${s.people === 1 ? 'person' : 'people'}` });
      b.style.cssText = `left:${pct(s.from)}%;width:${pct(s.to) - pct(s.from)}%;--p:${s.people}`;
      return b;
    }));
    const text = el('span', { className: 'when' });
    if (r.skipped) text.textContent = 'Stays packed';
    else if (r.end === null) text.textContent = 'Second day';
    else text.append(el('em', { textContent: `${ROOMS[id].ready} ` }), clock(r.end, { bare: true }));
    const start = runs[0]?.from ?? FROM;
    const end = runs.at(-1)?.to ?? FROM;
    const right = TO - end >= start - FROM || r.skipped;
    const space = ((right ? TO - end : start - FROM) / (TO - FROM)) * l.bars.clientWidth;
    if (space < 118) text.querySelector('em')?.remove();
    text.style.cssText = right ? `left:${pct(end)}%` : `right:${100 - pct(start)}%`;
    l.end = r.end;
    l.bars.append(text);
  });
  // keep keyboard order the same as the order on screen
  const order = plan.order.map((id) => lanes.get(id).root);
  if (order.some((n, i) => box.children[i + 2] !== n)) {
    const focus = document.activeElement;
    order.forEach((n) => box.append(n));
    if (box.contains(focus)) focus.focus({ preventScroll: true });
  }
  const set = (sel, t, show = true) => {
    const m = box.querySelector(sel);
    m.style.left = `${pct(t)}%`;
    m.hidden = !show;
  };
  set('.lunch', plan.lunch[0], plan.lunch[0] < plan.workEnd);
  box.querySelector('.lunch').style.width = `${pct(plan.lunch[1]) - pct(plan.lunch[0])}%`;
  set('.dinner', GUESSES.dinner);
  set('.done', endOf(plan), plan.finish !== null);
  set('.was', was ?? FROM, was !== null && plan.finish !== null && Math.abs(was - plan.finish) >= 10);
  box.querySelector('.was span').textContent = was ? `was ${clock(was, { bare: true })}` : '';
  const r = $('#time');
  r.min = FROM;
  r.max = TO;
}

function renderSheet() {
  $('#sheet-sum').textContent = `${HOMES[state.home].name}, ${plan.totalBoxes} boxes, ${state.crew} ${state.crew === 1 ? 'organizer' : 'organizers'}, ${state.pace} minutes a box. ${plan.finish ? `Walk-through done by ${clock(plan.finish)}.` : 'Needs a second day.'}`;
  $('#sheet-notes').replaceChildren(...state.twists.map((t) => el('li', { textContent: t.say === t.text ? t.text : `${t.text}: ${t.say[0].toLowerCase()}${t.say.slice(1)}` })));
  const body = $('#rows');
  const focus = document.activeElement?.dataset?.box;
  body.replaceChildren(...plan.order.map((id) => {
    const r = plan.rooms[id];
    const n = boxesIn(state, id);
    const b = (d, label) => {
      const x = el('button', { type: 'button', textContent: d < 0 ? '−' : '+', ariaLabel: `${label} in the ${the(id).toLowerCase()}`, disabled: d < 0 ? n <= 1 : n >= 40, onclick: () => { endFilm(); change({ boxes: { ...state.boxes, [id]: n + d } }); } });
      x.dataset.box = id + d;
      return x;
    };
    const row = el('tr', {},
      el('th', { scope: 'row', textContent: the(id) }),
      el('td', {}, el('span', { className: 'step' }, b(-1, 'One box fewer'), el('output', { textContent: n }), b(1, 'One more box'))),
      el('td', { textContent: r.stints.length ? clock(r.stints[0].from, { bare: true }) : '' }),
      el('td', { textContent: r.skipped ? 'Stays packed' : r.end === null ? 'Second day' : clock(r.end, { bare: true }) }));
    row.style.setProperty('--c', COLORS[id]);
    return row;
  }));
  if (focus) body.querySelector(`[data-box="${focus}"]`)?.focus({ preventScroll: true });
}

function renderPlay() {
  const b = $('#go');
  const mode = playing ? 'pause' : atEnd ? 'again' : 'play';
  b.dataset.mode = mode;
  b.ariaLabel = { pause: 'Pause the day', again: 'Play the day again', play: 'Play the day' }[mode];
  house?.setLively(playing);
}

function renderTime() {
  const t = Math.min(shown, TO);
  const input = $('#time');
  if (document.activeElement !== input || playing) input.value = t;
  input.setAttribute('aria-valuetext', clock(t));
  $('#lanes').style.setProperty('--now', `${pct(t)}%`);
  document.querySelector('.scrub').style.setProperty('--now', pct(t) / 100);
  paintSky(t);
  for (const l of lanes.values()) l.root.classList.toggle('ready', l.end !== null && t >= l.end - 1);
  // Name the room that has just come alive.
  const tag = $('#tag');
  const latest = plan.order.filter((id) => plan.rooms[id].end !== null && plan.rooms[id].end <= t && t - plan.rooms[id].end < 45).sort((a, b) => plan.rooms[b].end - plan.rooms[a].end)[0];
  const done = plan.finish && t >= plan.finish - 1;
  const name = pointed ?? (!done && !still ? latest : null);
  if (house && name) {
    const p = house.spot(name);
    tag.textContent = pointed ? `${the(name)} first?` : ROOMS[name].ready;
    tag.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px) translate(-50%, 0)`;
    tag.style.setProperty('--c', COLORS[name]);
    tag.classList.add('on');
  } else tag.classList.remove('on');
}

/* ---------- the clock ---------- */

let raf = 0;
let last = 0;
function wake() {
  idle = 0;
  if (!raf) {
    last = performance.now();
    raf = requestAnimationFrame(tick);
  }
}
function tick(now) {
  raf = 0;
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (playing) {
    if (hold > 0) hold -= dt;
    else time += (dt * Math.max(300, endOf(plan) - plan.start)) / DAY_SECONDS;
    if (time >= endOf(plan)) {
      time = endOf(plan);
      playing = false;
      atEnd = true;
      renderPlay();
      if (!$('#say').textContent.trim()) say('', offerCrew(plan));
      else if (!$('#say button')) { const o = offerCrew(plan); if (o) say($('#say').textContent.trim(), o); }
    }
  }
  shown = still ? time : shown + (time - shown) * (1 - Math.exp(-(playing && hold <= 0 ? 14 : 5) * dt));
  if (Math.abs(time - shown) < 0.4) shown = time;
  house?.setTime(shown);
  renderTime();
  const busy = house?.step(dt, now / 1000);
  // Steam and the crib mobile keep going for a while, then the page rests.
  idle += dt;
  if (playing || busy || shown !== time || (atEnd && !still && idle < 30)) {
    if (playing || shown !== time) idle = 0;
    raf = requestAnimationFrame(tick);
  }
}

/* ---------- the opening: the page types one twist itself, then runs the day ---------- */

function endFilm() {
  if (!film) return;
  clearTimeout(film);
  film = 0;
  $('#twist').value = '';
  $('#twist').classList.remove('auto');
}
function startFilm() {
  const text = 'Baby naps at two';
  const input = $('#twist');
  let i = 0;
  const type = () => {
    input.classList.add('auto');
    input.value = text.slice(0, ++i);
    film = setTimeout(i < text.length ? type : () => { film = 0; input.classList.remove('auto'); submitTwist(text); }, i < text.length ? 55 : 500);
  };
  film = setTimeout(type, 1500);
}

/* ---------- hands ---------- */

$('#twist-form').onsubmit = (e) => {
  e.preventDefault();
  const text = $('#twist').value;
  endFilm();
  submitTwist(text);
};
$('#twist').onfocus = endFilm;
$('#twist').oninput = () => { if (!$('#ask').hidden) { closeAsk(); render(); } };
for (const b of $('#ideas').children) b.onclick = () => { endFilm(); submitTwist(b.textContent); };

for (const b of document.querySelectorAll('[data-crew]')) b.onclick = () => { endFilm(); change({ crew: Math.min(CREW_LIMITS[1], Math.max(CREW_LIMITS[0], state.crew + +b.dataset.crew)) }); };
for (const b of document.querySelectorAll('[data-pace]')) b.onclick = () => { endFilm(); change({ pace: Math.min(PACE_LIMITS[1], Math.max(PACE_LIMITS[0], state.pace + 5 * +b.dataset.pace)) }); };
for (const [key, options] of [['home', HOMES], ['stuff', STUFF]]) {
  $(`#${key}`).append(el('div', { className: 'pick' }, ...Object.entries(options).map(([id, o]) => el('label', {}, el('input', { type: 'radio', name: key, value: id, onchange: () => { endFilm(); change({ [key]: id, boxes: {} }, { rewind: true }); } }), el('span', { textContent: o.name })))));
}

$('#go').onclick = () => {
  endFilm();
  if (playing) playing = false;
  else {
    if (atEnd) { time = FROM; hold = 0.9; }
    atEnd = false;
    playing = true;
  }
  renderPlay();
  wake();
};
$('#time').oninput = (e) => {
  endFilm();
  playing = false;
  time = Math.min(+e.target.value, endOf(plan));
  atEnd = time >= endOf(plan);
  renderPlay();
  wake();
};

const over = (e) => {
  const r = stage.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top, w: r.width, h: r.height };
};
stage.onpointermove = (e) => {
  if (!house || e.pointerType === 'touch') return;
  const p = over(e);
  const id = house.roomAt(p.x, p.y);
  if (house.hover(id)) {
    pointed = id;
    stage.classList.toggle('hot', !!id);
    for (const [k, l] of lanes) l.root.classList.toggle('hot', k === id);
  }
  if (!still) house.look((p.x / p.w - 0.5) * 2, (0.5 - p.y / p.h) * 2);
  wake();
};
stage.onpointerleave = () => {
  if (!house) return;
  house.hover(null);
  pointed = null;
  house.look(0, 0);
  for (const l of lanes.values()) l.root.classList.remove('hot');
  wake();
};
stage.onclick = (e) => {
  const p = over(e);
  const id = house?.roomAt(p.x, p.y);
  if (id) roomFirst(id);
};
$('#print').onclick = () => print();

/* ---------- keeping the plan in the address, so a reload keeps it ---------- */

function save() {
  const { home, stuff, crew, pace, boxes } = state;
  const data = { home, stuff, crew, pace, boxes, twists: state.twists };
  try { history.replaceState(null, '', `#${encodeURIComponent(JSON.stringify(data))}`); } catch { /* fine without it */ }
}
function restore() {
  try {
    const d = JSON.parse(decodeURIComponent(location.hash.slice(1)));
    if (!HOMES[d.home] || !STUFF[d.stuff]) return false;
    const num = (v, [lo, hi], or) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : or);
    const okRoom = (e) => (e.room === undefined || ROOMS[e.room]) && ['at', 'from', 'to', 'change'].every((k) => e[k] === undefined || Number.isFinite(e[k]));
    Object.assign(state, {
      home: d.home, stuff: d.stuff,
      crew: num(d.crew, CREW_LIMITS, 4), pace: num(d.pace, PACE_LIMITS, GUESSES.minutesPerBox),
      boxes: Object.fromEntries(Object.entries(d.boxes ?? {}).filter(([k]) => ROOMS[k]).map(([k, v]) => [k, num(v, [1, 40], ROOMS[k].boxes)])),
      twists: (d.twists ?? []).filter((t) => typeof t.text === 'string' && typeof t.say === 'string' && t.effects.every(okRoom)).slice(0, 12),
    });
    return true;
  } catch { return false; }
}

/* ---------- begin ---------- */

const first = 'Baby naps at two';
if (still && !opened) state.twists = [{ text: first, ...readTwist(first, state.home) }];
plan = makePlan({ ...state });
if (still) time = shown = 13 * 60 + 30; // a finished nursery, a kitchen halfway
house?.setPlan(plan);
render();
renderTime();
if (!still) {
  playing = true;
  renderPlay();
  if (opened) hold = 1.4;
  else { hold = 3.4; startFilm(); }
}
wake();
