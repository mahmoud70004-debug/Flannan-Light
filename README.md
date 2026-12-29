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
  - `figures.ts`, `props.ts` the people and the things.
- `src/components/` the title screen, the HUD, pages and menus.
- `tools/audio/` scripts that record the voice lines and synthesise the effects.
- `tools/figures/` Martin, the other one and the keeper's hand, sculpted as distance fields and built in Blender. After a change:
  `pip install bpy scikit-image scipy pillow`, then `python tools/figures/build.py stand public/assets/models` (also `row`, `other`, and `hand` with `SIZE=512`).
  It also leaves its textures and a `.blend` in that folder; only the `.glb` files belong in the game.
- `docs/` earlier design documents. They were written for the Godot version and describe intent, not the current code.

## Controls
| | Touch | Keyboard and mouse |
|---|---|---|
| Move, look | left stick, drag the right side | WASD, mouse |
| Use, or hold to work | hand button | E, Enter or Space |
| Raise or lower the hand lantern | lantern button above it | F |
| Journal, pause | top right | J, Esc |

The lantern is never lit for the player. When it is dark and it is not in hand, its button breathes.

## Jump to a scene
Title screen, Menu, "Open a day". Or by address:
- `?day=5` starts that morning. `?day=6&night=1` and `?day=10&night=1` start the two nights.
- `?spawn=top&time=night` places you in the world with no story (`dock`, `gate`, `door`, `inside`, `store`, `bedroom`, `top`, `gallery`).

Inspired by the 1900 disappearance of the Flannan Isles keepers. All characters in the game are fictional.
