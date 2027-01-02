# Soulraider

A browser action-adventure with the grid-based movement of the classic Tomb Raider games in a dark medieval fantasy world. All characters, levels and sounds are original or freely licensed.

## Run it

```
npm install
npm run dev      # play locally
npm test         # movement rules
npm run build    # dist/index.html plus dist/assets (needs a web server)
```

## Run it on Kubernetes

The `Dockerfile` builds the game into a small web server image, and the Helm chart in `deploy/helm/soulraider` runs that image. Build it, push it to a registry your cluster can read, and install the chart:

```
docker build -t registry.example.com/soulraider:0.1.0 .
docker push registry.example.com/soulraider:0.1.0
helm upgrade --install soulraider deploy/helm/soulraider --set image.repository=registry.example.com/soulraider
```

Helm then prints how to open the game. If your computer and the cluster have different processors, such as a Mac with Apple silicon and an Intel cluster, add `--platform linux/amd64` to the build.

To give the game a public address, add `--set ingress.enabled=true --set ingress.host=play.example.com`. For HTTPS, set `ingress.tlsSecret` to an existing certificate secret. All settings are in `values.yaml` of the chart. Use a new image tag for each version and pass it with `--set image.tag=...`.

## How it is built

- `src/sim`: the game logic, with no graphics code. It runs at a fixed 30 ticks per second on a grid of 1024-unit sectors and 256-unit height clicks, so every jump is repeatable. Tuning values are in `constants.ts`.
  `mooncap.ts` is the first level, `game.ts` holds daggers, aiming, traps and doors, `enemy.ts` the Husks, `furnish.ts` the solid rocks at the foot of walls. Everything that stands in the way of the hero is an obstacle of the level; the picture only draws scenery where nobody can walk through it.
- `src/render`: Three.js view of the simulation. `surfaces.ts`, `models.ts` and `people.ts` load the scans and figures from `public/assets`, `atmosphere.ts` adds moonbeams, halos and dark corners. Animations are computed in code, and feet are placed by the distance travelled, so they never slide.
- `src/audio.ts`: music and effects, synthesised with WebAudio. Ambushes, breaking floors and places in the level trigger their own sounds.
- `src/controls.ts`: keyboard, mouse and gamepad.
- `tests`: movement rules, foot placement, combat, and a bot that plays the first level to the end.

## Where the art comes from

Everything in `public/assets` is CC0 (public domain):

- [Poly Haven](https://polyhaven.com): photo-scanned stone, ground, wood, metal, cloth, rocks, trees, ferns, statues, dagger, sword and lantern. Prepared by `tools/textures.py` and `tools/models.mjs`.
- [MakeHuman](http://www.makehumancommunity.org): the human bodies, skin and base clothing. `tools/figures.py` shapes the hero and the undead, drapes hood, coat and rags with a small cloth simulation, and binds them to the game's skeleton.

The scripts take the folders with the downloaded originals as arguments; those are not in this repository.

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
| 1 2 / 3 4 | Music / effects quieter, louder (sliders on the pause screen) |
| R / M / H / Esc | Last fire / sound / help / pause |

## Movement rules

| Move | Reach |
| --- | --- |
| Standing jump | 1 sector gap, 2 when grabbing |
| Running jump | 2 sector gap, 3 when grabbing |
| Climb | ledges up to 7 clicks |
