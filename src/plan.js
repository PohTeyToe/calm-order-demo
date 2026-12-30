// The planning rules. No drawing and no reading of sentences in here, and no hidden numbers:
// everything guessed is listed in GUESSES or ROOMS and can be changed on the page.

export const GUESSES = {
  start: 8 * 60,
  minutesPerBox: 25, // one organizer, one box, opened, sorted and put away
  lunch: 30,
  walkThrough: 15,
  napLength: 90,
  dayEnd: 21 * 60,
  dinner: 18 * 60,
};

// Working in the same room, each extra person helps a bit less than the last.
const TOGETHER = [0, 1, 1.85, 2.5, 2.9];

// boxes: a guess for an average household. easy: how many work there without
// bumping elbows. most: how many fit at all.
export const ROOMS = {
  kitchen: { name: 'Kitchen', boxes: 22, easy: 2, most: 4, ready: 'Kitchen works' },
  bath: { name: 'Bathroom', boxes: 5, easy: 1, most: 2, ready: 'Towels out' },
  bedroom: { name: 'Bedroom', boxes: 14, easy: 2, most: 3, ready: 'Bed’s made' },
  kids: { name: 'Nursery', boxes: 10, easy: 2, most: 3, ready: 'Crib’s made' },
  living: { name: 'Living room', boxes: 14, easy: 2, most: 4, ready: 'Feet up' },
  dining: { name: 'Dining room', boxes: 9, easy: 2, most: 3, ready: 'Table’s set' },
  office: { name: 'Office', boxes: 9, easy: 2, most: 3, ready: 'Desk’s ready' },
  laundry: { name: 'Laundry', boxes: 5, easy: 1, most: 2, ready: 'First load in' },
  guest: { name: 'Guest room', boxes: 7, easy: 2, most: 3, ready: 'Spare bed’s made' },
  storage: { name: 'Storage', boxes: 14, easy: 2, most: 4, ready: 'Skis hung up' },
};

const USUAL_ORDER = ['kitchen', 'bath', 'bedroom', 'kids', 'living', 'dining', 'office', 'laundry', 'guest', 'storage'];

// Floors from the top down; each room with its width in the drawing.
export const HOMES = {
  small: {
    name: 'Townhouse',
    floors: [
      { name: 'upstairs', rooms: [['bedroom', 4], ['bath', 2.4], ['kids', 3.6]] },
      { name: 'the main floor', rooms: [['kitchen', 5.2], ['living', 4.8]] },
    ],
  },
  medium: {
    name: 'Family house',
    floors: [
      { name: 'upstairs', rooms: [['bedroom', 4.2], ['bath', 2.5], ['kids', 3.8]] },
      { name: 'the main floor', rooms: [['kitchen', 5.3], ['living', 5.2]] },
      { name: 'the basement', rooms: [['office', 4.6], ['storage', 5.9]] },
    ],
  },
  large: {
    name: 'Big house',
    floors: [
      { name: 'the attic', rooms: [['guest', 5]], attic: true },
      { name: 'upstairs', rooms: [['bedroom', 5.2], ['bath', 3], ['kids', 4.6]] },
      { name: 'the main floor', rooms: [['kitchen', 5], ['dining', 3.6], ['living', 4.2]] },
      { name: 'the basement', rooms: [['office', 4.2], ['laundry', 3], ['storage', 5.6]] },
    ],
  },
};

export const STUFF = {
  light: { name: 'Not much', times: 0.7 },
  some: { name: 'Average', times: 1 },
  loads: { name: 'Loads', times: 1.4 },
};

export const roomsIn = (home) =>
  USUAL_ORDER.filter((id) => HOMES[home].floors.some((f) => f.rooms.some(([r]) => r === id)));

export const floorOf = (home, room) => HOMES[home].floors.find((f) => f.rooms.some(([r]) => r === room));

export function boxesIn(state, room) {
  return state.boxes?.[room] ?? Math.max(1, Math.round(ROOMS[room].boxes * STUFF[state.stuff].times));
}

// What a sentence can ask of the day (see twist.js):
//   by     room, at        ready by a time
//   out    room, from, to  nobody goes in
//   hush   room, from, to  someone sleeps there: nobody on that floor
//   skip   room            nobody goes in all day, it stays packed
//   first  room / last  room
//   start  at              the crew can't begin earlier
//   crew   change, from    people join or leave
//   lunch  at
//   note                   nothing to plan, just worth writing down

