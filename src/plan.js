// The planning rules. No drawing in here, and no hidden numbers:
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

// Effects a twist can have (see twist.js):
//   first  room            goes to the front of the line
//   by     room, at        ready by a time; earliest promise goes first
//   last   room            goes to the back
//   skip   room            stays packed
//   out    room, from, to  nobody works in it for a while
//   hush   room, from, to  someone sleeps there: the whole floor waits
//   start  at              the day starts then
//   crew   change, from    people join or leave
//   lunch  at
//   note                   nothing to plan, just worth writing down
const effectsOf = (state) => (state.twists ?? []).flatMap((t) => t.effects);

export function orderRooms(state) {
  const fx = effectsOf(state);
  const rank = (room, i) => {
    const first = fx.findLastIndex((e) => e.kind === 'first' && e.room === room);
    if (first >= 0) return -2e6 - first;
    const by = fx.filter((e) => e.kind === 'by' && e.room === room).map((e) => e.at);
    if (by.length) return -1e6 + Math.min(...by);
    if (fx.some((e) => e.kind === 'last' && e.room === room)) return 1e6 + i;
    return i;
  };
  const ranks = new Map(roomsIn(state.home).map((r, i) => [r, rank(r, i)]));
  return [...ranks.keys()].sort((a, b) => ranks.get(a) - ranks.get(b));
}

export function makePlan(state) {
  const fx = effectsOf(state);
  const pace = state.pace ?? GUESSES.minutesPerBox;
  const order = orderRooms(state);
  const start = Math.max(GUESSES.start, ...fx.filter((e) => e.kind === 'start').map((e) => e.at));
  const lunchAt = Math.max(fx.findLast((e) => e.kind === 'lunch')?.at ?? 12 * 60, start + 60);
  const lunch = [lunchAt, lunchAt + GUESSES.lunch];

  const rooms = {};
  for (const id of order) {
    const by = fx.filter((e) => e.kind === 'by' && e.room === id).map((e) => e.at);
    rooms[id] = {
      id,
      boxes: boxesIn(state, id),
      skipped: fx.some((e) => e.kind === 'skip' && e.room === id),
      urgent: by.length > 0 || fx.some((e) => e.kind === 'first' && e.room === id),
      by: by.length ? Math.min(...by) : null,
      stints: [],
      end: null,
    };
    rooms[id].left = rooms[id].boxes * pace;
  }

  const waits = fx.filter((e) => e.kind === 'out' || e.kind === 'hush');
  const waiting = (id, t) =>
    waits.some((e) => {
      if (t < e.from || t >= e.to) return false;
      if (e.kind === 'out') return e.room === id;
      // Someone is asleep. If their own room isn't ready yet, finish that first.
      if (e.room === id) return !e.napping;
      return floorOf(state.home, id) === floorOf(state.home, e.room);
    });

  const crewAt = (t) =>
    Math.max(0, state.crew + fx.filter((e) => e.kind === 'crew' && t >= (e.from ?? 0)).reduce((s, e) => s + e.change, 0));

  const edges = [...lunch, GUESSES.dayEnd, ...waits.flatMap((e) => [e.from, e.to]), ...fx.filter((e) => e.kind === 'crew' && e.from).map((e) => e.from)];

  const spans = [];
  let t = start;
  while (t < GUESSES.dayEnd) {
    const open = order.map((id) => rooms[id]).filter((r) => !r.skipped && r.end === null);
    if (!open.length) break;
    const nextEdge = Math.min(...edges.filter((e) => e > t + 1e-6));
    const people = {};
    if (t < lunch[0] || t >= lunch[1]) {
      let spare = crewAt(t);
      const here = open.filter((r) => !waiting(r.id, t));
      const seat = (r, upTo) => {
        const n = Math.min(spare, upTo - (people[r.id] ?? 0));
        if (n > 0) {
          people[r.id] = (people[r.id] ?? 0) + n;
          spare -= n;
        }
      };
      here.filter((r) => r.urgent).forEach((r) => seat(r, ROOMS[r.id].most));
      here.forEach((r) => seat(r, ROOMS[r.id].easy));
      here.forEach((r) => seat(r, ROOMS[r.id].most));
    }
    let to = nextEdge;
    for (const [id, n] of Object.entries(people)) to = Math.min(to, t + rooms[id].left / TOGETHER[n]);
    for (const [id, n] of Object.entries(people)) {
      const r = rooms[id];
      const total = r.boxes * pace;
      const before = 1 - r.left / total;
      r.left = Math.max(0, r.left - (to - t) * TOGETHER[n]);
      if (r.left < 1e-6) r.left = 0;
      r.stints.push({ from: t, to, people: n, before, after: 1 - r.left / total });
      if (r.left === 0) r.end = to;
    }
    spans.push({ from: t, to, people, eating: t >= lunch[0] && t < lunch[1] });
    t = to;
  }

  const working = order.filter((id) => !rooms[id].skipped);
  const unfinished = working.filter((id) => rooms[id].end === null);
  const workEnd = Math.max(start, ...working.map((id) => rooms[id].end ?? GUESSES.dayEnd));
  return {
    state,
    order,
    rooms,
    spans,
    start,
    lunch,
    unfinished,
    workEnd,
    // null means it needs a second day at this pace and crew
    finish: unfinished.length ? null : workEnd + GUESSES.walkThrough,
    late: order.filter((id) => rooms[id].by !== null && (rooms[id].end === null || rooms[id].end > rooms[id].by)),
    totalBoxes: working.reduce((s, id) => s + rooms[id].boxes, 0),
  };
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

// The smallest bigger crew for which `good(plan)` holds, or null.
export function crewFor(state, good, upTo = 10) {
  for (let crew = state.crew + 1; crew <= upTo; crew++) if (good(makePlan({ ...state, crew }))) return crew;
  return null;
}

export function clock(min, { short = false, bare = false } = {}) {
  const m = Math.round(min / 5) * 5;
  const h = Math.floor(m / 60);
  const mm = m % 60;
  const h12 = h % 12 || 12;
  const text = mm || !short ? `${h12}:${String(mm).padStart(2, '0')}` : `${h12}`;
  return short || bare ? text : `${text} ${h % 24 < 12 ? 'am' : 'pm'}`;
}
