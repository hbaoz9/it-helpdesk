import type { RemoteInputKey } from '../../shared/api/types';

const REMOTE_KEY_BY_CODE: Record<string, RemoteInputKey> = {
  Enter: 'ENTER',
  Tab: 'TAB',
  Escape: 'ESC',
  Space: 'SPACE',
  Backspace: 'BACKSPACE',
  Delete: 'DELETE',
  Insert: 'INSERT',
  Home: 'HOME',
  End: 'END',
  PageUp: 'PAGEUP',
  PageDown: 'PAGEDOWN',
  ArrowUp: 'ARROWUP',
  ArrowDown: 'ARROWDOWN',
  ArrowLeft: 'ARROWLEFT',
  ArrowRight: 'ARROWRIGHT',
};

export function remoteKeyFromCode(code: string): RemoteInputKey | null {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3) as RemoteInputKey;
  if (/^Digit[0-9]$/.test(code)) return code.slice(5) as RemoteInputKey;
  if (/^F(?:[1-9]|1[0-2])$/.test(code)) return code as RemoteInputKey;
  return REMOTE_KEY_BY_CODE[code] ?? null;
}

export function getRemotePointerPosition(
  bounds: {
    left: number;
    top: number;
    width: number;
    height: number;
  },
  mediaSize: { width: number; height: number },
  pointer: { x: number; y: number },
): { xRatio: number; yRatio: number } | null {
  if (
    bounds.width <= 0 ||
    bounds.height <= 0 ||
    mediaSize.width <= 0 ||
    mediaSize.height <= 0
  ) {
    return null;
  }

  const aspectRatio = mediaSize.width / mediaSize.height;
  let left = bounds.left;
  let top = bounds.top;
  let width = bounds.width;
  let height = bounds.height;
  if (width / height > aspectRatio) {
    width = height * aspectRatio;
    left += (bounds.width - width) / 2;
  } else {
    height = width / aspectRatio;
    top += (bounds.height - height) / 2;
  }

  const x = pointer.x - left;
  const y = pointer.y - top;
  if (x < 0 || y < 0 || x > width || y > height) return null;
  return { xRatio: x / width, yRatio: y / height };
}
