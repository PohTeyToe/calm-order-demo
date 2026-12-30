import '@fontsource-variable/gabarito';
import './style.css';
import { ROOMS, HOMES, STUFF, GUESSES, clock, boxesIn, roomsIn } from './plan.js';
import { readNote, the as inWords, at } from './twist.js';
import { think, findFix, crewBeforeDinner, readyWords, runSheet, sentence } from './day.js';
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
const FIRST = 'Baby naps at two'; // the sentence the page types itself
const DAY_SECONDS = 15; // how long a whole day takes to play

const MOST_NOTES = 12;

// Letters only a link could smuggle in: control codes and ones that flip text around.
const clean = (text) => String(text).replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g, ' ').trim().replace(/\s+/g, ' ').slice(0, 140);

// All that is kept: settings, sentences and answers. The rest comes from think().
const state = { home: 'medium', stuff: 'some', crew: 4, pace: GUESSES.minutesPerBox, boxes: {}, notes: [] };
let draft = null; // a sentence that still has a question open
const opened = restore();

let day = think(state);
let plan = day.plan;
let time = FROM; // where the day is
let shown = FROM; // where the picture is, on its way to `time`
let playing = false;
let atEnd = false;
let idle = 0;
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
  const h = Math.floor(m / 60);
  const rest = m % 60;
  if (!h) return `${rest} minutes`;
  return `${h === 1 ? '1 hour' : `${h} hours`}${rest ? ` ${rest} minutes` : ''}`;
};

function say(text) {
  const p = $('#say');
  p.replaceChildren(text);
  const crew = crewBeforeDinner(day);
  if (crew) p.append(' ', el('button', { type: 'button', textContent: `Before dinner with ${crew} organizers`, onclick: () => change({ crew }) }));
}

// What the day itself gained or lost. Both numbers are the ones on screen.
// Closing a room can end the day a little sooner, because the crew spreads out
// better. True, but it reads backwards, so only notes that bring help or take work
// away get to say "sooner". `gone` turns that around for a note that was removed.
function difference(before, note, gone) {
  const [a, b] = [before.plan.finish, plan.finish];
  const helps = !note || note.effects.some((e) => e.kind === 'skip' || (e.kind === 'crew' && e.change > 0));
  if (a !== null && b !== null && a !== b && note && (b < a) !== (helps !== !!gone)) return '';
  if (a === b) return '';
  if (a === null) return 'Now it fits in one day.';
  if (b === null) return 'That’s more than one day for this crew.';
  return `The day ends ${minutes(Math.abs(a - b))} ${b < a ? 'sooner' : 'later'}.`;
}

function sayNote(before, i) {
  const note = day.notes[i];
  if (day.problems.length) return say('');
  const by = note.effects.find((e) => e.kind === 'by');
  let text = `${note.say}.`;
  if (by) {
    const was = before.plan.rooms[by.room].end;
    const now = plan.rooms[by.room].end;
    if (was === now) text = `${the(by.room)} is ready at ${at(now)} anyway.${before.plan.finish === plan.finish ? ' Nothing moves.' : ''}`;
    else text = `${the(by.room)} ready at ${at(now)}${was ? `, it was ${at(was)}` : ''}.`;
  }
  // For a closed door or a sleeper, say what it does to that room.
  const wait = !by && note.effects.find((e) => e.kind === 'out' || e.kind === 'hush');
  if (wait) {
    const was = before.plan.rooms[wait.room].end;
    const now = plan.rooms[wait.room].end;
    text += now === null ? ` ${the(wait.room)} needs a second day.` : ` ${the(wait.room)} is ${was === now ? 'still ' : ''}ready at ${at(now)}${was && was !== now ? `, it was ${at(was)}` : ''}.`;
  }
  say(`${text} ${difference(before, note)}`.trim());
}

