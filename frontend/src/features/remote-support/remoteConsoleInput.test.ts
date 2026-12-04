import { describe, expect, it } from 'vitest';
import {
  getRemotePointerPosition,
  remoteKeyFromCode,
} from './remoteConsoleInput';

describe('remote console input mapping', () => {
  it('maps pointer coordinates to the image and ignores letterbox margins', () => {
    const bounds = { left: 0, top: 0, width: 1000, height: 600 };
    const mediaSize = { width: 1600, height: 900 };

    expect(
      getRemotePointerPosition(bounds, mediaSize, { x: 500, y: 300 }),
    ).toEqual({ xRatio: 0.5, yRatio: 0.5 });
    expect(
      getRemotePointerPosition(bounds, mediaSize, { x: 500, y: 10 }),
    ).toBeNull();
  });

  it('maps only supported keyboard codes to remote key names', () => {
    expect(remoteKeyFromCode('KeyA')).toBe('A');
    expect(remoteKeyFromCode('Digit7')).toBe('7');
    expect(remoteKeyFromCode('F12')).toBe('F12');
    expect(remoteKeyFromCode('Enter')).toBe('ENTER');
    expect(remoteKeyFromCode('ControlLeft')).toBeNull();
    expect(remoteKeyFromCode('F13')).toBeNull();
  });
});
