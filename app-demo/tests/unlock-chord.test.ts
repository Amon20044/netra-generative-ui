import test from 'node:test';
import assert from 'node:assert/strict';
import { createChord, CHORD_HOLD_MS, type KeyLike } from '../app/lib/unlock-chord.ts';

/** A manual clock so timing is exact. */
function setup() {
  let now = 0;
  let next = 1;
  const pending = new Map<number, { at: number; fn: () => void }>();
  const timers = {
    set: (fn: () => void, ms: number) => { const id = next++; pending.set(id, { at: now + ms, fn }); return id; },
    clear: (h: unknown) => { pending.delete(h as number); },
  };
  const advance = (ms: number) => {
    now += ms;
    for (const [id, t] of [...pending]) if (t.at <= now) { pending.delete(id); t.fn(); }
  };
  let fired = 0;
  const chord = createChord(() => { fired++; }, CHORD_HOLD_MS, timers);
  return { chord, advance, fired: () => fired, pending: () => pending.size };
}
const key = (k: string, mods: Partial<KeyLike> = {}): KeyLike => ({ key: k, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, ...mods });
const ctrl = (m: Partial<KeyLike> = {}) => key('Control', { ctrlKey: true, ...m });
const shift = (m: Partial<KeyLike> = {}) => key('Shift', { shiftKey: true, ...m });

test('holding Ctrl and Shift together for the full time triggers once, in either order', () => {
  for (const order of ['ctrl-first', 'shift-first']) {
    const t = setup();
    if (order === 'ctrl-first') { t.chord.down(ctrl()); t.chord.down(shift({ ctrlKey: true })); }
    else { t.chord.down(shift()); t.chord.down(ctrl({ shiftKey: true })); }
    t.advance(CHORD_HOLD_MS - 1);
    assert.equal(t.fired(), 0, `${order}: not before the hold time`);
    t.advance(1);
    assert.equal(t.fired(), 1, `${order}: fires at the hold time`);
    t.advance(5000);
    assert.equal(t.fired(), 1, `${order}: only once`);
  }
});

test('key auto-repeat of the held modifiers does not restart or double-fire', () => {
  const t = setup();
  t.chord.down(ctrl()); t.chord.down(shift({ ctrlKey: true }));
  t.advance(300);
  t.chord.down(ctrl({ shiftKey: true })); t.chord.down(shift({ ctrlKey: true })); // repeats
  t.advance(200);
  assert.equal(t.fired(), 1);
});

test('releasing either key early cancels', () => {
  for (const released of [ctrl({ shiftKey: true }), shift({ ctrlKey: true })]) {
    const t = setup();
    t.chord.down(ctrl()); t.chord.down(shift({ ctrlKey: true }));
    t.advance(200);
    t.chord.up(released);
    t.advance(2000);
    assert.equal(t.fired(), 0);
    assert.equal(t.pending(), 0);
  }
});

test('a real shortcut (Ctrl+Shift+T / I / typing a capital with Ctrl) never triggers', () => {
  for (const other of ['T', 'i', 'A', 'Enter', ' ']) {
    const t = setup();
    t.chord.down(ctrl()); t.chord.down(shift({ ctrlKey: true }));
    t.advance(100);
    t.chord.down(key(other, { ctrlKey: true, shiftKey: true }));
    t.advance(2000);
    assert.equal(t.fired(), 0, `Ctrl+Shift+${other}`);
  }
});

test('Ctrl or Shift alone, or with Alt/Cmd, does nothing; blur resets', () => {
  let t = setup();
  t.chord.down(ctrl()); t.advance(5000); assert.equal(t.fired(), 0);
  t = setup();
  t.chord.down(shift()); t.advance(5000); assert.equal(t.fired(), 0);
  t = setup();
  t.chord.down(ctrl()); t.chord.down(shift({ ctrlKey: true, altKey: true })); t.advance(5000); assert.equal(t.fired(), 0);
  t = setup();
  t.chord.down(ctrl()); t.chord.down(shift({ ctrlKey: true, metaKey: true })); t.advance(5000); assert.equal(t.fired(), 0);
  t = setup();
  t.chord.down(ctrl()); t.chord.down(shift({ ctrlKey: true })); t.chord.reset(); t.advance(5000); assert.equal(t.fired(), 0);
});

test('it can be triggered again after a release', () => {
  const t = setup();
  t.chord.down(ctrl()); t.chord.down(shift({ ctrlKey: true })); t.advance(CHORD_HOLD_MS);
  t.chord.up(shift({ ctrlKey: true })); t.chord.up(ctrl());
  t.chord.down(ctrl()); t.chord.down(shift({ ctrlKey: true })); t.advance(CHORD_HOLD_MS);
  assert.equal(t.fired(), 2);
});
