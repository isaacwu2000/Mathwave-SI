import { afterEach, expect, test, vi } from 'vitest';
import { AccountBoundary } from './account-boundary.tsx';

const effects = vi.hoisted(() => [] as Array<() => void | (() => void)>);
const setters = vi.hoisted(() => [] as ReturnType<typeof vi.fn>[]);
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  useEffect: (effect: () => void | (() => void)) => effects.push(effect),
  useRef: (current: unknown) => ({ current }),
  useState: (value: unknown) => {
    const set = vi.fn();
    setters.push(set);
    return [value, set];
  },
}));
vi.mock('next/link', () => ({ default: () => null }));
vi.mock('./usage-limit-dialog.tsx', () => ({ UsageLimitDialog: () => null }));
vi.mock('../runtime/client.ts', () => ({ completeGoogleSignIn: vi.fn() }));

afterEach(() => {
  effects.length = 0;
  setters.length = 0;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test('refreshes each visible minute, on return and on account change; stops after unmount', async () => {
  vi.useFakeTimers();
  const page = Object.assign(new EventTarget(), { hidden: false });
  const browser = Object.assign(new EventTarget(), {
    location: { search: '' },
  });
  const fetch = vi.fn(async () => ({ ok: true, json: async () => ({}) }));
  vi.stubGlobal('document', page);
  vi.stubGlobal('window', browser);
  vi.stubGlobal('fetch', fetch);

  AccountBoundary({ children: null });
  const unmount = effects[0]();
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch.mock.calls[0]).toEqual([
    '/api/account',
    { method: 'POST', cache: 'no-store' },
  ]);
  await vi.advanceTimersByTimeAsync(59000);
  expect(fetch).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1000);
  expect(fetch).toHaveBeenCalledTimes(2);

  page.hidden = true;
  page.dispatchEvent(new Event('visibilitychange'));
  await vi.advanceTimersByTimeAsync(180000);
  expect(fetch).toHaveBeenCalledTimes(2);
  page.hidden = false;
  page.dispatchEvent(new Event('visibilitychange'));
  expect(fetch).toHaveBeenCalledTimes(3);

  browser.dispatchEvent(
    Object.assign(new Event('storage'), { key: 'mathwave-account-change' }),
  );
  expect(fetch).toHaveBeenCalledTimes(4);
  expect(fetch.mock.calls[3]).toEqual([
    '/api/account',
    { method: 'POST', cache: 'no-store' },
  ]);
  unmount?.();
  await vi.advanceTimersByTimeAsync(60000);
  page.dispatchEvent(new Event('visibilitychange'));
  browser.dispatchEvent(
    Object.assign(new Event('storage'), { key: 'mathwave-account-change' }),
  );
  expect(fetch).toHaveBeenCalledTimes(4);
});

test.each([200, 401, 503])(
  'ignores a pre-change account read that finishes with HTTP %i',
  async (oldStatus) => {
    vi.useFakeTimers();
    const page = Object.assign(new EventTarget(), { hidden: false });
    const browser = Object.assign(new EventTarget(), {
      location: { search: '' },
    });
    let finishOldRead!: (response: Response) => void;
    const oldRead = new Promise<Response>((resolve) => {
      finishOldRead = resolve;
    });
    const current = { identity: { owner: 'current-account' } };
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({ identity: { owner: 'initial-account' } }),
      )
      .mockReturnValueOnce(oldRead)
      .mockResolvedValueOnce(Response.json(current));
    vi.stubGlobal('document', page);
    vi.stubGlobal('window', browser);
    vi.stubGlobal('fetch', fetch);

    AccountBoundary({ children: null });
    const unmount = effects[0]();
    try {
      await vi.advanceTimersByTimeAsync(0);
      page.dispatchEvent(new Event('visibilitychange'));
      browser.dispatchEvent(
        Object.assign(new Event('storage'), { key: 'mathwave-account-change' }),
      );
      await vi.advanceTimersByTimeAsync(0);
      expect(fetch).toHaveBeenCalledTimes(3);
      expect(setters[0]).toHaveBeenLastCalledWith(current);
      setters[0].mockClear();
      setters[1].mockClear();

      finishOldRead(
        Response.json(
          {
            identity: { owner: 'previous-account' },
            error: 'Previous request failed.',
          },
          { status: oldStatus },
        ),
      );
      await vi.advanceTimersByTimeAsync(0);
      expect(setters[0]).not.toHaveBeenCalled();
      expect(setters[1]).not.toHaveBeenCalled();
    } finally {
      unmount?.();
    }
  },
);
