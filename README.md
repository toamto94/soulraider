# Soulraider

A browser action-adventure with the grid-based movement of the classic Tomb Raider games in a dark medieval fantasy world. All characters, levels and sounds are original or freely licensed.

## Run it

```
npm install
npm run dev      # play locally
npm test         # movement rules
npm run build    # one self-contained file: dist/index.html
```

## How it is built

- `src/sim`: the game logic, with no graphics code. It runs at a fixed 30 ticks per second on a grid of 1024-unit sectors and 256-unit height clicks, so every jump is repeatable. Tuning values are in `constants.ts`.
  `mooncap.ts` is the first level, `game.ts` holds daggers, aiming, traps and doors, `enemy.ts` the Husks.
- `src/render`: Three.js view of the simulation. Models, textures and animations are generated in code; `surfaces.ts` paints the stone, `atmosphere.ts` adds moonbeams, halos and dark corners. Feet are placed by the distance travelled, so they never slide.
- `src/audio.ts`: music and effects, synthesised with WebAudio. Ambushes, breaking floors and places in the level trigger their own sounds.
- `src/controls.ts`: keyboard, mouse and gamepad.
- `tests`: movement rules, foot placement, combat, and a bot that plays the first level to the end.

## Controls

| Key | Action |
| --- | --- |
| WASD or arrows | Move |
| Space | Jump |
| E or J | Action: grab, climb, push, use, pick up |
| F or L | Throw daggers (aims by itself) |
| Q or K | Roll |
| Shift | Walk |
| Mouse drag | Look around |
| R / M / H / Esc | Last fire / sound / help / pause |

## Movement rules

| Move | Reach |
| --- | --- |
| Standing jump | 1 sector gap, 2 when grabbing |
| Running jump | 2 sector gap, 3 when grabbing |
| Climb | ledges up to 7 clicks |
