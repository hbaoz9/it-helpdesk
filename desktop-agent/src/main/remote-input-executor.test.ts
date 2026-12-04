import { describe, expect, it } from 'vitest';
import type { RemoteInputCommand } from '../shared/contracts.js';
import {
  RemoteInputExecutor,
  type NativeInputPort,
} from './remote-input-executor.js';

class FakeInputPort implements NativeInputPort {
  readonly events: unknown[][] = [];

  async move(x: number, y: number): Promise<void> {
    this.events.push(['move', x, y]);
  }

  async click(button: 'LEFT' | 'RIGHT' | 'MIDDLE'): Promise<void> {
    this.events.push(['click', button]);
  }

  async scroll(scrollX: number, scrollY: number): Promise<void> {
    this.events.push(['scroll', scrollX, scrollY]);
  }

  async pressKey(key: string): Promise<void> {
    this.events.push(['down', key]);
  }

  async releaseKey(key: string): Promise<void> {
    this.events.push(['up', key]);
  }

  async typeText(text: string): Promise<void> {
    this.events.push(['text', text]);
  }
}

const DISPLAY = {
  x: 100,
  y: 50,
  width: 800,
  height: 600,
  scaleFactor: 1.5,
};

function command(
  input: Partial<RemoteInputCommand> & Pick<RemoteInputCommand, 'kind'>,
): RemoteInputCommand {
  return {
    id: 'command-1',
    actorName: 'Technician',
    createdAt: Date.now(),
    ...input,
  };
}

describe('RemoteInputExecutor', () => {
  it('executes bounded pointer and keyboard commands, then releases held keys when locked', async () => {
    const nativeInput = new FakeInputPort();
    const executor = new RemoteInputExecutor(nativeInput);
    executor.enable();

    await executor.execute(
      command({ kind: 'MOVE', xRatio: 0.5, yRatio: 0.25 }),
      DISPLAY,
    );
    await executor.execute(
      command({
        kind: 'CLICK',
        xRatio: 1,
        yRatio: 1,
        button: 'RIGHT',
      }),
      DISPLAY,
    );
    await executor.execute(command({ kind: 'KEY_DOWN', key: 'ENTER' }), DISPLAY);

    await executor.lockAndRelease();
    expect(nativeInput.events).toEqual([
      ['move', 750, 300],
      ['move', 1350, 975],
      ['click', 'RIGHT'],
      ['down', 'ENTER'],
      ['up', 'ENTER'],
    ]);
    await expect(
      executor.execute(
        command({ kind: 'MOVE', xRatio: 0.5, yRatio: 0.5 }),
        DISPLAY,
      ),
    ).rejects.toThrow('locked');
  });

  it('types only printable bounded text and checks lock state between characters', async () => {
    const nativeInput = new FakeInputPort();
    const executor = new RemoteInputExecutor(nativeInput);
    executor.enable();

    await executor.execute(
      command({ kind: 'TYPE_TEXT', text: 'Hi!' }),
      DISPLAY,
    );
    expect(nativeInput.events).toEqual([
      ['text', 'H'],
      ['text', 'i'],
      ['text', '!'],
    ]);

    await expect(
      executor.execute(
        command({ kind: 'TYPE_TEXT', text: 'line\nbreak' }),
        DISPLAY,
      ),
    ).rejects.toThrow('invalid or unsupported remote input');
  });

  it('stops a text sequence after the in-flight character when control is revoked', async () => {
    let markStarted: () => void = () => {};
    let finishCharacter: () => void = () => {};
    const firstCharacterStarted = new Promise<void>((resolve) => {
      markStarted = resolve;
    });
    const characterGate = new Promise<void>((resolve) => {
      finishCharacter = resolve;
    });
    class BlockingInputPort extends FakeInputPort {
      override async typeText(text: string): Promise<void> {
        this.events.push(['text', text]);
        if (text === 'A') {
          markStarted();
          await characterGate;
        }
      }
    }

    const nativeInput = new BlockingInputPort();
    const executor = new RemoteInputExecutor(nativeInput);
    executor.enable();
    const execution = executor.execute(
      command({ kind: 'TYPE_TEXT', text: 'ABC' }),
      DISPLAY,
    );

    await firstCharacterStarted;
    await executor.lockAndRelease();
    finishCharacter();
    await expect(execution).rejects.toThrow('locked');
    expect(nativeInput.events).toEqual([['text', 'A']]);
  });

  it('rejects unknown keys and laser events at the OS input boundary', async () => {
    const executor = new RemoteInputExecutor(new FakeInputPort());
    executor.enable();

    await expect(
      executor.execute(
        { ...command({ kind: 'KEY_DOWN', key: 'A' }), key: 'META' },
        DISPLAY,
      ),
    ).rejects.toThrow('invalid or unsupported remote input');
    await expect(
      executor.execute(command({ kind: 'LASER' }), DISPLAY),
    ).rejects.toThrow('invalid or unsupported remote input');
  });
});
