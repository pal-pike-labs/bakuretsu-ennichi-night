# バクレツ縁日ナイト (Bakuretsu Festival Night)

Co-op rhythm brawler for 1–4 seats (people, Pals, bots). Lantern ghosts hop toward the players on every beat (120 BPM); a slam held at least 320 ms and released within 75 ms of the kick is JUST. Ghosts ignite neighbours on the next 16th note, up to one propagation step for a normal slam and two for JUST before bonuses. Land JUST within two beats of a teammate hitting an enemy to RELAY. Each distinct seat in the relay adds one propagation step and gives +3 direct boss damage per teammate, while each relay adds 0.5 to the chain score multiplier. A night cleared without a four-beat interruption after the first pop earns FULL COMBO (+1,000). Four nights, then the Great Lantern boss. Between nights each player picks one skill from the lottery. The 12 skills come in four colours. Three of one colour in a personal build activate a set and each colour added to the team after the first gives +10% FEVER gain.

## Art direction
- Style line: chunky toy-like voxel pixel art, glossy pastel festival palette, warm lantern glow.
- Look: sprite stacking (horizontal slices drawn 1px apart, rotated and squashed by the camera tilt 0.62) on a low-res canvas scaled up crisply. Key art: `assets/key-art.jpg` (studio image asset adc308b3-037a-4dbb-8750-ac601840309e, the creator's pick). Use it as the reference for every new image.
- Palette: #1c1230 night, #3b2358 dusk, #ff4f9a magenta, #ffab4c lantern, #ffd54a gold, #7fe8c8 mint, #fff3df cream. Player slots: red #ff5a4e, blue #5b8cff, yellow #ffc531, green #4fd68a.
- Light: dusk multiply gradient over the world, additive lantern glows that pulse on the beat; FEVER tints pink. Never flash the whole screen.
- Type: DotGothic16 (display, HUD), M PLUS Rounded 1c (body).
- Sound: everything goes through `src/audio.js` (Web Audio). Music is synthesized and locked to the room's song clock (kick on every beat, layers rise with the night, chains, FEVER and the boss). Sampled effects in `audio/` (ElevenLabs), peaks at -12 dBFS.

## Assets
- `assets/stacks/*.png` + `stacks.json`: slice sheets (bottom slice first). Built by `tools/vox.py` (`python3 tools/vox.py assets/stacks`, after downloading the front-view concepts into `tools/ref/` as lanternF/kasaF/bossF/playerF.png) from front-view concept images (per-run circular inflation) and voxel box recipes for props. Concepts (studio image assets): player 7444860f / front b0a3864b, lantern 6a935764 / 88742a3e, kasa 590bf849 / 450f1584, boss 46d9bd3d / 8733a7b9, stall 850446b5, torii dc1f4dbd, toro bd4dbd95. Only hair and happi are recoloured per seat. Use material masks for the existing stack and HUD portrait so skin, headband, mallet and footwear retain their palette.
- `assets/ground.png` (top-down paving, glow removed), `assets/portrait.png` (HUD face, recoloured per slot), `thumbnail.webp`.
- 3D generation credits ran out during the first build; the sprite stacks were made locally instead (no Tripo models are used).

## Motion and effects (予備動作 → 発生 → 持続 → 硬直 → 余韻)
| Action | Anticipation | Release | Active | Recovery | Follow-through |
| --- | --- | --- | --- | --- | --- |
| Charge slam | Hold: body squashes (slice spacing 0.8→0.72), dashed range ring grows over 500 ms, approach ring shrinks onto it exactly on the beat, charge hiss | Release: 70 ms stretch up 8 px, then slam down (spacing 0.72); impact sound + kick at once; JUST adds two bells and a gold ring | Ring expands to range in 260 ms; stone chunks and dust fly outward; local flash at the feet only | 160–320 ms back to normal pose; next charge after 200 ms; walking at half speed while charging | Dust settles 300–600 ms; "JUST!"/"BOOM!" text rises and fades over 700 ms |
| Chain pop | Hit ghost flashes white (first one hit-stops 80 ms, alone) | Pops on the next 16th note: firework burst from the ghost, small ring, short local flash | One pluck note per step, rising through D minor pentatonic; bell every 5th | — | Stars with trails, coins bounce, score text floats; chain counter bumps each step, fades 0.9 s after the chain ends |
| Kasa stomp | Red circle on the target for 2 beats with a beat count | Lands: taiko hit, orange ring and dust | Damage inside the circle on landing | Cool-down 4 beats | Dust |
| Boss fire rain | Red circles on every player + 4 random, 4 beats, count shown | Fire lands with a noise burst and sparks | Damage inside | — | Sparks |
| Boss dash | Red lane with moving chevrons for 4 beats | Dash along the lane in one beat, dust at the end | Damage along the lane | — | Dust |
| Player hurt | — | Contact flash and sparks at the contact point, hurt sound; **whole screen stops 70 ms and the camera shakes 220 ms (local player only)** | 350 ms stun, knockback 26 px | 1.4 s blinking invulnerability | Red vignette 260 ms |
| Boss defeat | — | **Whole screen stops 320 ms** | Ten firework bursts over 1.1 s, cheer | — | Remaining ghosts pop in a final chain |
Rules: normal hits stop only the first target; sparks keep moving; only the local player's hurt and the boss defeat stop the whole screen; only the local player's hurt shakes the camera.

## Multiplayer
- `server.js` is authoritative: lobby (ready, host start, countdown), beats, enemies (positions change only on beats: small frames), chains, waves, picks, results, `ctx.end()`, replay in the same room (`again`).
- People move client-side and send `pos` (lossy, speed-checked); bots and Pals send `move` directions. Human JUST timing is judged against the beat the client hears (audio clock minus output latency). The server checks the elapsed hold from a separate charge message, with clock tolerance, and a 220 ms slam cooldown.
- Pal actions: slam, move_to, set_style (hunt/support), relay, pick, ready. The bot plays every bot seat and the Pal seat between the Pal's own decisions. AI charges target a server beat. In the boss fight, even and odd slots alternate beats so they can pass the relay. Night 1 bots in mixed human rooms wait for close or grouped ghosts during the opening. The client shows the approach ring for scheduled AI slams and plays one shared JUST accent per beat.
- Bot-only rooms (Astral Reef relay) start by themselves and restart 8 s after a result; spectator screens draw the round from state.

## Tests
- `node tests/sim.mjs` runs server.js with seeded bots: 4 bots ×3 seeds, solo bot, Pal + bot, person + 2 bots, slow/variable ticks, same-room replay. It also writes `tests/.server.build.mjs`, which `tests/localroom.js` uses when the local preview harness refuses server.js rooms (the harness then runs the same rules in the page). Re-run the sim after every change to server.js so the harness copy stays current.
- `window.__game` exposes state for browser checks (`__game.dev.room.debug.state` in the harness only).

## Repository
- Palcade pushes each request's saved revision to https://github.com/pal-pike-labs/bakuretsu-ennichi-night on branch `palcade/main` (project at the repository root). `main` on GitHub is managed by hand; merge `palcade/main` into it with a pull request when wanted.
