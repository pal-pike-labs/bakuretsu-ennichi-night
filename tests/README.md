# Tests

```
node tests/sim.mjs
```

Runs `server.js` (with `@palcade/sdk/algorithms` mapped to `tests/algorithms.js`) and its own `bot()` in every non-human seat, with a seeded `ctx.random`:

| Case | Seats | What must hold |
| --- | --- | --- |
| 4 bots, seeds 1–3 | bot ×4 | only legal actions, the round reaches `result` and calls `ctx.end()` |
| solo bot | bot | same, with 5 hearts for a lone player |
| pal + bot | pal, bot | the pal seat is driven by `bot()` until the Pal acts |
| person + 2 bots | scripted person, bot ×2 | people's `pos`/`slam`/`pick`/`ready` messages mix with bots |
| slow variable ticks | bot ×2 | 60–100 ms ticks |
| replay in same room | person, bot | `again` → lobby → second round → result, nothing leaks between rounds |

Each line prints the outcome (WIN/LOSE), night reached, score, best chain, JUST %, pops, relays, hurts and downs. `view()` must stay JSON under 16 KB.

The run also writes `tests/.server.build.mjs`. The local preview harness cannot run server.js, so when `palcade.room.join()` is refused there the game loads `tests/localroom.js`, which runs that copy in the page (AI seats via the lobby's "Add AI").
