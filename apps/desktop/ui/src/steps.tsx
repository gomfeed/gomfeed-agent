import { CheckIcon, ChevronDownIcon, CircleAlertIcon, MinusIcon, TriangleAlertIcon } from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Spinner } from '@/components/ui/spinner';
import { type Action, asUiError, type Bridge, type FinishResult, type ProfileLogin, type UiError, type Verdict } from './lib/bridge';
import { errorText, useStrings } from './lib/i18n';

/** What runs now; the buttons that would start something else are off meanwhile. */
export type Busy = null | 'checking' | 'install' | 'login' | 'finish';

/** The networks the agent recognizes a login for, in its own order (apps/agent doctor.ts). */
export const NETWORKS = ['Facebook', 'Instagram', 'Threads', 'X', 'Reddit'] as const;
/** The networks step reads the profile's window this often while it is on screen. */
export const NETWORKS_POLL_MS = 3000;

export function Working({ text }: { text: string }) {
  return (
    <p className="flex items-center gap-2 text-muted-foreground">
      <Spinner aria-label={text} />
      {text}
    </p>
  );
}

function StepBody({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-h2 font-semibold tracking-tight">{title}</h2>
      {children}
    </section>
  );
}

function Buttons({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-2">{children}</div>;
}

export function MoveStep() {
  const s = useStrings();
  return (
    <StepBody title={s.move.title}>
      <p>{s.move.body}</p>
    </StepBody>
  );
}

export function ChromeStep({ busy, onDownload, onRetry }: { busy: Busy; onDownload: () => void; onRetry: () => void }) {
  const s = useStrings();
  return (
    <StepBody title={s.chrome.title}>
      <p>{s.chrome.body}</p>
      <Buttons>
        <Button onClick={onDownload}>{s.chrome.download}</Button>
        <Button variant="outline" disabled={busy !== null} onClick={onRetry}>
          {s.app.retry}
        </Button>
      </Buttons>
    </StepBody>
  );
}

export function InstallStep(props: { verdict: Verdict; busy: Busy; log: string[]; onInstall: () => void; onCancel: () => void }) {
  const s = useStrings();
  const update = props.verdict === 'tooOld' || props.verdict === 'older';
  const installing = props.busy === 'install';
  return (
    <StepBody title={s.install.title}>
      <p>{update ? s.install.updateBody : s.install.body}</p>
      {installing ? (
        <>
          <Working text={s.install.running} />
          <Buttons>
            <Button variant="outline" onClick={props.onCancel}>
              {s.app.cancel}
            </Button>
          </Buttons>
        </>
      ) : (
        <Buttons>
          <Button disabled={props.busy !== null} onClick={props.onInstall}>
            {update ? s.install.update : s.install.start}
          </Button>
        </Buttons>
      )}
      {props.log.length > 0 && <LogLines lines={props.log} />}
    </StepBody>
  );
}

function LogLines({ lines }: { lines: string[] }) {
  const s = useStrings();
  const [open, setOpen] = useState(false);
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger render={<Button variant="ghost" size="sm" />}>
        <ChevronDownIcon className={open ? 'rotate-180' : undefined} aria-hidden />
        {open ? s.app.hideLog : s.app.showLog}
      </CollapsibleTrigger>
      <CollapsibleContent>
        <pre className="selectable mt-2 max-h-40 overflow-auto rounded-lg bg-muted p-3 font-mono text-xs whitespace-pre-wrap">{lines.join('\n')}</pre>
      </CollapsibleContent>
    </Collapsible>
  );
}

export function BrewStep({ busy, onRetry }: { busy: Busy; onRetry: () => void }) {
  const s = useStrings();
  return (
    <StepBody title={s.brew.title}>
      <p>{s.brew.body}</p>
      <code className="selectable rounded-lg bg-muted px-3 py-2 font-mono text-sm">{s.brew.command}</code>
      <Buttons>
        <Button variant="outline" disabled={busy !== null} onClick={onRetry}>
          {s.app.retry}
        </Button>
      </Buttons>
    </StepBody>
  );
}

export function LoginStep(props: { busy: Busy; waiting: boolean; onLogin: () => void; onReopen: () => void; onCancel: () => void }) {
  const s = useStrings();
  const loggingIn = props.busy === 'login';
  return (
    <StepBody title={s.login.title}>
      <p>{s.login.body}</p>
      {loggingIn ? (
        <>
          <Working text={props.waiting ? s.login.waiting : s.app.working} />
          <Buttons>
            <Button variant="outline" disabled={!props.waiting} onClick={props.onReopen}>
              {s.login.reopen}
            </Button>
            <Button variant="ghost" onClick={props.onCancel}>
              {s.app.cancel}
            </Button>
          </Buttons>
        </>
      ) : (
        <Buttons>
          <Button disabled={props.busy !== null} onClick={props.onLogin}>
            {s.login.start}
          </Button>
        </Buttons>
      )}
    </StepBody>
  );
}