function sayChange(before, what) {
  if (day.problems.length) return say('');
  const kept = before.problems.length ? 'Every promise is kept. ' : '';
  if (what.crew !== undefined && !kept) {
    const more = state.crew - before.state.crew;
    const who = more === 1 ? 'One more organizer' : more > 1 ? `${more} more organizers` : more === -1 ? 'One organizer fewer' : `${-more} organizers fewer`;
    const [a, b] = [before.plan.finish, plan.finish];
    if (a === b) return say(a === null ? `${who}, still more than one day.` : `${who}, and the day ends at the same time.`);
    if (a === null || b === null) return say(`${who}. ${difference(before)}`);
    return say(`${who}, ${minutes(Math.abs(a - b))} ${b < a ? 'sooner' : 'later'}.${a > GUESSES.dinner && b <= GUESSES.dinner ? ' Dinner’s at home.' : ''}`);
  }
  if (what.home || what.stuff || what.boxes) return say(`${kept}${plan.totalBoxes} boxes to open.`);
  say(`${kept}${difference(before)}`);
}

/* ---------- changing the day ---------- */

function change(what, { note, rewind = false, quiet = false } = {}) {
  const before = day;
  Object.assign(state, what);
  day = think({ ...state });
  day.fix = findFix(day);
  plan = day.plan;
  if (atEnd) time = endOf(plan);
  time = Math.min(time, endOf(plan));
  if (!quiet) note === undefined ? sayChange(before, what) : sayNote(before, note);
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
  return before;
}
let hold = 0; // a breath before the day runs, so the new order can be seen

function submit(text) {
  text = clean(text);
  if (!text) return;
  draft = { text, answers: {} };
  settle();
}
// Either the sentence is clear and goes into the day, or its next question is shown.
function settle() {
  const answered = $('#ask').contains(document.activeElement);
  if (readNote(draft, state.home).question) {
    playing = false;
    renderAsk(true);
    renderPlay();
    return;
  }
  const note = draft;
  draft = null;
  const same = (n) => n.text.toLowerCase() === note.text.toLowerCase();
  if (!state.notes.some(same) && state.notes.length >= MOST_NOTES) return void (render(), say(`${MOST_NOTES} notes are the most this sample takes. Remove one first.`));
  const notes = [...state.notes.filter((n) => !same(n)), note];
  $('#twist').value = '';
  change({ notes }, { note: notes.length - 1, rewind: true });
  if (answered) $('#notes li:last-child button')?.focus({ preventScroll: true });
}

// The question on screen: the new sentence's, or one an older note has for this home.
function renderAsk(focus) {
  const box = $('#ask');
  const older = draft ? -1 : day.notes.findIndex((n) => n.question);
  const note = draft ?? state.notes[older];
  const q = note && readNote(note, state.home);
  box.hidden = !q?.question;
  $('#ideas').hidden = !box.hidden || state.notes.length > 1;
  if (box.hidden) return box.replaceChildren();
  const answer = (id) => {
    note.answers = { ...note.answers, [q.key]: id };
    if (draft) return settle();
    change({ notes: [...state.notes] }, readNote(note, state.home).question ? { quiet: true } : { note: older, rewind: true });
    if (!$('#ask').hidden) $('#ask button').focus({ preventScroll: true });
  };
  box.replaceChildren(
    el('p', {}, ...(draft ? [] : [el('span', { textContent: `“${note.text}”` })]), q.question),
    ...q.choices.map((c) => {
      const b = el('button', { type: 'button', textContent: c.label, onclick: () => answer(c.id) });
      if (COLORS[c.id]) b.style.setProperty('--c', COLORS[c.id]), b.classList.add('room');
      return b;
    }),
    el('button', { type: 'button', className: 'plain', textContent: draft ? 'Never mind' : 'Remove this note', onclick: () => {
      if (draft) { draft = null; renderAsk(); $('#twist').focus(); } else removeNote(older);
    } }),
  );
  if (focus) {
    box.querySelector('button').focus({ preventScroll: true });
    box.scrollIntoView({ block: 'nearest', behavior: still ? 'auto' : 'smooth' });
  }
}

