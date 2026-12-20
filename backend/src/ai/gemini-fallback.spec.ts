import { EventEmitter } from 'node:events';
import { ApiError, type GoogleGenAI } from '@google/genai';
import type { Response } from 'express';
import { AiController } from './ai.controller.js';
import { AiService } from './ai.service.js';
import type { AuthenticatedRequest } from '../auth/auth.types.js';
import { GeminiProvider } from './gemini.provider.js';

const description = 'Máy tính không kết nối được mạng Wi-Fi của công ty từ sáng nay.';
const result = {
  summary: 'Máy tính không kết nối được mạng.',
  quickChecks: ['Kiểm tra Wi-Fi đã bật.', 'Kiểm tra cáp mạng.'],
  suggestedTitle: 'Không kết nối được mạng công ty',
  suggestedDescription: description,
  escalationAdvice: 'Liên hệ IT nếu sự cố tiếp diễn.',
};
const success = { text: JSON.stringify(result) };
const transient = () => new ApiError({ status: 503, message: 'unavailable' });
const generate = vi.fn();
class StubProvider extends GeminiProvider {
  protected createClient(): GoogleGenAI {
    return { models: { generateContent: generate } } as unknown as GoogleGenAI;
  }
}

beforeEach(() => {
  generate.mockReset();
  vi.stubEnv('GEMINI_API_KEY', 'mock-key');
  vi.stubEnv('GEMINI_MODEL', 'primary-model');
  vi.stubEnv('GEMINI_FALLBACK_ENABLED', 'true');
  vi.stubEnv('GEMINI_FALLBACK_MODEL', 'secondary-model');
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('D06 controlled fallback (no network or database)', () => {
  it('makes only two HTTP attempts through the SDK and does not retry a secondary 429', async () => {
    const makeError = (status: number) => Response.json({ error: { code: status } }, { status });
    const fetchMock = vi.fn()
      .mockRejectedValue(new Error('Unexpected provider request'))
      .mockResolvedValueOnce(makeError(503))
      .mockResolvedValueOnce(makeError(429));
    vi.stubGlobal('fetch', fetchMock);

    await expect(new GeminiProvider().assist(description)).rejects.toMatchObject({ status: 429 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][0]).toContain('/models/primary-model:generateContent');
    expect(fetchMock.mock.calls[1][0]).toContain('/models/secondary-model:generateContent');
  });

  it('uses the secondary model only on an eligible transient error', async () => {
    generate.mockRejectedValueOnce(transient()).mockResolvedValueOnce(success);
    await expect(new StubProvider().assist(description)).resolves.toEqual(result);
    expect(generate).toHaveBeenCalledTimes(2);
    expect(generate.mock.calls.map(([input]) => input.model)).toEqual(['primary-model', 'secondary-model']);
    for (const [input] of generate.mock.calls) {
      expect(input.config.httpOptions.retryOptions.attempts).toBe(1);
      expect(input.config.abortSignal).toBeInstanceOf(AbortSignal);
    }
  });

  it('never calls fallback after primary success', async () => {
    generate.mockResolvedValue(success);
    await new StubProvider().assist(description);
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it('requires explicit opt-in even when a secondary model is configured', async () => {
    vi.stubEnv('GEMINI_FALLBACK_ENABLED', 'false');
    generate.mockRejectedValue(transient());
    await expect(new StubProvider().assist(description)).rejects.toMatchObject({ status: 503 });
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it.each([400, 401, 403, 404, 429])('does not retry HTTP %s', async (status) => {
    generate.mockRejectedValue(new ApiError({ status, message: 'sensitive provider details' }));
    await expect(new StubProvider().assist(description)).rejects.toThrow();
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it.each(['', 'primary-model'])('rejects invalid fallback configuration %j before calling', async (model) => {
    vi.stubEnv('GEMINI_FALLBACK_MODEL', model);
    await expect(new StubProvider().assist(description)).rejects.toMatchObject({ status: 503 });
    expect(generate).not.toHaveBeenCalled();
  });

  it('never makes a third call', async () => {
    generate.mockRejectedValue(transient());
    await expect(new StubProvider().assist(description)).rejects.toMatchObject({ status: 503 });
    expect(generate).toHaveBeenCalledTimes(2);
  });

  it.each(['', '{bad json', JSON.stringify({ ...result, quickChecks: [] })])('rejects invalid output without fallback (%j)', async (text) => {
    generate.mockResolvedValue({ text });
    await expect(new StubProvider().assist(description)).rejects.toMatchObject({ status: 502 });
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it('does not start when already cancelled', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(new StubProvider().assist(description, controller.signal)).rejects.toMatchObject({ status: 499 });
    expect(generate).not.toHaveBeenCalled();
  });

  it('cancels a pending call without waiting or falling back', async () => {
    const controller = new AbortController();
    generate.mockImplementation(() => new Promise(() => {}));
    const pending = new StubProvider().assist(description, controller.signal);
    const check = expect(pending).rejects.toMatchObject({ status: 499 });
    controller.abort();
    await check;
    expect(generate).toHaveBeenCalledTimes(1);
    expect(generate.mock.calls[0][0].config.abortSignal.aborted).toBe(true);
  });

  it('never falls back on a provider AbortError', async () => {
    generate.mockRejectedValue(new DOMException('cancelled', 'AbortError'));
    await expect(new StubProvider().assist(description)).rejects.toMatchObject({ status: 499 });
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it('shares the 30 second deadline across both calls', async () => {
    vi.useFakeTimers();
    generate.mockImplementationOnce(() => new Promise((_resolve, reject) => {
      setTimeout(() => reject(transient()), 12000);
    })).mockImplementationOnce(() => new Promise(() => {}));
    const pending = new StubProvider().assist(description);
    const check = expect(pending).rejects.toMatchObject({ status: 504 });
    await vi.advanceTimersByTimeAsync(12000);
    expect(generate).toHaveBeenCalledTimes(2);
    expect(generate.mock.calls[1][0].config.httpOptions.timeout).toBe(18000);
    await vi.advanceTimersByTimeAsync(18000);
    await check;
    expect(generate).toHaveBeenCalledTimes(2);
  });

  it('enforces the deadline even if the SDK ignores abort', async () => {
    vi.useFakeTimers();
    generate.mockImplementation(() => new Promise(() => {}));
    const pending = new StubProvider().assist(description);
    const check = expect(pending).rejects.toMatchObject({ status: 504 });
    await vi.advanceTimersByTimeAsync(30000);
    await check;
    expect(generate).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('charges fallback as one user request and expires the hourly quota', async () => {
    vi.useFakeTimers();
    const provider = new StubProvider();
    const service = new AiService(provider);
    for (let i = 0; i < 10; i++) {
      generate.mockRejectedValueOnce(transient()).mockResolvedValueOnce(success);
      await service.assist('requester-a', description);
    }
    expect(generate).toHaveBeenCalledTimes(20);
    expect(() => service.assist('requester-a', description)).toThrow('10 lượt');
    generate.mockResolvedValue(success);
    await expect(service.assist('requester-b', description)).resolves.toEqual(result);
    await vi.advanceTimersByTimeAsync(3600000);
    await expect(service.assist('requester-a', description)).resolves.toEqual(result);
  });

  it('propagates response disconnect cancellation and removes its listener', async () => {
    const response = Object.assign(new EventEmitter(), { writableEnded: false, destroyed: false });
    const provider = { assist: vi.fn(async (_description: string, signal?: AbortSignal) => {
      response.emit('close');
      expect(signal?.aborted).toBe(true);
      return result;
    }) };
    const controller = new AiController(new AiService(provider));
    await controller.assist({ user: { id: 'mock-user' }, destroyed: false } as AuthenticatedRequest,
      { description }, response as unknown as Response);
    expect(response.listenerCount('close')).toBe(0);
  });
});