export function NetworksStep(props: {
  bridge: Bridge;
  initial: ProfileLogin | null;
  busy: Busy;
  onError: (e: UiError) => void;
  onContinue: () => void;
  onSkip: () => void;
}) {
  const s = useStrings();
  const { bridge, onError } = props;
  const [login, setLogin] = useState<ProfileLogin | null>(props.initial);
  const [opening, setOpening] = useState(false);
  const [skipping, setSkipping] = useState(false);

  // Read the profile's window while the step is on screen, never after.
  useEffect(() => {
    let live = true;
    const timer = window.setInterval(() => {
      bridge.profileStatus().then(
        (p) => live && setLogin(p),
        () => {},
      );
    }, NETWORKS_POLL_MS);
    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, [bridge]);

  const open = async () => {
    setOpening(true);
    try {
      await bridge.openProfile();
    } catch (err) {
      onError(asUiError(err));
    } finally {
      setOpening(false);
    }
  };

  const seen = login?.networks ?? null;
  return (
    <StepBody title={s.networks.title}>
      <p>{s.networks.body}</p>
      <Buttons>
        <Button disabled={opening || props.busy !== null} onClick={() => void open()}>
          {opening && <Spinner data-icon="inline-start" />}
          {s.networks.open}
        </Button>
      </Buttons>
      <ul className="flex flex-col gap-1.5" aria-live="polite">
        {NETWORKS.map((name) => {
          const ok = seen?.includes(name) ?? false;
          return (
            <li key={name} className="flex items-center gap-2">
              {ok ? <CheckIcon className="size-4 text-ok" aria-hidden /> : <MinusIcon className="size-4 text-subtle" aria-hidden />}
              <span className="w-24 font-medium">{name}</span>
              <span className={ok ? 'text-ok' : 'text-muted-foreground'}>
                {ok ? s.networks.seen : seen === null ? s.networks.unknown : s.networks.notSeen}
              </span>
            </li>
          );
        })}
      </ul>
      <Buttons>
        <Button disabled={!seen?.length || props.busy !== null} onClick={props.onContinue}>
          {s.app.continue}
        </Button>
        <Button variant="ghost" disabled={props.busy !== null} onClick={() => setSkipping(true)}>
          {s.networks.skip}
        </Button>
      </Buttons>
      {skipping && (
        <div className="flex flex-col gap-2 rounded-lg bg-warn-bg p-3 text-warn">
          <p>{s.networks.skipWarning}</p>
          <Buttons>
            <Button variant="outline" size="sm" onClick={props.onSkip}>
              {s.app.continue}
            </Button>
          </Buttons>
        </div>
      )}
    </StepBody>
  );
}

export function FinishStep(props: { busy: Busy; result: FinishResult | null; onRetry: () => void; onClose: () => void }) {
  const s = useStrings();
  const { result } = props;
  if (props.busy === 'finish' || !result) {
    return (
      <StepBody title={s.finish.title}>
        <Working text={s.finish.checking} />
      </StepBody>
    );
  }
  const failed = result.checks.filter((c) => c.status === 'fail');
  const warned = result.checks.filter((c) => c.status === 'warn');
  return (
    <StepBody title={s.finish.title}>
      {result.started ? (
        <p className="flex items-center gap-2 text-ok">
          <CheckIcon className="size-4" aria-hidden />
          {s.finish.ok}
        </p>
      ) : (
        <>
          <p>{s.finish.failed}</p>
          <CheckList checks={failed} />
        </>
      )}
      {warned.length > 0 && (
        <>
          <p className="text-muted-foreground">{s.finish.warn}</p>
          <CheckList checks={warned} />
        </>
      )}
      <Buttons>
        {result.started ? (
          <Button onClick={props.onClose}>{s.app.close}</Button>
        ) : (
          <Button disabled={props.busy !== null} onClick={props.onRetry}>
            {s.app.retry}
          </Button>
        )}
      </Buttons>
    </StepBody>
  );
}

function CheckList({ checks }: { checks: FinishResult['checks'] }) {
  return (
    <ul className="flex flex-col gap-1.5">
      {checks.map((c) => (
        <li key={c.name} className="flex items-start gap-2">
          {c.status === 'fail' ? (
            <CircleAlertIcon className="mt-0.5 size-4 shrink-0 text-err" aria-hidden />
          ) : (
            <TriangleAlertIcon className="mt-0.5 size-4 shrink-0 text-warn" aria-hidden />
          )}
          <span className="selectable">
            <span className="font-medium">{c.name}</span>: {c.detail}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function DoneStep({ onOpenHub, onClose }: { onOpenHub: () => void; onClose: () => void }) {
  const s = useStrings();
  return (
    <StepBody title={s.finish.title}>
      <p className="flex items-center gap-2 text-ok">
        <CheckIcon className="size-4" aria-hidden />
        {s.finish.ok}
      </p>
      <Buttons>
        <Button onClick={onOpenHub}>{s.tray.openHub}</Button>
        <Button variant="outline" onClick={onClose}>
          {s.app.close}
        </Button>
      </Buttons>
    </StepBody>
  );
}

/** One message, one action, and the agent's own words folded under "details". */
export function ErrorPanel({ error, busy, onAction }: { error: UiError; busy: Busy; onAction: (a: Action) => void }) {
  const s = useStrings();
  const [open, setOpen] = useState(false);
  return (
    <Collapsible open={open} onOpenChange={setOpen} render={<div role="alert" />} className="flex flex-col gap-2 rounded-lg bg-err-bg p-3">
      <p className="flex items-start gap-2 text-err">
        <CircleAlertIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
        {errorText(s, error.key)}
      </p>
      <Buttons>
        <Button variant="outline" size="sm" disabled={busy !== null && busy !== 'checking'} onClick={() => onAction(error.action)}>
          {s.actions[error.action]}
        </Button>
        {error.detail && (
          <CollapsibleTrigger render={<Button variant="ghost" size="sm" />}>{open ? s.app.hideLog : s.app.showLog}</CollapsibleTrigger>
        )}
      </Buttons>
      <CollapsibleContent>
        <pre className="selectable font-mono text-xs whitespace-pre-wrap text-muted-foreground">{error.detail}</pre>
      </CollapsibleContent>
    </Collapsible>
  );
}
