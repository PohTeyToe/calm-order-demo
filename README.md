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

`dist/` can go on any static host. There is no server, no account and no key.

## What you can do

| | |
|---|---|
| Type a sentence | It looks for a room, a time and what to do. If one is missing or could mean two things, it asks. |
| × beside a sentence | Takes it out of the plan again |
| Click a room, or its name in the chart | Sends the crew there first. Click again to undo. |
| Organizers, home, how much stuff, minutes a box | Plans the day again |
| The sun | Drag it through the day |
| Round button | Pause, play, play again |
| Box counts on the clipboard page | Change one room's boxes |
| Print it | Prints the clipboard page |

The plan is kept in the page address, so a reload or a copied link brings it back. That includes the sentences typed.

## What's real

- The plan. Every bar, time and suggested crew size comes from the rules in `src/plan.js`, worked out again on each change.
- The picture. It draws one box for every box in the plan, and the flat pile outside is in the order they were opened.
- The sentence reader in `src/twist.js`. It is ordinary code, not AI, and nothing typed is sent anywhere.
- Colour coding by room, unpacking in order of priority, planning the crew with the client and a walk-through at the end of the day are things Calm Order describes on its public website. So are yellow for the kitchen and blue for the bathroom.

## What's made up

- The homes, their rooms and the number of boxes.
- 25 minutes a box for one organizer.
- How much each extra person helps in the same room: the second adds 85%, the third 65%, the fourth 40%.
- An 8 o'clock start, half an hour for lunch at noon, 15 minutes for the walk-through, 90 minutes for a nap, dinner at six, and stopping at nine.

None of these are Calm Order's numbers. They are at the top of `src/plan.js`.

## How it plans

1. A room picked as first goes first, then rooms with a promised time, earliest first, then the usual order.
2. Promised rooms fill up with people. Everyone else spreads out, then helps where there is space.
3. While someone sleeps, nobody works on that floor. If their room isn't ready yet, it gets finished.
4. When a promise can't be kept, the page says so and names a crew size that would keep it, if there is one.
