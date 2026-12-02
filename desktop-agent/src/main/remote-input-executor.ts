import {
  REMOTE_KEY_NAMES,
  type DisplayTarget,
  type RemoteInputCommand,
  type RemoteKeyName,
} from '../shared/contracts.js';

export interface NativeInputPort {
  move(x: number, y: number): Promise<void>;
  click(button: 'LEFT' | 'RIGHT' | 'MIDDLE'): Promise<void>;
  scroll(scrollX: number, scrollY: number): Promise<void>;
  pressKey(key: RemoteKeyName): Promise<void>;
  releaseKey(key: RemoteKeyName): Promise<void>;
  typeText(text: string): Promise<void>;
}

function containsControlCharacters(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

function isRemoteInputCommand(
  value: unknown,
): value is RemoteInputCommand {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const record = value as Record<string, unknown>;
  const hasPosition =
    typeof record.xRatio === 'number' &&
    record.xRatio >= 0 &&
    record.xRatio <= 1 &&
    typeof record.yRatio === 'number' &&
    record.yRatio >= 0 &&
    record.yRatio <= 1;

  switch (record.kind) {
    case 'MOVE':
      return hasPosition;
    case 'CLICK':
      return (
        hasPosition &&
        (record.button === 'LEFT' ||
          record.button === 'RIGHT' ||
          record.button === 'MIDDLE')
      );
    case 'SCROLL':
      return (
        hasPosition &&
        typeof record.scrollX === 'number' &&
        Number.isInteger(record.scrollX) &&
        Math.abs(record.scrollX) <= 100 &&
        typeof record.scrollY === 'number' &&
        Number.isInteger(record.scrollY) &&
        Math.abs(record.scrollY) <= 100 &&
        (record.scrollX !== 0 || record.scrollY !== 0)
      );
    case 'KEY_DOWN':
    case 'KEY_UP':
      return (
        typeof record.key === 'string' &&
        REMOTE_KEY_NAMES.includes(record.key as RemoteKeyName)
      );
    case 'TYPE_TEXT':
      return (
        typeof record.text === 'string' &&
        record.text.length > 0 &&
        record.text.length <= 256 &&
        !containsControlCharacters(record.text)
      );
    default:
      return false;
  }
}

export class RemoteInputExecutor {
  private enabled = false;
  private generation = 0;
  private readonly heldKeys = new Set<RemoteKeyName>();
  private readonly allowedKeys = new Set<string>(REMOTE_KEY_NAMES);

  constructor(private readonly nativeInput: NativeInputPort) {}

  enable(): void {
    this.enabled = true;
    this.generation += 1;
  }

  async lockAndRelease(): Promise<void> {
    this.enabled = false;
    this.generation += 1;
    const releaseErrors: Error[] = [];

    for (const key of this.heldKeys) {
      try {
        await this.nativeInput.releaseKey(key);
        this.heldKeys.delete(key);
      } catch (error) {
        releaseErrors.push(
          error instanceof Error ? error : new Error(String(error)),
        );
      }
    }

    if (releaseErrors.length > 0) {
      throw new AggregateError(
        releaseErrors,
        `Could not release ${releaseErrors.length} held remote key(s)`,
      );
    }
  }

  async execute(
    input: unknown,
    display: DisplayTarget,
  ): Promise<void> {
    if (!isRemoteInputCommand(input)) {
      throw new Error('Rejected invalid or unsupported remote input.');
    }
    const command = input;
    const generation = this.generation;
    this.assertEnabled(generation);

    switch (command.kind) {
      case 'MOVE':
        await this.move(command, display);
        return;
      case 'CLICK':
        await this.move(command, display);
        this.assertEnabled(generation);
        await this.nativeInput.click(this.requireButton(command.button));
        return;
      case 'SCROLL':
        await this.move(command, display);
        this.assertEnabled(generation);
        await this.nativeInput.scroll(
          this.requireScroll(command.scrollX),
          this.requireScroll(command.scrollY),
        );
        return;
      case 'KEY_DOWN': {
        const key = this.requireKey(command.key);
        if (this.heldKeys.has(key)) return;
        this.heldKeys.add(key);
        try {
          await this.nativeInput.pressKey(key);
        } catch (error) {
          this.heldKeys.delete(key);
          throw error;
        }
        if (!this.enabled || generation !== this.generation) {
          await this.nativeInput.releaseKey(key);
          this.heldKeys.delete(key);
        }
        return;
      }
      case 'KEY_UP': {
        const key = this.requireKey(command.key);
        if (!this.heldKeys.has(key)) return;
        await this.nativeInput.releaseKey(key);
        this.heldKeys.delete(key);
        return;
      }
      case 'TYPE_TEXT':
        if (
          typeof command.text !== 'string' ||
          command.text.length < 1 ||
          command.text.length > 256 ||
          containsControlCharacters(command.text)
        ) {
          throw new Error('Rejected invalid remote text input.');
        }
        for (const character of command.text) {
          this.assertEnabled(generation);
          await this.nativeInput.typeText(character);
        }
        return;
      case 'LASER':
        throw new Error('Laser pointer events are not OS input commands.');
    }
  }

  private async move(
    command: RemoteInputCommand,
    display: DisplayTarget,
  ): Promise<void> {
    if (
      typeof command.xRatio !== 'number' ||
      typeof command.yRatio !== 'number' ||
      command.xRatio < 0 ||
      command.xRatio > 1 ||
      command.yRatio < 0 ||
      command.yRatio > 1
    ) {
      throw new Error('Rejected remote input with invalid screen position.');
    }
    const x = Math.round(
      (display.x + command.xRatio * display.width) * display.scaleFactor,
    );
    const y = Math.round(
      (display.y + command.yRatio * display.height) * display.scaleFactor,
    );
    const generation = this.generation;
    this.assertEnabled(generation);
    await this.nativeInput.move(x, y);
  }

  private assertEnabled(generation: number): void {
    if (!this.enabled || generation !== this.generation) {
      throw new Error('Remote control is currently locked.');
    }
  }

  private requireButton(
    button: RemoteInputCommand['button'],
  ): 'LEFT' | 'RIGHT' | 'MIDDLE' {
    if (button !== 'LEFT' && button !== 'RIGHT' && button !== 'MIDDLE') {
      throw new Error('Rejected remote click with an invalid button.');
    }
    return button;
  }

  private requireScroll(value: number | undefined): number {
    if (
      typeof value !== 'number' ||
      !Number.isInteger(value) ||
      Math.abs(value) > 100
    ) {
      throw new Error('Rejected remote scroll with an invalid amount.');
    }
    return value;
  }

  private requireKey(key: RemoteKeyName | undefined): RemoteKeyName {
    if (typeof key !== 'string' || !this.allowedKeys.has(key)) {
      throw new Error('Rejected remote key outside the allowed key list.');
    }
    return key as RemoteKeyName;
  }
}