function roomFirst(id) {
  endFilm();
  const text = `${the(id)} first`;
  const on = state.notes.findIndex((n) => n.text === text);
  if (on >= 0) return removeNote(on);
  submit(text);
}
function removeNote(i) {
  const gone = state.notes[i];
  const held = $('#notes').contains(document.activeElement);
  const meant = day.notes[i];
  const before = change({ notes: state.notes.filter((_, k) => k !== i) }, { quiet: true });
  if (held) ($('#notes button') ?? $('#twist-form button')).focus({ preventScroll: true });
  say(day.problems.length ? '' : `Without “${gone.text}”. ${difference(before, meant, true)}`.trim());
}

/* ---------- drawing the panel ---------- */

const pct = (t) => ((t - FROM) / (TO - FROM)) * 100;

function render() {
  $('#finish').replaceChildren(plan.finish ? 'Settled by ' : 'Needs a ', el('b', { textContent: plan.finish ? clock(plan.finish) : 'second day' }));
  renderWarning();
  $('#crew').textContent = state.crew;
  $('#pace').textContent = state.pace;
  document.querySelector('[data-crew="-1"]').disabled = state.crew <= CREW_LIMITS[0];
  document.querySelector('[data-crew="1"]').disabled = state.crew >= CREW_LIMITS[1];
  document.querySelector('[data-pace="-1"]').disabled = state.pace <= PACE_LIMITS[0];
  document.querySelector('[data-pace="1"]').disabled = state.pace >= PACE_LIMITS[1];
  for (const k of ['home', 'stuff']) for (const i of document.querySelectorAll(`#${k} input`)) i.checked = i.value === state[k];
  if (draft && !readNote(draft, state.home).question) return settle();
  renderAsk();
  for (const b of $('#ideas').children) b.hidden = state.notes.some((n) => n.text === b.textContent);
  $('#twist').placeholder = state.notes.length ? 'Anything else?' : FIRST;
  $('#notes').replaceChildren(
    ...day.notes.map((n, i) =>
      el('li', {}, el('span', {}, el('b', { textContent: n.text }), n.question ? el('span', { textContent: 'Needs an answer for this home' }) : n.say === n.text ? '' : el('span', { textContent: n.say })),
        el('button', { type: 'button', textContent: '×', ariaLabel: `Remove “${n.text}”`, onclick: () => { endFilm(); removeNote(i); } }))),
  );
  renderLanes();
  renderSheet();
  renderPlay();
}

// A promise the plan can't keep, and what would keep it, before anything else.
function renderWarning() {
  const box = $('#warn');
  const { problems } = day;
  box.hidden = !problems.length;
  if (!problems.length) return box.replaceChildren();
  const { fix } = day;
  const it = problems.length === 1 ? 'Keep it' : problems.length === 2 ? 'Keep both' : 'Keep them all';
  const how = fix && [fix.crew && `${fix.crew} organizers`, fix.lunch && `lunch at ${at(fix.lunch)}`].filter(Boolean).join(', ');
  box.replaceChildren(el('div', {},
    ...problems.slice(0, 3).map((p) => el('p', { textContent: p.text })),
    problems.length > 3 ? el('p', { textContent: `And ${problems.length - 3} more, all on the clipboard below.` }) : '',
    fix ? '' : el('p', { className: 'stuck', textContent: 'No bigger crew or other lunch time I tried fixes this. Something has to give: a later time, or one note less.' })),
    fix
      ? el('button', { type: 'button', textContent: `${it}: ${how}`, onclick: () => { endFilm(); change({ crew: fix.state.crew, notes: fix.state.notes }); } })
      : '',
  );
}

