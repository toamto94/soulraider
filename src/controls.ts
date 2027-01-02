import { noInput, type Input } from './sim/player';

// Physical key positions, so German and English layouts behave the same.
const KEYS: Record<string, keyof Input> = {
  KeyW: 'forward', ArrowUp: 'forward',
  KeyS: 'back', ArrowDown: 'back',
  KeyA: 'left', ArrowLeft: 'left',
  KeyD: 'right', ArrowRight: 'right',
  ShiftLeft: 'walk', ShiftRight: 'walk',
  Space: 'jump',
  KeyE: 'action', KeyJ: 'action',
  KeyQ: 'roll', KeyK: 'roll',
  KeyF: 'throw', KeyL: 'throw',
};

export class Controls {
  private held = new Set<string>();
  private tapped = new Set<string>();
  private dragging = false;
  private lookX = 0;
  private lookY = 0;

  constructor(canvas: HTMLElement, onKey: (code: string) => void) {
    addEventListener('keydown', (e) => {
      // A volume slider has the focus: its arrow keys are its own.
      if (e.target instanceof HTMLInputElement && e.code !== 'Escape') return;
      if (e.metaKey || e.ctrlKey || e.altKey) {
        // A browser or system shortcut. macOS also never reports the release
        // of keys held together with Cmd, so let go of everything.
        this.held.clear();
        return;
      }
      if (KEYS[e.code]) {
        e.preventDefault();
        this.held.add(e.code);
        this.tapped.add(e.code);
      }
      if (!e.repeat) onKey(e.code);
    });
    addEventListener('keyup', (e) => this.held.delete(e.code));
    addEventListener('blur', () => this.held.clear());
    canvas.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      this.lookX += e.movementX * 0.005;
      this.lookY += e.movementY * 0.004;
    });
    for (const end of ['pointerup', 'pointercancel']) canvas.addEventListener(end, () => (this.dragging = false));
  }

  /** The input for one tick. Short taps between ticks are not lost. */
  read(): Input {
    const input = noInput();
    for (const code of [...this.held, ...this.tapped]) input[KEYS[code]] = true;
    this.tapped.clear();
    const pad = this.pad();
    if (pad) {
      const down = (i: number) => pad.buttons[i]?.pressed ?? false;
      const [x = 0, y = 0] = pad.axes;
      const tilt = Math.hypot(x, y);
      input.forward ||= y < -0.35 || down(12);
      input.back ||= y > 0.5 || down(13);
      input.left ||= x < -0.35 || down(14);
      input.right ||= x > 0.35 || down(15);
      input.walk ||= down(5) || (tilt > 0.35 && tilt < 0.7);
      input.jump ||= down(0);
      input.action ||= down(2);
      input.throw ||= down(7) || down(4);
      input.roll ||= down(1);
    }
    return input;
  }

  /** Camera movement since the last call. */
  look(dt: number) {
    const pad = this.pad();
    const dead = (v = 0) => (Math.abs(v) > 0.18 ? v : 0);
    const px = dead(pad?.axes[2]);
    const py = dead(pad?.axes[3]);
    const out = { x: this.lookX + px * dt * 2.8, y: this.lookY + py * dt * 2, active: this.dragging || px !== 0 || py !== 0 };
    this.lookX = this.lookY = 0;
    return out;
  }

  private pad(): Gamepad | null {
    try {
      return navigator.getGamepads().find((p) => p?.connected && p.mapping === 'standard') ?? null;
    } catch {
      return null; // Blocked in some embedded pages.
    }
  }
}
