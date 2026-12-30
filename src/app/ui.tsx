"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition, type CSSProperties, type ReactNode } from "react";
import type { Result } from "./actions";
import { dropDraft, useHasDraft } from "./drafts";

export function Nav({ due }: { due: number }) {
  const at = usePathname();
  const items = [["/", "Reels"], ["/queue", "Queue"], ["/results", "Results"], ["/evals", "Evals"], ["/settings", "Settings"]] as const;
  const current = items.findIndex(([href]) => (href === "/" ? at === "/" || at.startsWith("/reels") || at === "/new" : at === href));
  return (
    <nav aria-label="Main" className="tabs">
      {current >= 0 && <span className="thumb" aria-hidden="true" style={{ "--at": current } as CSSProperties} />}
      {items.map(([href, name], i) => (
        <Link key={href} href={href} aria-current={i === current ? "page" : undefined}>
          {name}{href === "/queue" && due > 0 && <span className="count">{due}<span className="hidden"> to post now</span></span>}
        </Link>
      ))}
    </nav>
  );
}

/** Reloads the page data while something is running in the background. */
export function Refresh({ every }: { every: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => router.refresh(), every);
    return () => clearInterval(t);
  }, [router, every]);
  return null;
}

export const Waiting = ({ children }: { children: ReactNode }) => <p className="wait"><span className="spin" aria-hidden="true" />{children}</p>;

/** What the background worker is doing, with a bar once it reports a percentage. */
export function Working({ text }: { text: string }) {
  const percent = /(\d+)%$/.exec(text)?.[1];
  return (
    <div className="working">
      <Waiting><strong>{text || "Waiting to start"}…</strong></Waiting>
      {percent && <div className="meter" role="progressbar" aria-label="Rendering" aria-valuemin={0} aria-valuemax={100} aria-valuenow={+percent}><span style={{ transform: `scaleX(${+percent / 100})` }} /></div>}
    </div>
  );
}

export function useAction() {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [error, setError] = useState<string>();
  const run = (f: () => Promise<Result>, done?: () => void) => start(async () => {
    setError(undefined);
    const r = await f();
    if (r.error) return setError(r.error);
    done?.();
    if (r.go) router.push(r.go);
  });
  return { busy, error, run };
}

export interface Question { title: string; body: string; yes: string; no?: string; /** For things that can't be undone but don't delete anything. */ calm?: boolean }

interface ActProps {
  action: () => Promise<Result>;
  children: ReactNode;
  look?: string;
  /** Asks first. Only for things that can't be undone. */
  confirm?: Question;
  disabled?: boolean;
  /** The draft that stops mattering once this is done, or "all". */
  forget?: string;
}

export function Act({ action, children, look = "", confirm, disabled, forget }: ActProps) {
  const { busy, error, run } = useAction();
  const sheet = useRef<HTMLDialogElement>(null), id = useId();
  const go = () => run(action, forget ? () => dropDraft(forget === "all" ? undefined : forget) : undefined);
  return (
    <span className="act">
      <button type="button" className={look} disabled={busy || disabled} aria-busy={busy} onClick={() => (confirm ? sheet.current?.showModal() : go())}>{children}</button>
      {error && <span className="error" role="alert">{error}</span>}
      {confirm && (
        <dialog ref={sheet} role="alertdialog" aria-labelledby={`${id}t`} aria-describedby={`${id}b`}>
          <h2 id={`${id}t`}>{confirm.title}</h2>
          <p id={`${id}b`}>{confirm.body}</p>
          <div className="row">
            <button type="button" onClick={() => sheet.current?.close()}>{confirm.no ?? "Cancel"}</button>
            <button type="button" className={confirm.calm ? "primary" : "destructive"} onClick={() => { sheet.current?.close(); go(); }}>{confirm.yes}</button>
          </div>
        </dialog>
      )}
    </span>
  );
}

/** An action on the saved Reel. It waits while there are edits it would leave out. */
export function SavedOnly({ reel, hint, ...act }: ActProps & { reel: string; hint?: string }) {
  const unsaved = useHasDraft(reel);
  return <>{unsaved && hint && <p className="quiet">{hint}</p>}<Act {...act} disabled={unsaved || act.disabled} /></>;
}

export function Copy({ text }: { text: string }) {
  const [said, setSaid] = useState("Copy caption");
  useEffect(() => {
    if (said === "Copy caption") return;
    const t = setTimeout(() => setSaid("Copy caption"), 1800);
    return () => clearTimeout(t);
  }, [said]);
  return <button type="button" aria-live="polite" onClick={() => navigator.clipboard.writeText(text).then(() => setSaid("Copied"), () => setSaid("Couldn't copy"))}>{said}</button>;
}
