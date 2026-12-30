// Reads one plain sentence about the day. Ordinary code, no AI: it looks for
// a room, a time and something to do. Whatever is missing, it asks for.
//
// readTwist(text, home) returns one of
//   { effects, say }                          understood
//   { ask, question, choices, note }          needs an answer; answer(choice) gives the next result

import { ROOMS, roomsIn, floorOf, GUESSES, clock } from './plan.js';

// Words that name a room outright.
const NAMED = {
  kitchen: /\b(kitchen|pantry|fridge|stove|cupboards?)\b/,
  bath: /\b(bath ?rooms?|showers?|bath(?!e)|ensuite|toilet|washroom|powder room)\b/,
  guest: /\b(guest (bed ?)?rooms?|spare (bed ?)?room|guest bed|spare bed)\b/,
  kids: /\b(nursery|cribs?|cots?|play ?room|(kid|child|children|baby|toddler|son|daughter|boy|girl)s?['’]?s? (bed ?)?rooms?)\b/,
  bedroom: /\b((main|master|primary|our|my|their|the) bed ?rooms?|bed ?rooms?|(our|my|their) (own )?(bed|room)|walk-?in|closets?|wardrobe)\b/,
  living: /\b((living|family|sitting|tv) ?room|lounge|sofa|couch|den)\b/,
  dining: /\b(dining ?(room|table)?)\b/,
  office: /\b((home )?office|study|desk)\b/,
  laundry: /\b(laundry|washer|dryer|washing machine)\b/,
  storage: /\b(storage( room)?|basement|garage|cellar)\b/,
};

// Words that only hint at a room. Used when nothing is named.
const HINTS = {
  kids: /\b(baby|babies|toddler|newborn|infant|twins|little one|kids?|children|son|daughter|school|daycare)\b/,
  kitchen: /\b(coffee|cook(s|ing)?|dinner|supper|breakfast|baking)\b/,
  office: /\b(work(s|ing)? from home|zoom|(video|work|conference) call|on a call|a call|client call|teams call|meeting|laptop)\b/,
  bedroom: /\b(night shifts?|nightshift)\b/,
  bath: /\b(shower)\b/,
};

const ELSEWHERE = /\b(gym|sauna|workshop|shed|attic|library|wine (cellar|room)|theat(re|er)|sun ?room|mud ?room|craft room|sewing room|music room|deck|patio|yard|hallway|entry(way)?)\b/;
const ADULT = /\b(husband|wife|partner|i|we|dad|mom|mum|grand(ma|pa|mother|father)|he|she|roommate)\b/;
const PETS = /\b(dogs?|cats?|pupp(y|ies)|kittens?|pets?|parrot|rabbit|bunny)\b/;
const VISIT = /\b(arriv\w*|com(e|es|ing)|lands?|visit\w*|gets? (here|in|home|back)|home|over|staying|back|shows? up|pick(ed)? up|drop(s|ped)? off|due)\b/;

const NUMBERS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };

function tidy(text) {
  return ` ${text} `
    .toLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/\b([ap])\.\s?m\b\.?/g, '$1m')
    .replace(/(\d)\s?o'?clock/g, '$1')
    .replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/g, (w) => NUMBERS[w])
    .replace(/\s?o'?clock\b/g, '')
    .replace(/\bhalf past (\d{1,2})\b/g, '$1:30')
    .replace(/\bquarter past (\d{1,2})\b/g, '$1:15')
    .replace(/\bquarter to (\d{1,2})\b/g, (_, h) => `${h === '1' ? 12 : h - 1}:45`)
    .replace(/\b(\d{1,2}) (thirty|fifteen|forty-?five)\b/g, (_, h, m) => `${h}:${{ thirty: 30, fifteen: 15 }[m] ?? 45}`)
    .replace(/\b(\d{1,2})[.h](\d{2})\b/g, '$1:$2')
    .replace(/\bmidday\b/g, 'noon')
    .replace(/\b(?:from )?(noon|\d{1,2}(?::\d{2})?) ?(am|pm)? ?(?:-|–|to) ?(noon|\d{1,2}(?::\d{2})?) ?(am|pm)?\b/g, (_, a, x = '', b, y = '') => `from ${a}${x} to ${b}${y}`)
    .replace(/\s+/g, ' ')
    .trim();
}

// Every clock time in the sentence. A bare 1 to 7 is afternoon and 10 to 12 is
// before lunch on a move-in day; a bare 8 or 9 could be either, so it's marked unsure.
export function timesIn(s) {
  const out = [];
  const re = /\b(at|by|before|until|till|til|from|to|after|around|between|and|is|-)?\s*(?:about |around )?(?:(\d{1,2})(?::(\d{2}))?\s?(am|pm)?\b|(noon)\b|((?:dinner|supper)(?: ?time)?)\b|(bed ?time)\b)/g;
  for (const m of s.matchAll(re)) {
    const [whole, lead = '', h, mm, half, noon, dinner, bed] = m;
    const rest = s.slice(m.index + whole.length);
    if (h) {
      const hour = +h;
      if (hour > 23 || (mm && +mm > 59)) continue;
      // "4 kids", "2 hours", "90 minutes" and "8 people" aren't times
      const plain = !mm && !half;
      if (plain && !/^(at|by|before|until|till|til|from|to|after|around|between|is|-)$/.test(lead) && !(lead === 'and' && out.length)) continue;
      if (plain && /^(st|nd|rd|th|%|\s?(hours?|hrs?|h\b|min|mins|minutes|boxes|box|people|persons?|guests|kids|children|organi[sz]ers?|days?|weeks?|months?|years?|of|bed|dogs?|cats?|movers))/.test(rest)) continue;
      let hr = hour;
      let unsure = false;
      if (half === 'pm') hr = (hour % 12) + 12;
      else if (half === 'am') hr = hour % 12;
      else if (hour >= 1 && hour <= 7) hr = hour + 12;
      else if (hour === 8 || hour === 9) {
        if (/\b(tonight|night|evening)\b/.test(rest)) hr = hour + 12;
        else if (!/\bmorning\b/.test(rest)) unsure = true;
      }
      out.push({ at: hr * 60 + +(mm ?? 0), lead, unsure, index: m.index, length: whole.length });
    } else if (noon) out.push({ at: 720, lead, index: m.index, length: whole.length });
    else if (dinner && /^(by|before|until|till|til|after|around)$/.test(lead)) out.push({ at: GUESSES.dinner, lead, index: m.index, length: whole.length });
    else if (bed && /^(by|before)$/.test(lead)) out.push({ at: 19 * 60 + 30, lead, index: m.index, length: whole.length });
  }
  return out;
}

const roomsNamed = (s) => {
  let rest = s;
  const found = [];
  for (const [id, re] of Object.entries(NAMED)) {
    const m = rest.match(re);
    if (!m) continue;
    found.push([id, s.indexOf(m[0])]);
    rest = rest.replace(new RegExp(re.source, 'g'), ' ');
  }
  return found.sort((a, b) => a[1] - b[1]).map(([id]) => id);
};
const roomsHinted = (s) => Object.keys(HINTS).filter((id) => HINTS[id].test(s));

const at = (t) => (t === 720 ? 'noon' : clock(t, { short: true }));
const label = (r) => ROOMS[r].name;
const lower = (r) => (r === 'storage' ? 'the storage room' : `the ${ROOMS[r].name.toLowerCase()}`);
const onFloor = (home, r) => floorOf(home, r).name.replace(/^the main/, 'on the main').replace(/^the/, 'in the');
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const list = (rs) => cap(rs.map((x) => lower(x).slice(4)).join(' and '));

const make = {
  by: (rs, t) => ({ effects: rs.map((room) => ({ kind: 'by', room, at: t })), say: `${list(rs)} ready by ${at(t)}` }),
  first: (rs) => ({ effects: [...rs].reverse().map((room) => ({ kind: 'first', room })), say: `${list(rs)} first` }),
  last: (rs) => ({ effects: rs.map((room) => ({ kind: 'last', room })), say: `${list(rs)} last` }),
  skip: (rs) => ({ effects: rs.map((room) => ({ kind: 'skip', room })), say: `${list(rs)} stays packed` }),
  out: (rs, from, to) => ({
    effects: rs.map((room) => ({ kind: 'out', room, from, to })),
    say: `Nobody in ${rs.map(lower).join(' or ')} ${from > 0 ? `from ${at(from)} to ${at(to)}` : `until ${at(to)}`}`,
  }),
  haven: (rs) => ({ effects: rs.map((room) => ({ kind: 'first', room })), say: `${list(rs)} first, then the door stays shut` }),
  note: () => ({ effects: [{ kind: 'note' }], say: 'Written down. It doesn’t change the order' }),
};

const nap = (home, room, t, length = GUESSES.napLength) => ({
  effects: [
    { kind: 'by', room, at: t },
    { kind: 'hush', room, from: t, to: t + length, napping: true },
  ],
  say: `${list([room])} ready by ${at(t)}, then ${floorOf(home, room).name} stays quiet until ${at(t + length)}`,
});
const sleepIn = (home, room, t) => ({
  effects: [{ kind: 'hush', room, from: 0, to: t }],
  say: `Nobody ${onFloor(home, room)} until ${at(t)}`,
});

export function readTwist(text, home) {
  const s = tidy(text);
  if (!s) return null;
  const parts = clauses(s, home);
  return merge(parts.map((p) => readClause(p, home)));
}

// "Baby naps at two and the in-laws come at five" is two twists;
// "kitchen and bathroom first" is one. Split only where both sides hold up alone.
function clauses(s, home) {
  const holdsUp = (p) => {
    const r = readClause(p, home);
    return !r.lost;
  };
  const out = [];
  for (const piece of s.split(/\s*(?:[.;!?]\s|[.;!?]$|, (?:and|but|then) |, )\s*/).filter(Boolean)) {
    const halves = piece.split(/ (?:and then|and|but|then|because|so) /);
    if (halves.length === 2 && !/\bbetween\b/.test(piece) && halves.every(holdsUp)) out.push(...halves);
    else out.push(piece);
  }
  // Leftover scraps like "please" or "thanks" shouldn't raise a question of their own.
  const solid = out.filter(holdsUp);
  if (solid.length === out.length) return out;
  const scraps = out.filter((p) => !holdsUp(p));
  return solid.length && scraps.every((p) => p.split(' ').length <= 3 && !roomsNamed(p).length) ? solid : [s];
}

function merge(results) {
  const i = results.findIndex((r) => r.ask);
  if (i < 0) return { effects: results.flatMap((r) => r.effects), say: results.map((r) => r.say).join('. ') };
  const r = results[i];
  return { ...r, answer: (c) => merge(results.with(i, r.answer(c))) };
}

const ask = (question, choices, answer, lost = false) => ({ ask: true, question, choices, answer, lost });

function askRoom(question, home, then, lost) {
  return ask(
    question,
    [...roomsIn(home).map((id) => ({ id, label: label(id) })), { id: 'none', label: 'No room, just note it' }],
    (id) => (id === 'none' ? make.note() : then([id])),
    lost,
  );
}

function askWhat(rs, t, home, lost) {
  const who = rs.map(lower).join(' and ');
  const choices = t
    ? [
        { id: 'by', label: `Ready by ${at(t)}` },
        { id: 'out', label: `Stay out until ${at(t)}` },
        { id: 'first', label: 'Do it first' },
        { id: 'skip', label: 'Leave it packed' },
      ]
    : [
        { id: 'first', label: 'Do it first' },
        { id: 'last', label: 'Do it last' },
        { id: 'skip', label: 'Leave it packed' },
        { id: 'note', label: 'Just note it' },
      ];
  return ask(`What does that mean for ${who}?`, choices, (id) => (id === 'by' ? make.by(rs, t) : id === 'out' ? make.out(rs, 0, t) : make[id](rs)), lost);
}

function askTime(question, then) {
  return ask(question, [10, 12, 14, 16, 18].map((h) => ({ id: h * 60, label: h === 12 ? 'Noon' : clock(h * 60).replace(':00', '') })), then);
}

function readClause(s, home) {
  const times = timesIn(s);
  const unsure = times.find((t) => t.unsure);
  if (unsure) {
    const h = at(unsure.at);
    return ask(`Is that ${h} in the morning or at night?`, [{ id: 'am', label: `${h} in the morning` }, { id: 'pm', label: `${h} at night` }], (half) => {
      const cut = unsure.index + s.slice(unsure.index).search(/\d/);
      return readClause(s.slice(0, cut) + s.slice(cut).replace(/^\d{1,2}(:\d{2})?/, (d) => `${d}${half}`), home);
    });
  }

  const here = roomsIn(home);
  const named = roomsNamed(s);
  const hinted = roomsHinted(s);
  const wanted = named.length ? named : hinted;
  const missing = named.filter((r) => !here.includes(r));
  if (missing.length) {
    return askRoom(`This home has no ${lower(missing[0]).slice(4).replace(/^laundry$/, 'laundry room')}. Which room is it closest to?`, home, ([r]) => {
      const swapped = s.replace(NAMED[missing[0]], r === 'kids' ? 'nursery' : ROOMS[r].name.toLowerCase());
      return readClause(swapped, home);
    });
  }
  const rs = wanted.filter((r) => here.includes(r));
  const t = times[0]?.at;
  const has = (re) => re.test(s);
  // A time the crew can act on. "until 2" and "2 to 3" are waits, not deadlines.
  const until = times.find((x) => /^(until|till|til)$/.test(x.lead));
  const range = times.length === 2 && (has(/\bfrom\b|\bbetween\b/) || /^(to|-|until|till|til)$/.test(times[1].lead)) ? times : null;
  if (times.length > 1 && !range && !until) {
    return ask('I found more than one time. Which one counts?', times.map((x, i) => ({ id: i, label: clock(x.at) })), (i) => {
      const cut = (str, x) => str.slice(0, x.index) + str.slice(x.index + x.length);
      const only = times.filter((_, k) => k !== +i).reduceRight(cut, s);
      return readClause(only.replace(/\s+/g, ' ').trim(), home);
    });
  }

  // The day itself
  if (has(/\b(lunch)\b/) && t && !rs.length && !has(/\bfor lunch\b|guests|people/)) return { effects: [{ kind: 'lunch', at: t }], say: `Lunch at ${at(t)}` };
  if (has(/\b(truck|movers?|moving van|keys?|possession)\b/) && !named.length) {
    const hours = s.match(/\b(\d{1,2}|an?|half an?)(?: and a half)? (hours?|hrs?)\b/);
    const mins = s.match(/\b(\d{1,3}) ?min/);
    if (has(/\b(late|delayed|behind|stuck)\b/) && (hours || mins)) {
      const by = mins ? +mins[1] : /half/.test(hours[1]) ? 30 : (/^a/.test(hours[1]) ? 1 : +hours[1]) * 60 + (/and a half/.test(hours[0]) ? 30 : 0);
      return { effects: [{ kind: 'start', at: GUESSES.start + by }], say: `The day starts at ${at(GUESSES.start + by)}` };
    }
    const start = (v) => ({ effects: [{ kind: 'start', at: v }], say: `The day starts at ${at(v)}` });
    if (t && has(/\b(arriv\w*|com(e|es|ing)|here|late|delayed|until|till|til|get|start\w*|shows?)\b/) && !has(/\b(leav\w*|gone|done|finish\w*|out)\b/)) return start(t);
    if (!t && has(/\b(late|delayed|behind|stuck)\b/)) return askTime('When does the truck get there?', start);
  }
  const crew = s.match(/(?:\b(\d{1,2}|an?|another|a few|both|some) (?:of (?:my|the|our) )?(?:more |extra )?)?\b(organi[sz]ers?|helpers?|crew|team|staff|people|person)\b/);
  if (crew && !named.length && has(/\b(sick|ill|can't (make|come)|cannot come|not coming|called in|cancel\w*|leav(e|es|ing)|go(es)? home|has to go|have to go|down|short|join\w*|extra|more|late|arriv\w*)\b/) && !has(/\bguests?\b/)) {
    const n = /^\d+$/.test(crew[1] ?? '') ? +crew[1] : /^(an?|another)$/.test(crew[1] ?? '') ? 1 : crew[2].endsWith('s') || /crew|team|staff|people/.test(crew[2]) ? null : 1;
    if (n) {
      const s2 = n > 1 ? `${n} people` : 'One person';
      if (has(/\b(leav(e|es|ing)|go(es)? home|has to go|have to go)\b/)) {
        const go = (v) => ({ effects: [{ kind: 'crew', change: -n, from: v }], say: `${s2} fewer from ${at(v)}` });
        return t ? go(t) : askTime('When do they leave?', go);
      }
      if (has(/\b(join\w*|extra|more|another|late|arriv\w*)\b/) && !has(/\b(sick|ill|down|short|can't|cancel\w*)\b/)) {
        if (has(/\blate\b|\barriv/) && !has(/\b(extra|more|another|join)/)) {
          const come = (v) => ({ effects: [{ kind: 'crew', change: -n, from: 0 }, { kind: 'crew', change: n, from: v }], say: `${s2} fewer until ${at(v)}` });
          return t ? come(t) : askTime('When do they get there?', come);
        }
        return { effects: [{ kind: 'crew', change: n, from: t ?? 0 }], say: `${n > 1 ? `${n} more people` : 'One more person'}${t ? ` from ${at(t)}` : ''}` };
      }
      return { effects: [{ kind: 'crew', change: -n, from: 0 }], say: `${s2} fewer all day` };
    }
  }

  // Animals need a room of their own, and only the client knows which.
  if (has(PETS) && !t) {
    if (named.length === 1) return make.haven(rs);
    return askRoom('Which room is safe for them while the doors are open?', home, make.haven);
  }

  // "Leave it", "last", "not first": the set phrases that turn a wish around
  const skip = /\b((don't|do not|doesn't need to|not) (touch|unpack|open|do|bother with|go in(to)?)|leave|skip|stays? packed|not today|another day|(i'll|we'll|i will|we will|i want to|we want to) (do|unpack|handle)|myself|ourselves)\b/;
  const last = /\b(last|can wait|no (rush|hurry)|not (urgent|important|a priority)|doesn't matter|don't (care|mind) about|don't worry about|low priority|at the end|whenever)\b/;
  const first = /\b(first|priority|most important|matters most|asap|right away|straight away|immediately|before anything|start (with|in)|urgent(ly)?|as soon as possible)\b/;
  const negated = has(/\b(not|don't|doesn't|won't|isn't|no longer|never|no|without|can't|cannot|stopped|skips?)\b/);

  if (rs.length && !t && named.length) {
    if (has(last) && !has(/\bnot\b.{0,12}\blast\b/)) return make.last(rs);
    if (has(skip) && !has(first) && !has(/\bleave (for|at|by)\b/)) return make.skip(rs);
    if (has(first) && !negated) {
      // "kitchen before anything", "bathroom first, kitchen last" are split above
      return make.first(rs);
    }
    const before = s.match(/\bbefore\b|\bthen\b/);
    if (before && rs.length === 2 && !negated) return make.first(rs);
  }

  if (range && rs.length && has(/\b(naps?|napping|sleep\w*|asleep)\b/)) return nap(home, rs[0], range[0].at, Math.max(15, range[1].at - range[0].at));
  if (range && rs.length === 1) {
    if (has(/\b(call|meeting|zoom|quiet|busy|closed|off limits|in there|working|interview|class|lesson|out of|painter|plumber|electrician|install\w*|cleaners?)\b/)) return make.out(rs, range[0].at, range[1].at);
  }
  if (range) {
    const [a, b] = range;
    const go = (r) => make.out(r, a.at, b.at);
    return rs.length ? ask(`What happens in ${lower(rs[0])} from ${at(a.at)} to ${at(b.at)}?`, [{ id: 'out', label: 'Crew stays out' }, { id: 'by', label: `It’s ready by ${at(a.at)}` }, { id: 'note', label: 'Just note it' }], (id) => (id === 'out' ? go(rs) : id === 'by' ? make.by(rs, a.at) : make.note())) : askRoom(`Which room is that, from ${at(a.at)} to ${at(b.at)}?`, home, go, true);
  }

  if (t && rs.length && !negated && has(/\b(go(es)? to bed|bed ?time)\b/)) return make.by(rs, t);
  const sleepy = has(/\b(naps?|napping|sleep\w*|asleep|night ?shifts?)\b/);
  if (sleepy && !negated) {
    if (until) {
      const go = ([r]) => sleepIn(home, r, until.at);
      if (named.length) return go(rs);
      if (hinted.includes('kids')) return go(['kids']);
      if (has(ADULT) || hinted.includes('bedroom')) return go(['bedroom']);
      return askRoom('Who’s asleep, or in which room?', home, go);
    }
    if (t) {
      const go = ([r]) => nap(home, r, t);
      if (rs.length) return go(rs);
      return askRoom('Which room do they sleep in?', home, go);
    }
    if (rs.length && has(/\bnaps?|napping/)) return askTime('What time is the nap?', (v) => nap(home, rs[0], v));
  }

  if (until) {
    const go = (r) => make.out(r, 0, until.at);
    if (named.length && !has(/\bnot\b(?! (dry|ready|finished|done|available))/)) return go(rs);
    if (!rs.length) return askRoom(`Which room has to wait until ${at(until.at)}?`, home, go);
    return askWhat(rs, until.at, home);
  }

  if (t && !negated) {
    const by = times[0].lead;
    if (has(/\b(deliver\w*|install\w*|internet|cable|technician|plumber|electrician|painters?|cleaners?|repair\w*|inspect\w*|appliances?|piano)\b/)) {
      if (rs.length) return askWhat(rs, t, home);
      return askRoom(`Which room is that for, at ${at(t)}?`, home, (r) => askWhat(r, t, home));
    }
    const meal = has(/\b(dinner|supper|cook\w*|breakfast|coffee|bak(e|ing))\b/);
    if (named.length && (/^(by|before)$/.test(by) || has(/\b(need|needs|want|wants|ready|set up|done|finished|working|usable|have to|has to|must|should)\b/))) return make.by(rs, t);
    if (!named.length && meal && rs.includes('kitchen')) {
      const table = here.includes('dining') && has(/\b(guests|people|family|friends|party|for \d+|host\w*)\b/) ? ['kitchen', 'dining'] : ['kitchen'];
      return make.by(table, t);
    }
    if (rs.length === 1 && rs[0] === 'office' && !named.length) return make.by(rs, t);
    if (named.length && has(VISIT)) return make.by(rs, t);
    if (rs.length === 1 && rs[0] === 'kids' && has(VISIT)) return make.by(rs, t);
    if (!named.length && has(VISIT) && here.includes('guest') && has(/\b(stay\w*|overnight|sleep\w*)\b/)) return make.by(['guest'], t);
    if (!rs.length) return askRoom(`Which room should be ready by ${at(t)}?`, home, (r) => make.by(r, t));
    return askWhat(rs, t, home);
  }
  if (t && rs.length) return askWhat(rs, t, home);
  if (t) return askRoom(`Something at ${at(t)}. Which room does it touch?`, home, (r) => askWhat(r, t, home));

  if (rs.length) return askWhat(rs, null, home, true);
  const other = s.match(ELSEWHERE);
  if (other) return askRoom(`I don’t know the ${other[0]} here. Which room is it closest to?`, home, (r) => askWhat(r, null, home), true);
  return askRoom('I’m not sure what that changes. Which room does it touch?', home, (r) => askWhat(r, null, home), true);
}

export { make as twists };
