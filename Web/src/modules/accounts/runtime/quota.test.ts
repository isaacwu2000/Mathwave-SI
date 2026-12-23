import { afterEach, expect, test, vi } from 'vitest';
import { meteredGraph, quotaStore } from './quota.ts';

vi.mock('cloudflare:workers', () => ({ env: {} }));

vi.mock('../repo/database.ts', () => ({
  accountDatabase: () => async () => [],
}));
afterEach(() => vi.restoreAllMocks());

test.each(['complete', 'fail', 'close'] as const)(
  'settles a metered graph exactly once when the consumer sees %s',
  async (outcome) => {
    const access = {
      owner: 'owner',
      period: 'trial',
      ip: null,
      ipPeriod: null,
    };
    const reserve = vi.spyOn(quotaStore, 'reserve').mockResolvedValue({
      id: 'grant',
      milliseconds: 15000,
    });
    const settle = vi.spyOn(quotaStore, 'settle').mockResolvedValue(undefined);
    const controller = new AbortController();
    const failure = new Error('Provider failed');
    const stream = meteredGraph(
      controller.signal,
      access,
      async function* (signal, record) {
        expect(signal.aborted).toBe(false);
        record({ tokens: 2 });
        yield 'command';
        if (outcome === 'fail') throw failure;
      },
    );

    expect(reserve).not.toHaveBeenCalled();
    expect(await stream.next()).toMatchObject({
      value: 'command',
      done: false,
    });
    expect(reserve).toHaveBeenCalledExactlyOnceWith(
      'owner',
      'trial',
      null,
      null,
      15000,
      'graph',
    );
    expect(settle).not.toHaveBeenCalled();
    if (outcome === 'fail') await expect(stream.next()).rejects.toBe(failure);
    else if (outcome === 'close')
      expect((await stream.return(undefined)).done).toBe(true);
    else expect((await stream.next()).done).toBe(true);
    await stream.return(undefined);
    expect(settle).toHaveBeenCalledExactlyOnceWith(
      'grant',
      expect.any(Number),
      [{ tokens: 2 }],
    );
  },
);
