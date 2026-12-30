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
- `src/render`: Three.js view of the simulation: level, character and chase camera.
- `src/controls.ts`: keyboard, mouse and gamepad.
- `tests`: which gaps and ledges can be reached, and other movement rules.

## Movement rules

| Move | Reach |
| --- | --- |
| Standing jump | 1 sector gap, 2 when grabbing |
| Running jump | 2 sector gap, 3 when grabbing |
| Climb | ledges up to 7 clicks |
