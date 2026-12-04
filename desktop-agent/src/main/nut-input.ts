import { Button, Key, Point, keyboard, mouse } from '@nut-tree-fork/nut-js';
import type { RemoteKeyName } from '../shared/contracts.js';
import type { NativeInputPort } from './remote-input-executor.js';

const KEY_MAP: Record<RemoteKeyName, Key> = {
  A: Key.A,
  B: Key.B,
  C: Key.C,
  D: Key.D,
  E: Key.E,
  F: Key.F,
  G: Key.G,
  H: Key.H,
  I: Key.I,
  J: Key.J,
  K: Key.K,
  L: Key.L,
  M: Key.M,
  N: Key.N,
  O: Key.O,
  P: Key.P,
  Q: Key.Q,
  R: Key.R,
  S: Key.S,
  T: Key.T,
  U: Key.U,
  V: Key.V,
  W: Key.W,
  X: Key.X,
  Y: Key.Y,
  Z: Key.Z,
  '0': Key.Num0,
  '1': Key.Num1,
  '2': Key.Num2,
  '3': Key.Num3,
  '4': Key.Num4,
  '5': Key.Num5,
  '6': Key.Num6,
  '7': Key.Num7,
  '8': Key.Num8,
  '9': Key.Num9,
  ENTER: Key.Enter,
  TAB: Key.Tab,
  ESC: Key.Escape,
  SPACE: Key.Space,
  BACKSPACE: Key.Backspace,
  DELETE: Key.Delete,
  INSERT: Key.Insert,
  HOME: Key.Home,
  END: Key.End,
  PAGEUP: Key.PageUp,
  PAGEDOWN: Key.PageDown,
  ARROWUP: Key.Up,
  ARROWDOWN: Key.Down,
  ARROWLEFT: Key.Left,
  ARROWRIGHT: Key.Right,
  F1: Key.F1,
  F2: Key.F2,
  F3: Key.F3,
  F4: Key.F4,
  F5: Key.F5,
  F6: Key.F6,
  F7: Key.F7,
  F8: Key.F8,
  F9: Key.F9,
  F10: Key.F10,
  F11: Key.F11,
  F12: Key.F12,
};

const BUTTON_MAP = {
  LEFT: Button.LEFT,
  RIGHT: Button.RIGHT,
  MIDDLE: Button.MIDDLE,
} as const;

export class NutJsInputPort implements NativeInputPort {
  async move(x: number, y: number): Promise<void> {
    await mouse.setPosition(new Point(x, y));
  }

  async click(button: 'LEFT' | 'RIGHT' | 'MIDDLE'): Promise<void> {
    await mouse.click(BUTTON_MAP[button]);
  }

  async scroll(scrollX: number, scrollY: number): Promise<void> {
    if (scrollX < 0) await mouse.scrollLeft(Math.abs(scrollX));
    if (scrollX > 0) await mouse.scrollRight(scrollX);
    if (scrollY < 0) await mouse.scrollUp(Math.abs(scrollY));
    if (scrollY > 0) await mouse.scrollDown(scrollY);
  }

  async pressKey(key: RemoteKeyName): Promise<void> {
    await keyboard.pressKey(KEY_MAP[key]);
  }

  async releaseKey(key: RemoteKeyName): Promise<void> {
    await keyboard.releaseKey(KEY_MAP[key]);
  }

  async typeText(text: string): Promise<void> {
    await keyboard.type(...Array.from(text));
  }
}
