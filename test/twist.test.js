import test from 'node:test';
import assert from 'node:assert/strict';
import { readNote } from '../src/twist.js';

const read = (text, home = 'medium', answers = {}) => readNote({ text, answers }, home);
const says = (text, home) => {
  const r = read(text, home);
  return r.question ? `? ${r.question}` : r.say;
};

test('understands how people actually write it', () => {
  for (const [text, want] of [
    ['Baby naps at two', 'Nursery ready by 2, then it’s quiet upstairs until 3:30'],
    ['toddler naps 1-3pm', 'Nursery ready by 1, then it’s quiet upstairs until 3'],
    ['My husband works nights and sleeps until noon', 'Nobody upstairs until noon'],
    ['Kids home from school at half past three', 'Nursery ready by 3:30'],
    ['kitchen and bathroom first', 'Kitchen and bathroom first'],
    ['bathroom first, office last', 'Bathroom first. Office last'],
    ['I’ll do my closet myself', 'Bedroom stays packed'],
    ['two organizers have to leave at 3', '2 people fewer from 3'],
    ['Truck is 12 hours late', 'The day starts at 8 pm'],
    ['Lunch at 11:30 am', 'Lunch at 11:30 am'],
    ['kitchen by 2 and office by 4 and stay out of the bedroom', 'Kitchen ready by 2. Office ready by 4. Nobody goes in the bedroom today, so it stays packed'],
  ]) assert.equal(says(text), want, text);
});

test('keeping people out wins over everything else in the sentence', () => {
  for (const text of [
    'The dog is in the bedroom. Don’t go in there.',
    'Don’t go in there, the dog is in the bedroom',
    'The dog is in the bedroom don’t go in there',
    'Dog in the bedroom, keep the door shut',
    'Don’t go in the bedroom because the cat is there',
    'The bedroom is off limits',
    'Nobody goes in the bedroom',
  ]) assert.deepEqual(read(text).effects, [{ kind: 'skip', room: 'bedroom' }], text);
  assert.deepEqual(read('Kitchen ready by 4 but don’t go in before 10').effects, [{ kind: 'by', room: 'kitchen', at: 960 }, { kind: 'out', room: 'kitchen', from: 0, to: 600 }]);
  assert.deepEqual(read('Don’t wake the baby before 10').effects, [{ kind: 'hush', room: 'kids', from: 0, to: 600 }]);
  assert.deepEqual(read('Keep out of the office from 1 to 3').effects, [{ kind: 'out', room: 'office', from: 780, to: 900 }]);
});

test('asks instead of guessing', () => {
  for (const [text, want] of [
    ['Grandma arrives at four', /Which room should be ready by 4/],
    ['Dog hates strangers', /Which room can the crew do first/],
    ['The dog is in the bedroom', /When can the crew work in the bedroom/],
    ['Don’t wake the baby', /Until when/],
    ['Office is no longer off limits', /What does that mean for the office/],
    ['Don’t forget to unpack the kitchen by 4', /What does that mean for the kitchen/],
    ['baby naps at 9', /9 in the morning or at night/],
    ['Truck comes at 7', /7 in the morning or at night/],
    ['Don’t do the kitchen first', /What does that mean for the kitchen/],
    ['the nursery isn’t a priority', /What does that mean for the nursery/],
    ['Truck is late', /When does the truck/],
    ['Mom can’t do stairs', /not sure/],
    ['asdf qwer', /not sure/],
    ['the wine library is fragile', /don’t know the library/],
  ]) assert.match(says(text), want, text);
});

test('answers belong to one question, and are asked again when the home changes', () => {
  const answers = { 'Which room should be ready by 4?': 'office' };
  assert.equal(read('Grandma arrives at four', 'medium', answers).say, 'Office ready by 4');
  assert.match(read('Grandma arrives at four', 'small', answers).question, /ready by 4/);
  assert.match(says('office ready by 3', 'small'), /no office/);
  // Two questions with the same words need two answers.
  assert.equal(read('Grandma at 4, piano at 4', 'medium', answers).key, 'Which room is that for, at 4?');
  assert.match(read('Grandma at 4, Mom at 4', 'medium', answers).key, /\(2\)$/);
});