// The one place where times are rounded: a room is finished on the next five-minute
// mark, and people move on then. Everything shown is an exact number from here.
const mark = (t) => Math.ceil(t / 5 - 1e-9) * 5;

const closed = (home, e, room, from, to) =>
  (e.kind === 'out' || e.kind === 'hush') && from < e.to && to > e.from &&
  (e.room === room || (e.kind === 'hush' && floorOf(home, e.room) === floorOf(home, room)));

const crewNow = (crew, effects, t) => Math.max(0, crew + effects.filter((e) => e.kind === 'crew' && t >= e.from).reduce((s, e) => s + e.change, 0));

// `push` says how hard to push a promised room: 0 leaves it in its usual place,
// 1 moves it up, 2 also fills it with as many people as fit.
function schedule(state, effects, push, crowdFirst) {
  const pace = state.pace ?? GUESSES.minutesPerBox;
  const all = roomsIn(state.home);
  const of = (kind, room) => effects.filter((e) => e.kind === kind && (!room || e.room === room));

  const deadline = (room) => {
    let at = Math.min(...of('by', room).map((e) => e.at));
    // If the room is closed when it's due, it has to be done before it closes.
    for (const e of effects) if (closed(state.home, e, room, at - 1, at)) at = Math.min(at, Math.max(e.from, GUESSES.start));
    return at;
  };
  const rank = new Map(all.map((room, i) => {
    const first = effects.findLastIndex((e) => e.kind === 'first' && e.room === room);
    if (first >= 0) return [room, -2e6 - first];
    if (push[room]) return [room, -1e6 + deadline(room)];
    if (of('last', room).length) return [room, 1e6 + i];
    return [room, i];
  }));
  const order = [...all].sort((a, b) => rank.get(a) - rank.get(b));

  const start = Math.max(GUESSES.start, ...of('start').map((e) => e.at));
  const lunchAt = of('lunch').at(-1)?.at ?? Math.max(12 * 60, start + 60);
  const lunch = [lunchAt, lunchAt + GUESSES.lunch];

  const rooms = {};
  for (const id of order) {
    const boxes = boxesIn(state, id);
    rooms[id] = {
      id, boxes, left: boxes * pace, stints: [], end: null,
      skipped: of('skip', id).length > 0,
      crowd: push[id] === 2 || (crowdFirst && of('first', id).length > 0),
    };
  }

  const edges = [...lunch, GUESSES.dayEnd, ...effects.flatMap((e) => [e.from, e.to])].filter((t) => t > start);
  const spans = [];
  let t = start;
  while (t < GUESSES.dayEnd) {
    const open = order.map((id) => rooms[id]).filter((r) => !r.skipped && r.end === null);
    if (!open.length) break;
    const people = {};
    const eating = t >= lunch[0] && t < lunch[1];
    if (!eating) {
      let spare = crewNow(state.crew, effects, t);
      const here = open.filter((r) => !effects.some((e) => closed(state.home, e, r.id, t, t + 1)));
      const seat = (r, upTo) => {
        const n = Math.min(spare, upTo - (people[r.id] ?? 0));
        if (n > 0) {
          people[r.id] = (people[r.id] ?? 0) + n;
          spare -= n;
        }
      };
      here.filter((r) => r.crowd).forEach((r) => seat(r, ROOMS[r.id].most));
      here.forEach((r) => seat(r, ROOMS[r.id].easy));
      here.forEach((r) => seat(r, ROOMS[r.id].most));
    }
    const nextEdge = Math.min(...edges.filter((e) => e > t));
    const to = Math.min(nextEdge, ...Object.entries(people).map(([id, n]) => mark(t + rooms[id].left / TOGETHER[n])));
    for (const [id, n] of Object.entries(people)) {
      const r = rooms[id];
      const total = r.boxes * pace;
      const before = 1 - r.left / total;
      r.left = Math.max(0, r.left - (to - t) * TOGETHER[n]);
      if (r.left < 1e-6) r.left = 0;
      r.stints.push({ from: t, to, people: n, before, after: 1 - r.left / total });
      if (r.left === 0) r.end = to;
    }
    spans.push({ from: t, to, people, eating });
    t = to;
  }

  const working = order.filter((id) => !rooms[id].skipped);
  const unfinished = working.filter((id) => rooms[id].end === null);
  const workEnd = Math.max(start, ...working.map((id) => rooms[id].end ?? GUESSES.dayEnd));
  return {
    state, effects, order, rooms, spans, start, lunch, unfinished, workEnd, push,
    // null means it needs a second day at this pace and crew
    finish: unfinished.length ? null : workEnd + GUESSES.walkThrough,
    totalBoxes: working.reduce((s, id) => s + rooms[id].boxes, 0),
  };
}

