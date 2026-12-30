import test from 'node:test';
import assert from 'node:assert/strict';
import { HOMES, STUFF, ROOMS, GUESSES, makePlan, doneAt, crewFor, floorOf } from '../src/plan.js';
import { readTwist } from '../src/twist.js';

const day = (more = {}, ...texts) => {
  const state = { home: 'medium', stuff: 'some', crew: 4, twists: [], ...more };
  state.twists = texts.map((text) => ({ text, ...readTwist(text, state.home) }));
  return makePlan(state);
};
const everyDay = function* () {
  for (const home in HOMES) for (const stuff in STUFF) for (let crew = 1; crew <= 10; crew++) yield { home, stuff, crew };
};

test('every box is opened once, by no more people than there are or than fit', () => {
  for (const s of everyDay()) {
    const p = day(s);
    for (const span of p.spans) {
      const n = Object.values(span.people).reduce((a, b) => a + b, 0);
      assert.ok(n <= s.crew);
      for (const [id, k] of Object.entries(span.people)) assert.ok(k <= ROOMS[id].most);
      if (span.eating) assert.equal(n, 0);
    }
    for (const id of p.order) if (p.rooms[id].end !== null) assert.equal(doneAt(p, id, p.rooms[id].end), 1);
  }
});

test('one more organizer never makes the day longer, and never halves it', () => {
  for (const text of [[], ['Baby naps at two']]) for (const s of everyDay()) {
    if (s.crew === 10) continue;
    const a = day(s, ...text), b = day({ ...s, crew: s.crew + 1 }, ...text);
    if (a.finish === null) continue;
    assert.ok(b.finish !== null && b.finish <= a.finish + 1e-6, JSON.stringify({ s, text, a: a.finish, b: b.finish }));
    if (s.crew > 1) assert.ok(b.workEnd - b.start > (a.workEnd - a.start) / 2);
  }
});

test('the default day ends after dinner, and one more organizer brings it back before', () => {
  assert.ok(day({}, 'Baby naps at two').finish > GUESSES.dinner);
  assert.ok(day({ crew: 5 }, 'Baby naps at two').finish < GUESSES.dinner);
});

test('a nap moves the nursery to the front and keeps the rest of that floor empty', () => {
  assert.notEqual(day().order[0], 'kids');
  const p = day({ crew: 2 }, 'Baby naps at two');
  assert.equal(p.order[0], 'kids');
  assert.ok(p.rooms.kids.end <= 14 * 60);
  for (const s of p.spans) for (const id of Object.keys(s.people)) {
    if (floorOf('medium', id).name === 'upstairs') assert.ok(s.to <= 840 || s.from >= 930, `${id} during the nap`);
  }
});

test('the earliest promise goes first, and a broken promise is reported', () => {
  assert.deepEqual(day({}, 'office ready by 4', 'Baby naps at two').order.slice(0, 2), ['kids', 'office']);
  const p = day({ crew: 1 }, 'kitchen by 10am');
  assert.deepEqual(p.late, ['kitchen']);
});

test('late truck, closed room, packed room and a shorter crew', () => {
  assert.equal(day({}, 'Truck is two hours late').spans[0].from, 600);
  assert.ok(day({}, 'Kitchen floor is drying until 11').rooms.kitchen.stints[0].from >= 660);
  assert.equal(day({}, 'Leave the basement for another day').rooms.storage.stints.length, 0);
  assert.ok(day({}, 'One organizer called in sick', 'Baby naps at two').workEnd > day({}, 'Baby naps at two').workEnd);
});

test('too much for one day says so, and the suggested crew really works', () => {
  const s = { home: 'large', stuff: 'some', crew: 3, twists: [] };
  assert.equal(makePlan(s).finish, null);
  const good = (p) => p.finish !== null && p.finish <= GUESSES.dinner;
  const crew = crewFor(s, good);
  assert.ok(good(makePlan({ ...s, crew })) && !good(makePlan({ ...s, crew: crew - 1 })));
});
