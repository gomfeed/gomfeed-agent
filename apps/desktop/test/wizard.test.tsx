import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import en from '../ui/i18n/en.json';
import vi_ from '../ui/i18n/vi.json';
import type { Bridge, FinishResult, ProfileLogin, WizardState } from '../ui/src/lib/bridge';
import { guessLang } from '../ui/src/lib/i18n';
import { NETWORKS_POLL_MS } from '../ui/src/steps';
import { Wizard } from '../ui/src/wizard';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function state(over: Partial<WizardState>): WizardState {
  return {
    lang: 'en',
    appVersion: '0.2.0',
    step: 'install',
    verdict: 'missing',
    source: null,
    engineVersion: null,
    profile: null,
    profileLogin: null,
    running: false,
    error: null,
    ...over,
  };
}

/** A bridge whose wizard_state answers come from a queue (the last one repeats) and whose events can be fired. */
function fakeBridge(states: WizardState[], over: Partial<Bridge> = {}) {
  const queue = [...states];
  const listeners: Record<string, (arg?: unknown) => void> = {};
  const on = (name: string) => async (cb: (arg?: unknown) => void) => {
    listeners[name] = cb;
    return () => delete listeners[name];
  };
  const bridge = {
    wizardState: vi.fn(async () => (queue.length > 1 ? queue.shift() : queue[0]) as WizardState),
    installEngine: vi.fn(async () => {}),
    login: vi.fn(async () => {}),
    reopenLoginPage: vi.fn(async () => true),
    cancel: vi.fn(async () => true),
    openProfile: vi.fn(async () => {}),
    profileStatus: vi.fn(async (): Promise<ProfileLogin | null> => null),
    finish: vi.fn(async (): Promise<FinishResult> => ({ checks: [], started: true })),
    openLink: vi.fn(async () => true),
    onInstallLog: on('install-log'),
    onLoginUrl: on('login-url'),
    onShown: on('wizard-shown'),
    close: vi.fn(async () => {}),
    ...over,
  } as unknown as Bridge;
  return { bridge, fire: (name: string, arg?: unknown) => listeners[name]?.(arg) };
}

function shape(value: unknown): unknown {
  if (Array.isArray(value)) return value.length;
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, shape(v)]));
  return typeof value;
}

describe('strings', () => {
  it('Vietnamese and English have the same keys', () => {
    expect(shape(en)).toEqual(shape(vi_));
  });

  it('the window guesses Vietnamese only for a Vietnamese system', () => {
    expect(guessLang('vi-VN')).toBe('vi');
    expect(guessLang('en-US')).toBe('en');
    expect(guessLang(undefined)).toBe('en');
  });
});