// How a finished plan does on its promises. Smaller is better, compared left to right.
function score(plan) {
  let missed = 0;
  let late = 0;
  for (const e of plan.effects) {
    if (e.kind !== 'by') continue;
    const over = (plan.rooms[e.room].end ?? 2000) - e.at;
    if (over > 0) (missed++, (late += over));
  }
  return [missed, late, plan.unfinished.length, plan.workEnd];
}
const better = (a, b) => {
  const i = a.findIndex((v, k) => v !== b[k]);
  return i >= 0 && a[i] < b[i];
};

// Plans the day. The usual order stands unless it would miss a promise. Only then
// are promised rooms moved, and the way that keeps the most promises wins.
export function makePlan(state, effects = []) {
  const usual = schedule(state, effects, {}, true);
  let best = usual;
  let bestScore = score(usual);
  if (bestScore[0] > 0) {
    const attempt = (push, crowdFirst) => {
      const p = schedule(state, effects, push, crowdFirst);
      const s = score(p);
      if (better(s, bestScore)) [best, bestScore] = [p, s];
      return p;
    };
    const due = [...new Set(effects.filter((e) => e.kind === 'by' && !usual.rooms[e.room].skipped).map((e) => e.room))];
    for (const crowdFirst of effects.some((e) => e.kind === 'first') ? [true, false] : [true]) {
      if (due.length <= 3) {
        for (let n = 0; n < 3 ** due.length; n++) attempt(Object.fromEntries(due.map((r, i) => [r, Math.floor(n / 3 ** i) % 3])), crowdFirst);
      } else {
        // Many promises: push the ones that are late a little harder each round.
        const push = Object.fromEntries(due.map((r) => [r, 0]));
        for (let round = 0; round <= due.length * 2; round++) {
          const p = attempt({ ...push }, crowdFirst);
          const late = effects.filter((e) => e.kind === 'by' && push[e.room] < 2 && (p.rooms[e.room].end ?? 2000) > e.at);
          if (!late.length) break;
          push[late.sort((a, b) => a.at - b.at)[0].room]++;
        }
        for (const v of [1, 2]) attempt(Object.fromEntries(due.map((r) => [r, v])), crowdFirst);
      }
    }
  }
  return withPeople(best);
}

// Gives every organizer a number and a place. People stay in a room as long as it needs them.
function withPeople(plan) {
  const { state, effects, spans } = plan;
  const crewAt = (t) => crewNow(state.crew, effects, t);
  const most = Math.max(crewAt(plan.start), ...spans.map((s) => crewAt(s.from)));
  let last = Array(most).fill(null);
  for (const s of spans) {
    const here = crewAt(s.from);
    const need = { ...s.people };
    const who = Array.from({ length: most }, (_, i) => {
      if (i >= here) return 'away';
      if (need[last[i]] > 0) return (need[last[i]]--, last[i]);
      return null;
    });
    const open = Object.entries(need).flatMap(([id, n]) => Array(n).fill(id));
    who.forEach((w, i) => { if (w === null && open.length) who[i] = open.shift(); });
    s.who = who;
    if (!s.eating) last = who;
  }
  return Object.assign(plan, { crewAt, most });
}

// How much of a room is done at a time, 0 to 1.
export function doneAt(plan, room, t) {
  let done = 0;
  for (const s of plan.rooms[room].stints) {
    if (t >= s.to) done = s.after;
    else if (t > s.from) return s.before + ((t - s.from) / (s.to - s.from)) * (s.after - s.before);
    else break;
  }
  return done;
}

export function clock(min, { bare = false } = {}) {
  const h = Math.floor(min / 60);
  const text = `${h % 12 || 12}:${String(min % 60).padStart(2, '0')}`;
  return bare ? text : `${text} ${h % 24 < 12 ? 'am' : 'pm'}`;
}
