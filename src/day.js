// Puts the pieces together. The page keeps only what a person chose: the settings,
// their sentences and their answers. Everything else is worked out here, from
// scratch, for the home as it is now.
import { ROOMS, GUESSES, makePlan, floorOf } from './plan.js';
import { readNote, the, at, where } from './twist.js';

export function think(state) {
  const notes = state.notes.map((n) => ({ text: n.text, ...readNote(n, state.home) }));
  const effects = notes.flatMap((n, note) => n.effects.map((e) => ({ ...e, note })));
  const plan = makePlan(state, effects);
  return { state, notes, plan, problems: check(plan, notes) };
}

// Goes over the finished plan once more, sentence by sentence, without trusting
// how it was made. Whatever isn't kept comes back in plain words.
export function check(plan, notes) {
  const problems = [];
  const { rooms, effects } = plan;
  const quote = (i) => `“${notes[i].text}”`;
  const startOf = (id) => rooms[id].stints[0]?.from ?? Infinity;
  const add = (e, text) => problems.some((p) => p.text === text) || problems.push({ note: e.note, kind: e.kind, room: e.room, at: e.at, text });
  const packedBy = (room) => effects.find((e) => e.kind === 'skip' && e.room === room);
  for (const e of effects) {
    const r = e.room && rooms[e.room];
    const Name = e.room && ROOMS[e.room].name;
    if (e.kind === 'by' && (r.end === null || r.end > e.at)) {
      const packed = packedBy(e.room);
      if (packed) add(e, `${Name} can’t be ready by ${at(e.at)}. ${quote(packed.note)} keeps everyone out.`);
      else if (r.end === null) add(e, `${Name} won’t be ready today, and you need it by ${at(e.at)}.`);
      else add(e, `${Name} is ready at ${at(r.end)}, not by ${at(e.at)}.`);
    }
    if (e.kind === 'first') {
      const ahead = plan.order.find((id) => startOf(id) < startOf(e.room) && !effects.some((x) => x.kind === 'first' && x.room === id));
      if (packedBy(e.room)) add(e, `${Name} can’t go first. ${quote(packedBy(e.room).note)} keeps everyone out.`);
      else if (ahead) add(e, `${Name} can’t go first. The crew can’t get in there yet, so ${the(ahead)} starts before it.`);
    }
    if (e.kind === 'last' && (plan.push[e.room] || effects.some((x) => x.kind === 'first' && x.room === e.room))) add(e, `${Name} can’t wait until last. Another note needs it sooner.`);
    if (e.kind === 'skip' && r.stints.length) add(e, `Someone goes into ${the(e.room)}.`);
    if (e.kind === 'out' || e.kind === 'hush') {
      for (const id of plan.order) {
        if (id !== e.room && (e.kind === 'out' || floorOf(plan.state.home, id) !== floorOf(plan.state.home, e.room))) continue;
        if (rooms[id].stints.some((s) => s.from < e.to && s.to > e.from)) add(e, `Someone is in ${the(id)} when nobody should be.`);
      }
    }
    if (e.kind === 'start') {
      if (plan.spans.some((s) => s.from < e.at)) add(e, `The crew starts before ${at(e.at)}.`);
      if (e.at >= GUESSES.dayEnd) add(e, 'The truck comes too late to unpack today.');
    }
    if (e.kind === 'lunch' && plan.lunch[0] !== e.at) add(e, `There are two lunch times. The plan uses ${at(plan.lunch[0])}.`);
    if (e.kind === 'crew' && plan.spans.some((s) => plan.crewAt(s.from) === 0)) add(e, 'That leaves nobody to unpack.');
  }
  // What stops the whole day comes before what stops one room.
  const whole = (p) => (p.kind === 'start' || p.kind === 'crew' ? 0 : 1);
  return problems.sort((a, b) => whole(a) - whole(b));
}

const LUNCHES = [11, 11.5, 12.5, 13, 13.5, 14, 14.5].map((h) => h * 60);
export const withLunch = (state, t) => ({
  ...state,
  notes: [...state.notes.filter((n) => !readNote(n, state.home).effects.some((e) => e.kind === 'lunch')), { text: `Lunch at ${at(t)}`, answers: {} }],
});

// The smallest change that keeps every single promise: people first, then lunch, then both.
export function findFix(day) {
  if (!day.problems.length) return null;
  const { state } = day;
  const good = (s) => !think(s).problems.length;
  const crews = [];
  for (let c = state.crew + 1; c <= 10; c++) crews.push(c);
  for (const crew of crews) if (good({ ...state, crew })) return { crew, state: { ...state, crew } };
  const lunches = LUNCHES.filter((t) => t >= day.plan.start + 60).sort((a, b) => Math.abs(a - day.plan.lunch[0]) - Math.abs(b - day.plan.lunch[0]));
  for (const lunch of lunches) if (good(withLunch(state, lunch))) return { lunch, state: withLunch(state, lunch) };
  for (const crew of crews) for (const lunch of lunches) {
    const s = { ...withLunch(state, lunch), crew };
    if (good(s)) return { crew, lunch, state: s };
  }
  return null;
}

