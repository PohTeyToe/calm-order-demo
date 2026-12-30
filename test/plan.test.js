import test from 'node:test';
import assert from 'node:assert/strict';
import { HOMES, STUFF, ROOMS, GUESSES, doneAt, floorOf, roomsIn, clock } from '../src/plan.js';
import { think, findFix, crewBeforeDinner, runSheet, sentence } from '../src/day.js';

const settings = { home: 'medium', stuff: 'some', crew: 4, pace: GUESSES.minutesPerBox, boxes: {} };
const day = (more = {}, ...texts) => think({ ...settings, ...more, notes: texts.map((t) => (typeof t === 'string' ? { text: t, answers: {} } : t)) });
const everyHome = function* () {
  for (const home in HOMES) for (const stuff in STUFF) for (let crew = 1; crew <= 10; crew++) yield { home, stuff, crew };
};

// Written apart from check() in day.js on purpose: it walks the day minute by minute.
function broken({ plan, notes }) {
  const { home } = plan.state;
  const out = [];
  const inside = (room, m) => plan.rooms[room].stints.some((s) => s.from <= m && m < s.to);
  const effects = notes.flatMap((n) => n.effects);
  for (const e of effects) {
    if (e.kind === 'by' && doneAt(plan, e.room, e.at) < 1) out.push(`${e.room} by ${e.at}`);
    for (let m = GUESSES.start - 60; m < GUESSES.dayEnd; m++) {
      if (e.kind === 'skip' && inside(e.room, m)) out.push(`skip ${e.room}`);
      if (e.kind === 'out' && m >= e.from && m < e.to && inside(e.room, m)) out.push(`out ${e.room}`);
      if (e.kind === 'hush' && m >= e.from && m < e.to && floorOf(home, e.room).rooms.some(([r]) => inside(r, m))) out.push(`hush ${e.room}`);
      if (e.kind === 'start' && m < e.at && roomsIn(home).some((r) => inside(r, m))) out.push('start');
      if (e.kind === 'lunch' && m >= e.at && m < e.at + GUESSES.lunch && roomsIn(home).some((r) => inside(r, m))) out.push('lunch');
    }
  }
  for (const s of plan.spans) {
    const there = settingsCrew(plan.state.crew, effects, s.from);
    if (Object.values(s.people).reduce((a, b) => a + b, 0) > there) out.push('too many people');
    for (const [id, n] of Object.entries(s.people)) {
      if (n > ROOMS[id].most) out.push(`crowded ${id}`);
      if (s.who.filter((w) => w === id).length !== n) out.push(`names don’t add up in ${id}`);
    }
  }
  return [...new Set(out)];
}
const settingsCrew = (crew, effects, t) => effects.filter((e) => e.kind === 'crew' && t >= e.from).reduce((s, e) => s + e.change, crew);

const HARD = ['Baby naps at two', 'Kitchen ready by 4', 'Office by 10 am and kitchen by noon', 'Keep out of the bedroom until 2', 'We get keys at noon', 'My husband sleeps until 11',
  'Bathroom first', 'The dog is in the bedroom. Don’t go in there.', 'Bedroom ready by 3', 'Dinner party at 6', 'One organizer has to leave at two', 'Lunch at 1', 'Storage last', 'Truck is five hours late', 'Living room ready by 11 am', 'Nobody in the kitchen from 1 to 3', 'Two extra organizers join at noon'];

test('a promise is never broken without a warning', () => {
  let days = 0;
  let warned = 0;
  const look = (s, texts) => {
    const d = day(s, ...texts);
    days++;
    const wrong = broken(d);
    const about = `${JSON.stringify(s)} ${texts.join(' + ')}: ${wrong}`;
    for (const w of wrong) {
      const m = w.match(/^(\w+) by (\d+)$/);
      assert.ok(m && d.problems.some((p) => p.kind === 'by' && p.room === m[1] && p.at === +m[2]), about);
    }
    // and no false alarms either
    for (const p of d.problems) if (p.kind === 'by') assert.ok(wrong.includes(`${p.room} by ${p.at}`), about);
    warned += d.problems.length > 0;
  };
  for (const home in HOMES) for (const stuff of ['some', 'loads']) for (const crew of [1, 2, 3, 5, 8]) {
    for (let i = 0; i < HARD.length; i++) for (let j = i; j < HARD.length; j++) look({ home, stuff, crew }, i === j ? [HARD[i]] : [HARD[i], HARD[j]]);
  }
  // threes, picked by a fixed dice so a failure can be repeated
  let seed = 7;
  const roll = (n) => (seed = (seed * 48271) % 2147483647) % n;
  for (let k = 0; k < 1200; k++) look({ home: Object.keys(HOMES)[roll(3)], stuff: Object.keys(STUFF)[roll(3)], crew: 1 + roll(10), pace: 10 + 5 * roll(6) }, [HARD[roll(17)], HARD[roll(17)], HARD[roll(17)], HARD[roll(17)]].filter((t, i, a) => a.indexOf(t) === i));
  assert.ok(days > 5000 && warned > 500, `${days} days, ${warned} with a warning`);
});