function renderLanes() {
  const box = $('#lanes');
  if (!box.firstChild) {
    box.append(el('div', { className: 'axis' }, ...[[480, '8'], [600, '10'], [720, 'noon'], [840, '2'], [960, '4'], [1080, 'dinner'], [1200, '8']].map(([t, text]) => {
      const s = el('span', { textContent: text, className: text === '10' || text === '4' ? 'extra' : '' });
      s.style.left = `${pct(t)}%`;
      return s;
    })), el('div', { className: 'marks' }, el('i', { className: 'lunch' }), el('i', { className: 'dinner' }), el('i', { className: 'done' }), el('i', { className: 'now' })));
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
      const when = el('span', { className: 'when' });
      root.append(name, bars, when);
      root.style.setProperty('--i', i);
      box.append(root);
      lanes.set(id, (l = { root, bars, name, when }));
    }
    const r = plan.rooms[id];
    l.root.style.setProperty('--i', i);
    l.name.setAttribute('aria-label', `${the(id)}: ${r.skipped ? 'stays packed' : r.end === null ? 'not finished today' : `ready ${clock(r.end)}`}. Do it first`);
    l.name.setAttribute('aria-pressed', state.notes.some((n) => n.text === `${the(id)} first`));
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
    const missed = day.problems.find((p) => p.kind === 'by' && p.room === id);
    if (r.skipped) l.when.textContent = 'Stays packed';
    else if (r.end === null) l.when.textContent = 'Second day';
    else if (missed) l.when.replaceChildren(clock(r.end, { bare: true }), el('em', { textContent: `, due ${at(missed.at)}` }));
    else l.when.replaceChildren(el('em', { textContent: `${readyWords(day, id)} ` }), clock(r.end, { bare: true }));
    l.when.classList.toggle('missed', !!missed);
    l.when.classList.toggle('long', r.skipped || r.end === null);
    l.end = r.end;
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
  const r = $('#time');
  r.min = FROM;
  r.max = TO;
}

function renderSheet() {
  const { fix } = day;
  $('#sheet-sum').textContent = `${HOMES[state.home].name}, ${plan.totalBoxes} boxes, ${state.crew} ${state.crew === 1 ? 'organizer' : 'organizers'}, ${state.pace} minutes a box. ${plan.finish ? `Done by ${clock(plan.finish)}.` : 'Needs a second day.'}`;
  $('#sheet-warn').hidden = !day.problems.length;
  $('#sheet-warn').replaceChildren(el('b', { textContent: 'Not kept yet' }), ...day.problems.map((p) => el('p', { textContent: p.text })), el('p', { textContent: fix ? `Kept with ${[fix.crew && `${fix.crew} organizers`, fix.lunch && `lunch at ${at(fix.lunch)}`].filter(Boolean).join(' and ')}.` : 'No bigger crew or other lunch time tried here fixes it.' }));
  $('#sheet-say').textContent = sentence(day, fix);
  $('#sheet-notes').replaceChildren(...day.notes.map((n) => el('li', {}, el('b', { textContent: n.text }), n.question ? ' Not planned yet, it needs an answer.' : n.say === n.text ? '' : ` ${n.say}.`)));
  $('#rows').replaceChildren(...runSheet(day).map((l) => {
    const who = el('td', {});
    if (l.lunch) who.append('Lunch');
    if (l.walk) who.append('Walk-through with the client');
    for (const r of l.rooms) {
      const g = el('span', { className: 'group' }, the(r.id), ' ', el('b', { textContent: r.who.join(', ') }));
      g.style.setProperty('--c', COLORS[r.id]);
      who.append(g);
    }
    if (l.spare.length) who.append(el('span', { className: 'group spare' }, l.rooms.length ? 'Flattening boxes ' : 'Waiting ', el('b', { textContent: l.spare.join(', ') })));
    if (l.quiet.length) who.append(el('span', { className: 'quiet', textContent: l.quiet.join('. ') }));
    return el('tr', {}, el('th', { scope: 'row', textContent: `${clock(l.from, { bare: true })} to ${clock(l.to, { bare: true })}` }), who, el('td', { textContent: l.ready.map(the).join(', ') }));
  }));
  $('#names').replaceChildren(...Array.from({ length: plan.most }, (_, i) => el('span', { textContent: `${i + 1}` })));

  const box = $('#boxes');
  const focus = document.activeElement?.dataset?.box;
  box.replaceChildren(...roomsIn(state.home).map((id) => {
    const n = boxesIn(state, id);
    const b = (d, label) => {
      const x = el('button', { type: 'button', textContent: d < 0 ? '−' : '+', ariaLabel: `${label} in ${inWords(id)}`, disabled: d < 0 ? n <= 1 : n >= 40, onclick: () => { endFilm(); change({ boxes: { ...state.boxes, [id]: n + d } }); } });
      x.dataset.box = id + d;
      return x;
    };
    const row = el('div', {}, el('span', { textContent: the(id) }), el('span', { className: 'step' }, b(-1, 'One box fewer'), el('output', { textContent: n }), b(1, 'One more box')));
    row.style.setProperty('--c', COLORS[id]);
    return row;
  }));
  if (focus) box.querySelector(`[data-box="${focus}"]`)?.focus({ preventScroll: true });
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
    tag.textContent = pointed ? `${the(name)} first?` : readyWords(day, name);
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
  const text = FIRST;
  const input = $('#twist');
  let i = 0;
  const type = () => {
    input.classList.add('auto');
    input.value = text.slice(0, ++i);
    film = setTimeout(i < text.length ? type : () => { film = 0; input.classList.remove('auto'); submit(text); }, i < text.length ? 55 : 500);
  };
  film = setTimeout(type, 1500);
}