// The smallest crew that ends the day before dinner with every promise kept.
export function crewBeforeDinner(day) {
  const good = (d) => !d.problems.length && d.plan.finish !== null && d.plan.finish <= GUESSES.dinner;
  if (day.problems.length || good(day)) return null;
  for (let crew = day.state.crew + 1; crew <= 10; crew++) if (good(think({ ...day.state, crew }))) return crew;
  return null;
}

// "Crib's made" is wrong for a ten-year-old.
export const readyWords = (day, room) =>
  room === 'kids' && day.notes.some((n) => /\b(kids?|children|school|son|daughter|teen\w*)\b/i.test(n.text)) && !day.notes.some((n) => /\b(baby|crib|toddler|newborn|infant)\b/i.test(n.text))
    ? 'Toys out'
    : ROOMS[room].ready;

// The day as a run sheet: one line per stretch where nobody moves.
export function runSheet(day) {
  const { plan } = day;
  const lines = [];
  for (const s of plan.spans) {
    const rooms = plan.order.filter((id) => s.people[id]).map((id) => ({ id, who: s.who.flatMap((w, i) => (w === id ? [i + 1] : [])) }));
    const spare = s.eating ? [] : s.who.flatMap((w, i) => (w === null ? [i + 1] : []));
    const quiet = [...new Set(plan.effects.filter((e) => e.kind === 'hush' && s.from < e.to && s.to > e.from).map((e) => `Quiet ${where(plan.state.home, e.room)}`)),
      ...new Set(plan.effects.filter((e) => e.kind === 'out' && s.from < e.to && s.to > e.from).map((e) => `Nobody in ${the(e.room)}`))];
    const line = { from: s.from, to: s.to, lunch: s.eating, rooms, spare, quiet, ready: plan.order.filter((id) => plan.rooms[id].end === s.to) };
    const last = lines.at(-1);
    const same = (l) => JSON.stringify([l.lunch, l.rooms, l.spare, l.quiet]);
    if (last && !last.ready.length && same(last) === same(line)) (last.to = line.to, last.ready = line.ready);
    else lines.push(line);
  }
  if (plan.finish) lines.push({ from: plan.workEnd, to: plan.finish, walk: true, rooms: [], spare: [], quiet: [], ready: [] });
  return lines;
}

// One thing to say out loud to the client. Every time in it comes from the plan.
export function sentence(day, fix) {
  const { plan, problems } = day;
  const list = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);
  if (problems.length) {
    const p = problems[0];
    const r = p.room && plan.rooms[p.room];
    if (p.kind === 'by' && !effectSkips(plan, p.room)) {
      const Name = `${the(p.room)[0].toUpperCase()}${the(p.room).slice(1)}`;
      const lands = r.end ? `will be ready at ${at(r.end)}, not by ${at(p.at)}` : 'won’t be ready today';
      return `“${Name} ${lands}. ${fix ? `We can still make it if we ${wayOut(fix)}.` : r.end ? 'Can that wait until then?' : 'Can that wait for a second day?'}”`;
    }
    return `“Before we plan the day, there’s one thing to sort out. ${p.text}”`;
  }
  const due = plan.effects.filter((e) => e.kind === 'by').sort((a, b) => a.at - b.at).map((e) => e.room);
  const tell = [...new Set([...due, 'kitchen', 'bedroom'])].filter((id) => plan.rooms[id].end !== null).slice(0, 3).sort((a, b) => plan.rooms[a].end - plan.rooms[b].end);
  const parts = tell.map((id, i) => `${the(id)}${i ? '' : ' will be ready'} by ${at(plan.rooms[id].end)}`);
  const first = parts.length ? `${list(parts)[0].toUpperCase()}${list(parts).slice(1)}` : 'We’ll make a start today';
  return plan.finish
    ? `“${first}, and we’ll walk through the whole house with you at ${at(plan.workEnd)}.”`
    : `“${first}. We’ll come back for ${list(plan.unfinished.map(the))}.”`;
}
const effectSkips = (plan, room) => plan.effects.some((e) => e.kind === 'skip' && e.room === room);
export const wayOut = (fix) => [fix.crew && `bring ${fix.crew} organizers`, fix.lunch && `have lunch at ${at(fix.lunch)}`].filter(Boolean).join(' and ');
