# Flannan Light

First-person psychological horror for phone and desktop browsers, by Pottsfield Studio. Christopher keeps the light at Eilean Mòr, alone, for fourteen days in 1900. The routine is calm, until it is not.

**Play the latest build:** https://mahmoud70004-debug.github.io/Flannan-Light/ (updates on every push to `main`; the build date and commit are shown on the title screen).

React, Three.js, Vite and TypeScript. No engine and no server.

## Run locally
```bash
npm install
npm run dev      # http://localhost:3000
npm run lint     # types
npm test
npm run build
```

## Layout
- `src/game/` the world: lighthouse, island, player, physics, sound, post-processing. `gameEngine.ts` ties it together.
- `src/game/story/` the fourteen days.
  - `script.ts` every day's tasks, log, diary, signals and papers. Change the writing here.
  - `voiceLines.json` every spoken line.
  - `director.ts` what happens and when. Scenes are generators run on game time by `runner.ts`.
  - `handwork.ts` the jobs done with the hand on screen: wiping, winding, the match, the oil, the slate, the horn.
  - `under.ts` what happens under the store: the casks, the wall, the door, the line where the sea can no longer be heard, the talk.
    `belowScript.ts` is what is said down there; `sitter.ts` is who says it.
  - `slate.ts` the salt on the window and the strokes on the slate.
  - `figures.ts`, `props.ts` the people and the things.
- `src/game/tunnel.ts` the walled-up door, the old stair and the rock below it.
- `src/game/caveMaterial.ts` how the rock is lit: by the keeper's lantern and by nothing else.
- `src/game/sunShadow.ts` draws the sun's shadow again only when something near enough to be seen has moved.
- `src/components/` the title screen, the HUD, pages and menus.
- `tools/audio/` scripts that record the voice lines, synthesise the effects, and cut the recorded ones out of their sources (`make_recorded.py`, listed in `docs/SOUNDS.md`).
- `?snd=1` in the address shows what the sound is doing: its state, how loud, how many are sounding, and whether it had to be started again.
- `tools/figures/` Martin, the other one and the keeper's hand, sculpted as distance fields and built in Blender. After a change:
  `pip install bpy scikit-image scipy pillow`, then `python tools/figures/build.py stand public/assets/models` (also `row`, `other`, and `hand` with `SIZE=512`).
  It also leaves its textures and a `.blend` in that folder; only the `.glb` files belong in the game.
- `tools/below/` the rock and the one who sits in it, sculpted the same way: `python tools/below/carve.py public/assets/models`, then `sitter.py`.
- `tools/surfaces/`, `tools/props/`, `tools/rooms/` the scanned surfaces, the borrowed things, and the rooms and grounds carved round them. Sources and commands are in `docs/ASSETS.md`.
- `tools/store/` the store under the light, stone by stone, with its furniture: `python tools/store/grain.py public/assets/textures`, then `python tools/store/build.py public/assets/models`. Its plan is written down once more in `src/game/storePlan.ts` (doorways, bars, tanks): change both together. `storeMaterial.ts` is what it is lit by.
  `grain.py` draws the three grains it is covered with, into `public/assets/textures`.
- `docs/` earlier design documents. They were written for the Godot version and describe intent, not the current code.

## Controls
| | Touch | Keyboard and mouse |
|---|---|---|
| Move, look | left stick, drag the right side | WASD, mouse |
| Use | hand button | E, Enter or Space |
| Work | the gesture shown on screen: wipe, turn, swipe, pull. Or hold the hand button | the same with the mouse button held, or hold E |
| Choose | tap | 1, 2 or click |
| Raise or lower the hand lantern | lantern button above it | F |
| Journal, pause | top right | J, Esc |

A mark on screen points along the way to the next task. It can be turned off in Settings, "Guide to the next task".

The lantern is never lit for the player. When it is dark and it is not in hand, its button breathes.

## Jump to a scene
Title screen, Menu, "Open a day". Or by address:
- `?day=5` starts that morning. `?day=6&night=1` and `?day=10&night=1` start the two nights.
- `?spawn=top&time=night` (`day`, `afternoon`, `dusk`, `night`) places you in the world with no story (`dock`, `gate`, `door`, `inside`, `store`, `bedroom`, `top`, `gallery`).

Inspired by the 1900 disappearance of the Flannan Isles keepers. All characters in the game are fictional.