test('a promise that is already kept moves nothing', () => {
  let kept = 0;
  for (const s of everyHome()) {
    const plain = day(s).plan;
    for (const room of roomsIn(s.home)) for (const at of [600, 720, 840, 960, 1080]) {
      if (plain.rooms[room].end === null || plain.rooms[room].end > at) continue;
      const p = day(s, `${ROOMS[room].name} ready by ${clock(at)}`).plan;
      assert.equal(p.finish, plain.finish);
      assert.deepEqual(p.order, plain.order);
      kept++;
    }
  }
  assert.ok(kept > 500, `${kept} tried`);
});

test('whatever is offered keeps every promise', () => {
  let offers = 0;
  for (const home in HOMES) for (const crew of [1, 2, 4, 6]) for (const a of HARD) for (const b of HARD.slice(0, 5)) {
    const d = day({ home, crew }, ...new Set([a, b]));
    const fix = findFix(d);
    if (fix) {
      offers++;
      assert.deepEqual(broken(think(fix.state)), [], `${home} ${crew} ${a} + ${b}`);
      assert.equal(think(fix.state).problems.length, 0);
    }
    const n = crewBeforeDinner(d);
    if (n) {
      const later = think({ ...d.state, crew: n });
      assert.ok(later.plan.finish <= GUESSES.dinner && !broken(later).length);
      assert.ok(crewBeforeDinner(think({ ...d.state, crew: n - 1 })) === (n - 1 === crew ? n : crewBeforeDinner(think({ ...d.state, crew: n - 1 }))));
    }
  }
  assert.ok(offers > 50, `${offers} offers`);
});

test('one more organizer never makes the day longer, and never halves it', () => {
  for (const s of everyHome()) {
    if (s.crew === 10) continue;
    const a = day(s).plan;
    const b = day({ ...s, crew: s.crew + 1 }).plan;
    if (a.finish === null) continue;
    assert.ok(b.finish !== null && b.finish <= a.finish, JSON.stringify([s, a.finish, b.finish]));
    if (s.crew > 1) assert.ok(b.workEnd - b.start > (a.workEnd - a.start) / 2);
  }
});

test('times add up: every box is opened, and every shown time is a five-minute mark', () => {
  for (const s of everyHome()) {
    const { plan } = day(s, 'Baby naps at two');
    for (const id of plan.order) {
      const { end } = plan.rooms[id];
      if (end !== null) assert.ok(end % 5 === 0 && doneAt(plan, id, end) === 1);
    }
  }
});

test('the opening: a nap moves the nursery up, and one more organizer brings back dinner', () => {
  assert.notEqual(day().plan.order[0], 'kids');
  const d = day({}, 'Baby naps at two');
  assert.equal(d.plan.order[0], 'kids');
  assert.equal(d.problems.length, 0);
  assert.ok(d.plan.finish > GUESSES.dinner);
  assert.equal(crewBeforeDinner(d), 5);
});

test('the run sheet covers the whole day and everyone in it', () => {
  for (const s of everyHome()) {
    const d = day(s, 'Baby naps at two', 'One organizer has to leave at two');
    const lines = runSheet(d);
    lines.forEach((l, i) => { if (i) assert.equal(l.from, lines[i - 1].to); });
    for (const l of lines) if (!l.lunch && !l.walk) assert.equal(l.rooms.flatMap((r) => r.who).length + l.spare.length, d.plan.crewAt(l.from));
    assert.ok(sentence(d, findFix(d)).length > 20);
  }
});
