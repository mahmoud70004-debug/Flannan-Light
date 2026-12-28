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
- `docs/` earlier design documents. They were written for the Godot version and describe intent, not the current code.

## Jump to a scene
Title screen, Menu, "Open a day". Or by address:
- `?day=5` starts that morning. `?day=6&night=1` and `?day=10&night=1` start the two nights.
- `?spawn=top&time=night` places you in the world with no story (`dock`, `gate`, `door`, `inside`, `store`, `bedroom`, `top`, `gallery`).

Inspired by the 1900 disappearance of the Flannan Isles keepers. All characters in the game are fictional.