/* ---------- hands ---------- */

$('#twist-form').onsubmit = (e) => {
  e.preventDefault();
  const text = $('#twist').value;
  endFilm();
  submit(text);
};
$('#twist').onfocus = endFilm;
$('#twist').oninput = () => { if (draft) { draft = null; renderAsk(); } };
for (const b of $('#ideas').children) b.onclick = () => { endFilm(); submit(b.textContent); };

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
  const { home, stuff, crew, pace, boxes, notes } = state;
  try { history.replaceState(null, '', `#${encodeURIComponent(JSON.stringify({ home, stuff, crew, pace, boxes, notes }))}`); } catch { /* fine without it */ }
}
// A link can come from anyone, so only choices are taken from it, each one checked.
// What a sentence means is always read again here.
function restore() {
  try {
    if (location.hash.length < 2 || location.hash.length > 20000) return false;
    const d = JSON.parse(decodeURIComponent(location.hash.slice(1)));
    if (!Object.hasOwn(HOMES, d.home) || !Object.hasOwn(STUFF, d.stuff)) return false;
    const num = (v, [lo, hi], or) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : or);
    const pairs = (o) => (o && typeof o === 'object' ? Object.entries(o) : []);
    const notes = (Array.isArray(d.notes) ? d.notes : []).slice(0, MOST_NOTES)
      .filter((n) => typeof n?.text === 'string')
      .map((n) => ({ text: clean(n.text), answers: Object.fromEntries(pairs(n.answers).filter(([k, v]) => k.length < 200 && ['string', 'number'].includes(typeof v) && String(v).length < 20).slice(0, 8)) }))
      .filter((n) => n.text);
    Object.assign(state, {
      home: d.home, stuff: d.stuff, notes,
      crew: num(d.crew, CREW_LIMITS, 4),
      pace: num(d.pace, PACE_LIMITS, GUESSES.minutesPerBox),
      boxes: Object.fromEntries(pairs(d.boxes).filter(([k]) => roomsIn(d.home).includes(k)).map(([k, v]) => [k, num(v, [1, 40], ROOMS[k].boxes)])),
    });
    return true;
  } catch (e) {
    // Only a garbled address may end up here. Anything else is a fault of ours.
    if (!(e instanceof SyntaxError || e instanceof URIError)) console.error(e);
    return false;
  }
}
addEventListener('hashchange', () => location.reload());

/* ---------- begin ---------- */

if (still && !opened) state.notes = [{ text: FIRST, answers: {} }];
day = think({ ...state });
day.fix = findFix(day);
plan = day.plan;
if (still) time = shown = 13 * 60 + 30; // a finished nursery, a kitchen halfway
house?.setPlan(plan);
render();
if (opened || still) say('');
renderTime();
if (!still) {
  playing = true;
  renderPlay();
  if (opened) hold = 1.4;
  else { hold = 3.4; startFilm(); }
}
wake();
