import test from 'node:test';
import assert from 'node:assert/strict';
import { readTwist } from '../src/twist.js';

const says = (text, home = 'medium') => {
  const r = readTwist(text, home);
  return r.ask ? `? ${r.question}` : r.say;
};

test('understands how people actually write it', () => {
  for (const [text, want] of [
    ['Baby naps at two', 'Nursery ready by 2, then upstairs stays quiet until 3:30'],
    ['toddler naps 1-3pm', 'Nursery ready by 1, then upstairs stays quiet until 3'],
    ['My husband works nights and sleeps until noon', 'Nobody upstairs until noon'],
    ['Kids home from school at half past three', 'Nursery ready by 3:30'],
    ['kitchen and bathroom first', 'Kitchen and bathroom first'],
    ['bathroom first, office last', 'Bathroom first. Office last'],
    ['Painter is in the living room until 1', 'Nobody in the living room until 1'],
    ['I’ll do my closet myself', 'Bedroom stays packed'],
    ['2 cats, keep them in the bathroom', 'Bathroom first, then the door stays shut'],
    ['Movers get here at 10', 'The day starts at 10'],
    ['two organizers have to leave at 3', '2 people fewer from 3'],
  ]) assert.equal(says(text), want, text);
});

test('asks instead of guessing', () => {
  for (const [text, want] of [
    ['Grandma arrives at four', /Which room should be ready by 4/],
    ['Dog hates strangers', /Which room is safe/],
    ['baby naps at 9', /morning or at night/],
    ['Don’t do the kitchen first', /What does that mean for the kitchen/],
    ['the nursery isn’t a priority', /What does that mean for the nursery/],
    ['Baby doesn’t nap at two anymore', /What does that mean/],
    ['Truck is late', /When does the truck/],
    ['Mom can’t do stairs', /not sure/],
    ['asdf qwer', /not sure/],
    ['the wine library is fragile', /don’t know the library/],
  ]) assert.match(says(text), want, text);
  assert.match(says('office ready by 3', 'small'), /no office/);
});

test('an answer finishes the sentence, and two questions are both asked', () => {
  assert.equal(readTwist('Grandma arrives at four', 'medium').answer('bath').say, 'Bathroom ready by 4');
  assert.equal(readTwist('baby naps at 9', 'medium').answer('am').say, 'Nursery ready by 9, then upstairs stays quiet until 10:30');
  const r = readTwist('Grandma at 4, piano at 5', 'medium').answer('living');
  assert.match(r.question, /at 5/);
  assert.equal(r.answer('living').answer('by').effects.length, 2);
  assert.deepEqual(readTwist('Mom can’t do stairs', 'medium').answer('none').effects, [{ kind: 'note' }]);
});
