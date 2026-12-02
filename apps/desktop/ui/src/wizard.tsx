import { CheckIcon } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { type Action, asUiError, type Bridge, type FinishResult, type Step, type UiError, type WizardState } from './lib/bridge';
import { guessLang, STRINGS, StringsContext, useStrings } from './lib/i18n';
import {
  BrewStep,
  type Busy,
  ChromeStep,
  DoneStep,
  ErrorPanel,
  FinishStep,
  InstallStep,
  LoginStep,
  MoveStep,
  NetworksStep,
  Working,
} from './steps';

/** The five steps the member sees, and where each app step sits among them. */
const STEP_INDEX: Partial<Record<Step, number>> = { chrome: 0, install: 1, brewUpgrade: 1, login: 2, networks: 3, finish: 4, done: 4 };

export function Wizard({ bridge }: { bridge: Bridge }) {
  const [state, setState] = useState<WizardState | null>(null);
  const [busy, setBusy] = useState<Busy>('checking');
  const [error, setError] = useState<UiError | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const [loginWaiting, setLoginWaiting] = useState(false);
  // A ref, not state: the "window shown" listener is set up once and must read the latest choice.
  const networksSkipped = useRef(false);
  const [finished, setFinished] = useState<FinishResult | null>(null);
  const busyRef = useRef<Busy>(busy);
  busyRef.current = busy;

  const refresh = useCallback(async () => {
    setBusy((b) => b ?? 'checking');
    try {
      setState(await bridge.wizardState(networksSkipped.current));
    } catch (err) {
      setError(asUiError(err));
    } finally {
      setBusy((b) => (b === 'checking' ? null : b));
    }
  }, [bridge]);

  /** Runs one long action, then reads the state again. */
  const run = useCallback(
    async (kind: Exclude<Busy, null | 'checking'>, work: () => Promise<void>) => {
      if (busyRef.current && busyRef.current !== 'checking') return;
      setError(null);
      setBusy(kind);
      try {
        await work();
      } catch (err) {
        setError(asUiError(err));
      } finally {
        setBusy(null);
      }
      await refresh();
    },
    [refresh],
  );

  const install = useCallback(
    () =>
      run('install', async () => {
        setLog([]);
        await bridge.installEngine();
      }),
    [bridge, run],
  );
  const login = useCallback(
    () =>
      run('login', async () => {
        setLoginWaiting(false);
        try {
          await bridge.login();
        } finally {
          setLoginWaiting(false);
        }
      }),
    [bridge, run],
  );
  const finish = useCallback(
    () =>
      run('finish', async () => {
        setFinished(null);
        setFinished(await bridge.finish());
      }),
    [bridge, run],
  );

  useEffect(() => {
    void refresh();
    const subs = [
      bridge.onShown(() => {
        if (!busyRef.current) void refresh();
      }),
      bridge.onInstallLog((line) => setLog((l) => [...l.slice(-199), line])),
      bridge.onLoginUrl(() => setLoginWaiting(true)),
    ];
    return () => {
      for (const sub of subs) void sub.then((off) => off());
    };
  }, [bridge, refresh]);

  // The last step checks by itself once it is reached.
  const step = state?.step;
  useEffect(() => {
    if (step === 'finish' && !finished && !busyRef.current && !error) void finish();
  }, [step, finished, error, finish]);

  const act = (action: Action) => {
    switch (action) {
      case 'loginAgain':
        return login();
      case 'installChrome':
        return void bridge.openLink('chromeDownload');
      case 'reinstall':
        return install();
      case 'openLogs':
        return void bridge.openLink('logs');
      case 'retry':
        setError(null);
        if (step === 'install') return install();
        if (step === 'login') return login();
        if (step === 'finish') return finish();
        return refresh();
    }
  };

  const s = STRINGS[state?.lang ?? guessLang(navigator.language)];
  const shownError = error ?? state?.error ?? null;
  const index = step ? STEP_INDEX[step] : undefined;

  return (
    <StringsContext.Provider value={s}>
      <main className="flex min-h-svh flex-col gap-5 bg-background px-8 pt-7 pb-6">
        <header className="flex flex-col gap-1">
          <h1 className="text-h1 font-semibold tracking-tight">{s.app.title}</h1>
          <p className="text-muted-foreground">{s.app.subtitle}</p>
        </header>
        {index !== undefined && <Stepper current={index} done={step === 'done'} />}
        <Card className="flex-1">
          <CardContent className="flex flex-col gap-4">
            {!state ? (
              <Working text={s.app.working} />
            ) : (
              <>
                {step === 'moveToApplications' && <MoveStep />}
                {step === 'chrome' && <ChromeStep busy={busy} onDownload={() => void bridge.openLink('chromeDownload')} onRetry={() => void refresh()} />}
                {step === 'install' && (
                  <InstallStep verdict={state.verdict} busy={busy} log={log} onInstall={install} onCancel={() => void bridge.cancel()} />
                )}
                {step === 'brewUpgrade' && <BrewStep busy={busy} onRetry={() => void refresh()} />}
                {step === 'login' && (
                  <LoginStep
                    busy={busy}
                    waiting={loginWaiting}
                    onLogin={login}
                    onReopen={() => void bridge.reopenLoginPage()}
                    onCancel={() => void bridge.cancel()}
                  />
                )}
                {step === 'networks' && (
                  <NetworksStep
                    bridge={bridge}
                    initial={state.profileLogin}
                    busy={busy}
                    onError={setError}
                    onContinue={() => void refresh()}
                    onSkip={() => {
                      networksSkipped.current = true;
                      void refresh();
                    }}
                  />
                )}
                {(step === 'finish' || (step === 'done' && finished)) && <FinishStep busy={busy} result={finished} onRetry={finish} onClose={() => void bridge.close()} />}
                {step === 'done' && !finished && <DoneStep onOpenHub={() => void bridge.openLink('hub')} onClose={() => void bridge.close()} />}
                {shownError && busy !== 'install' && <ErrorPanel error={shownError} busy={busy} onAction={act} />}
              </>
            )}
          </CardContent>
        </Card>
        {state && <p className="text-right text-xs text-subtle">Gomfeed {state.appVersion}</p>}
      </main>
    </StringsContext.Provider>
  );
}

function Stepper({ current, done }: { current: number; done: boolean }) {
  const s = useStrings();
  return (
    <ol className="flex items-center gap-2" aria-label={s.app.title}>
      {s.app.steps.map((label, i) => {
        const complete = i < current || done;
        const active = i === current && !done;
        return (
          <li key={label} className="flex flex-1 items-center gap-2" aria-current={active ? 'step' : undefined}>
            <span
              className={cn(
                'flex size-6 shrink-0 items-center justify-center rounded-full border text-xs font-medium tabular-nums',
                complete && 'border-transparent bg-primary text-primary-foreground',
                active && 'border-primary text-foreground',
                !complete && !active && 'text-muted-foreground',
              )}
            >
              {complete ? <CheckIcon className="size-3.5" aria-hidden /> : i + 1}
            </span>
            <span className={cn('truncate text-xs', active ? 'font-medium text-foreground' : 'text-muted-foreground')}>{label}</span>
          </li>
        );
      })}
    </ol>
  );
}
