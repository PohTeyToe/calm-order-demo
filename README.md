# Which box first?

Move-in day in a cutaway house. The boxes are colour coded by room, and as each one is emptied its colour moves into the room. Type what makes a client different, like "Baby naps at two", and the day plans itself again.

An independent sample by Abdallah Safi. It isn't made by or for Calm Order.

## Run it

```
npm install
npm run dev      # work on it
npm run build    # static site in dist/
npm run preview  # look at the built site
npm test         # the planning rules and the sentence reader
```

`dist/` can go on any static host, in any folder. There is no server, no account and no key.

Link previews need the full address of their picture, so build with it once the address is known: `SITE_URL=https://example.com/demo npm run build`.

## What you can do

| | |
|---|---|
| Type a sentence | It looks for a room, a time and what to do. If one is missing or could mean two things, it asks. |
| × beside a sentence | Takes it out of the plan again |
| Click a room, or its name in the chart | Sends the crew there first. Click again to undo. |
| Organizers, home, how much stuff, minutes a box | Plans the day again |
| The sun | Drag it through the day |
| Round button | Pause, play, play again |
| The white box above the finish time | Appears when a promise can't be kept, with the smallest change that would keep all of them |
| The clipboard page | Who's in which room when, lunch, quiet time, the walk-through and one sentence to say to the client. Box counts can be changed there. |
| Print it | Prints the clipboard page |

The page address holds the settings, the sentences typed and the answers given, so a reload or a copied link brings them back. **Anyone with a copied link can read those sentences.** The page says so beside the input. Nothing else is taken from a link: what a sentence means is always worked out again.

## What's real

- The plan. Every bar, time and suggestion comes from the rules in `src/plan.js` and `src/day.js`, worked out again on each change.
- The picture. It draws one box for every box in the plan, and the flat pile outside is in the order they were opened. Organizer 1 on the clipboard is always the same figure in the house.
- The sentence reader in `src/twist.js`. It is ordinary code, not AI, and nothing typed is sent anywhere.
- What Calm Order says publicly: [unpacking in order of priority](https://calmorder.com/unpacking-service-how-it-works), [boxes colour coded by room and planning the crew with the client](https://calmorder.com/unpack-to-organized), [a walk-through at the end of the day](https://calmorder.com/move-coordination), and [yellow for kitchen, blue for bathroom](https://calmorder.com/search?q=yellow) as an example. Calm Order is in Calgary.

## What's made up

- The homes, their rooms and the number of boxes.
- 25 minutes a box for one organizer.
- How much each extra person helps in the same room: the second adds 85%, the third 65%, the fourth 40%.
- An 8 o'clock start, half an hour for lunch at noon, 15 minutes for the walk-through, 90 minutes for a nap, dinner at six, and stopping at nine.

None of these are Calm Order's numbers. They are at the top of `src/plan.js`.

## How it plans

1. The usual order stands. A promised room moves up only if its time would be missed otherwise, and only as far as needed.
2. Rooms people should stay out of are never entered in that time, whatever else is asked. While someone sleeps, that whole floor stays empty.
3. A room counts as finished on the next five-minute mark. Times are rounded there and nowhere else.
4. The finished plan is then checked against every sentence. Whatever isn't kept is shown above the finish time and on the clipboard. The page first tries a bigger crew, then another lunch time, then both, and only offers what keeps every promise.

`npm test` plans more than 5,000 days with mixed homes, crews and sentences, and fails if one promise is broken without a warning. Its checker is written separately from the page's own.
