/** The slice of a KeyboardEvent the chord needs, so it can be tested without a DOM. */
export interface KeyLike {
  key: string;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  metaKey: boolean;
}

export interface ChordTimers {
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

/** Hold this long (ms) to trigger. A normal Ctrl+Shift+key shortcut never gets close. */
export const CHORD_HOLD_MS = 500;

const isMod = (key: string) => key === 'Control' || key === 'Shift';

/**
 * Detects "hold Ctrl and Shift together, with nothing else, for half a second".
 * Any other key cancels it, so real shortcuts (Ctrl+Shift+T, Ctrl+Shift+I, …)
 * and typing capital letters with Ctrl never open the dialog by accident.
 */
export function createChord(
  onTrigger: () => void,
  holdMs = CHORD_HOLD_MS,
  timers: ChordTimers = { set: (fn, ms) => setTimeout(fn, ms), clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) },
) {
  let handle: unknown = null;
  const cancel = () => {
    if (handle !== null) timers.clear(handle);
    handle = null;
  };
  return {
    down(e: KeyLike) {
      if (!isMod(e.key)) return cancel(); // some other key joined the chord
      if (!e.ctrlKey || !e.shiftKey || e.altKey || e.metaKey) return cancel();
      handle ??= timers.set(() => { handle = null; onTrigger(); }, holdMs);
    },
    up(e: KeyLike) {
      if (isMod(e.key)) cancel();
    },
    reset: cancel,
  };
}