describe('wizard', () => {
  it('installs, then moves on to the step the app reports', async () => {
    const { bridge, fire } = fakeBridge([state({ step: 'install' }), state({ step: 'login', verdict: 'current' })]);
    let finishInstall!: () => void;
    vi.mocked(bridge.installEngine).mockImplementation(() => new Promise<void>((r) => (finishInstall = r)));
    render(<Wizard bridge={bridge} />);

    fireEvent.click(await screen.findByRole('button', { name: en.install.start }));
    expect(await screen.findByText(en.install.running)).toBeTruthy();
    act(() => fire('install-log', 'downloading gomfeed 0.2.0'));
    fireEvent.click(screen.getByRole('button', { name: en.app.showLog }));
    expect(await screen.findByText('downloading gomfeed 0.2.0')).toBeTruthy();

    await act(async () => finishInstall());
    expect(await screen.findByRole('heading', { name: en.login.title })).toBeTruthy();
    expect(bridge.installEngine).toHaveBeenCalledOnce();
  });

  it('offers the update wording when the engine is too old', async () => {
    const { bridge } = fakeBridge([state({ step: 'install', verdict: 'tooOld' })]);
    render(<Wizard bridge={bridge} />);
    expect(await screen.findByRole('button', { name: en.install.update })).toBeTruthy();
    expect(screen.getByText(en.install.updateBody)).toBeTruthy();
  });

  it('shows a failed install as one message with its action, the details folded', async () => {
    const { bridge } = fakeBridge([state({ step: 'install' })], {
      installEngine: vi.fn(async () => {
        throw { code: 'INSTALL_FAILED', key: 'download', action: 'retry', detail: 'curl: (6) could not resolve host' };
      }),
    });
    render(<Wizard bridge={bridge} />);
    fireEvent.click(await screen.findByRole('button', { name: en.install.start }));
    expect(await screen.findByText(en.errors.download)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: en.actions.retry }));
    await waitFor(() => expect(bridge.installEngine).toHaveBeenCalledTimes(2));
  });

  it('a login error offers to sign in again', async () => {
    const { bridge } = fakeBridge([state({ step: 'login', verdict: 'current' })], {
      login: vi.fn(async () => {
        throw { code: 'NEED_LOGIN', key: 'needLogin', action: 'loginAgain', detail: 'no answer' };
      }),
    });
    render(<Wizard bridge={bridge} />);
    fireEvent.click(await screen.findByRole('button', { name: en.login.start }));
    fireEvent.click(await screen.findByRole('button', { name: en.actions.loginAgain }));
    await waitFor(() => expect(bridge.login).toHaveBeenCalledTimes(2));
  });

  it('lets the member reopen the approval page while the login waits', async () => {
    const { bridge, fire } = fakeBridge([state({ step: 'login', verdict: 'current' })], { login: vi.fn(() => new Promise<void>(() => {})) });
    render(<Wizard bridge={bridge} />);
    fireEvent.click(await screen.findByRole('button', { name: en.login.start }));
    const reopen = await screen.findByRole('button', { name: en.login.reopen });
    expect((reopen as HTMLButtonElement).disabled).toBe(true);
    act(() => fire('login-url'));
    expect(await screen.findByText(en.login.waiting)).toBeTruthy();
    fireEvent.click(reopen);
    expect(bridge.reopenLoginPage).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: en.app.cancel }));
    expect(bridge.cancel).toHaveBeenCalledOnce();
  });

  it('reads the profile window every few seconds on the networks step, and continues once one is seen', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const networks = state({ step: 'networks', verdict: 'current', profile: 'Default', profileLogin: { name: 'Default', windowOpen: false, networks: null } });
    const { bridge } = fakeBridge([networks, state({ step: 'finish', verdict: 'current' })], {
      profileStatus: vi.fn(async () => ({ name: 'Default', windowOpen: true, networks: ['Facebook'] })),
    });
    render(<Wizard bridge={bridge} />);
    const next = await screen.findByRole('button', { name: en.app.continue });
    expect((next as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getAllByText(en.networks.unknown)).toHaveLength(5);

    await act(() => vi.advanceTimersByTimeAsync(NETWORKS_POLL_MS));
    expect(screen.getByText(en.networks.seen)).toBeTruthy();
    expect(screen.getAllByText(en.networks.notSeen)).toHaveLength(4);
    expect((next as HTMLButtonElement).disabled).toBe(false);

    fireEvent.click(next);
    expect(await screen.findByText(en.finish.ok)).toBeTruthy();
  });

  it('skipping the networks warns first, then asks the app to move on without them', async () => {
    const { bridge } = fakeBridge([state({ step: 'networks', verdict: 'current' })]);
    render(<Wizard bridge={bridge} />);
    fireEvent.click(await screen.findByRole('button', { name: en.networks.skip }));
    expect(screen.getByText(en.networks.skipWarning)).toBeTruthy();
    const confirm = screen.getAllByRole('button', { name: en.app.continue }).at(-1);
    if (!confirm) throw new Error('no confirm button');
    fireEvent.click(confirm);
    await waitFor(() => expect(bridge.wizardState).toHaveBeenLastCalledWith(true));
  });

  it('the last step checks by itself and lists what failed', async () => {
    const { bridge } = fakeBridge([state({ step: 'finish', verdict: 'current' })], {
      finish: vi.fn(async () => ({
        checks: [
          { name: 'hub', status: 'fail' as const, detail: 'gomfeed.com did not answer' },
          { name: 'chrome', status: 'warn' as const, detail: 'Chrome 120 is old' },
        ],
        started: false,
      })),
    });
    render(<Wizard bridge={bridge} />);
    expect(await screen.findByText(en.finish.failed)).toBeTruthy();
    expect(screen.getByText(/gomfeed.com did not answer/)).toBeTruthy();
    expect(screen.getByText(/Chrome 120 is old/)).toBeTruthy();
    expect(bridge.finish).toHaveBeenCalledOnce();
  });

  it('asks only to be moved to Applications when run from the disk image', async () => {
    const { bridge } = fakeBridge([state({ step: 'moveToApplications' })]);
    render(<Wizard bridge={bridge} />);
    expect(await screen.findByRole('heading', { name: en.move.title })).toBeTruthy();
    expect(screen.queryByRole('list', { name: en.app.title })).toBeNull();
  });

  it('speaks the language the app reports', async () => {
    const { bridge } = fakeBridge([state({ step: 'chrome', lang: 'vi' })]);
    render(<Wizard bridge={bridge} />);
    fireEvent.click(await screen.findByRole('button', { name: vi_.chrome.download }));
    expect(bridge.openLink).toHaveBeenCalledWith('chromeDownload');
  });

  it('reads the state again each time the window is shown', async () => {
    const { bridge, fire } = fakeBridge([state({ step: 'done', verdict: 'current', running: true })]);
    render(<Wizard bridge={bridge} />);
    await screen.findByText(en.finish.ok);
    const before = vi.mocked(bridge.wizardState).mock.calls.length;
    await act(async () => fire('wizard-shown'));
    expect(vi.mocked(bridge.wizardState).mock.calls.length).toBe(before + 1);
  });
});
