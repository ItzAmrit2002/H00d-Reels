import path from "node:path";
import type { ReactNode } from "react";
import { Icon } from "@/app/icons";
import { PICTURES } from "../../../evals/cases/pictures";
import type { Mark } from "../../../evals/judge";
import type { PictureResult } from "../../../evals/pictures";
import { change, METRICS, perCase, stat, type SavedRow, type Suite, type Variant } from "../../../evals/report";
import { openingRules, type Made } from "../../../evals/scripts";

export const pct = (x: number) => `${Math.round(x * 100)}%`;
const Status = ({ look, children }: { look: "done" | "you" | "bad" | ""; children: ReactNode }) => <span className={`status ${look}`}>{children}</span>;
const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** One tile for each thing that was scored, with the range that chance still leaves open. */
export function Scores({ suite, v, first }: { suite: Suite; v: Variant; first: Variant }) {
  const comparable = v !== first && v.rows[0].judge === first.rows[0].judge;
  return (
    <ul className="scores">
      {METRICS[suite].filter(([id]) => v.rows.some((r) => id in r.grade)).map(([id, name, about]) => {
        const now = perCase(v.rows, id), s = stat([...now.values()]), low = Math.max(0, s.mean - s.ci), high = Math.min(1, s.mean + s.ci), same = s.ci === 0 || s.n === 1, d = comparable ? change(now, perCase(first.rows, id)) : null;
        return (
          <li key={id} className="card">
            <h3>{name}</h3>
            <strong>{pct(s.mean)}</strong>
            <div className="score" role="img" aria-label={same ? pct(s.mean) : `${pct(s.mean)}, likely between ${pct(low)} and ${pct(high)}`}><span style={{ width: `${s.mean * 100}%` }} />{!same && <i style={{ left: `${low * 100}%`, width: `${(high - low) * 100}%` }} />}</div>
            <small>{s.n === 1 ? "From a single case, so it says little" : same ? `The same in all ${s.n} cases${s.n < 20 ? ", but so few can miss problems" : ""}` : `Likely between ${pct(low)} and ${pct(high)}, from ${s.n} cases`}</small>
            {d && <small><b>{d.clear ? `${Math.abs(Math.round(d.mean * 100))} points ${d.mean > 0 ? "better" : "worse"} than ${first.name}` : `No clear change from ${first.name}`}</b></small>}
            <small className="quiet">{sentence(about)}.</small>
          </li>
        );
      })}
    </ul>
  );
}

export const FIT = { clear: ["done", "Shows it"], topic: ["you", "Only fits the topic"], no: ["bad", "Doesn't fit"] } as const;
const VERDICT = { right: ["done", "Right"], unsure: ["you", "Unsure"], wrong: ["bad", "Wrong"] } as const;
const HOOK = { specific: ["Names something concrete", "Names nothing concrete"], gap: ["Leaves something open", "Leaves nothing open"], plain: ["Easy to understand at once", "Hard to understand at once"], kept: ["The script keeps its promise", "The script doesn't keep its promise"] } as const;

/** One script, scene by scene, with what the judge said about each. */
export function Script({ row }: { row: SavedRow }) {
  const made = row.output as Made, { marks } = row, own = !("hook" in row.grade), lang = row.tags.includes("Hindi") ? "hi" : undefined, line = openingRules(made.scenes[0].narration);
  const weak = METRICS.scripts.filter(([id]) => id in row.grade && row.grade[id] < 1);
  return (
    <li className="card">
      <details>
        <summary>
          <Icon name="chevron" />
          <span><strong lang={lang}>{made.title}</strong><small>{own ? "From a finished script" : `From the topic “${row.prompt}”`}{row.rep > 0 && `, try ${row.rep + 1}`}</small></span>
          <span className="chips">{weak.length ? weak.map(([id, name]) => <Status key={id} look={row.grade[id] < 0.5 ? "bad" : "you"}>{name} {pct(row.grade[id])}</Status>) : <Status look="done">Nothing wrong</Status>}</span>
        </summary>
        <div className="stack">
          {row.notes.rules && <p className="error">{sentence(row.notes.rules)}</p>}
          {marks?.hook && (
            <section aria-label="Opening">
              <h3>Opening</h3>
              <ul className="checks">
                {Object.entries(HOOK).map(([id, name]) => { const m: Mark = marks.hook!.value[id as keyof typeof HOOK]; return <li key={id} className={m.yes ? "" : "warning"}><Icon name={m.yes ? "check" : "alert"} /><strong>{name[m.yes ? 0 : 1]}.</strong> {m.why}</li>; })}
                <li className={line.short ? "" : "warning"}><Icon name={line.short ? "check" : "alert"} /><strong>{line.short ? "At most 15 words" : "More than 15 words"}.</strong></li>
                <li className={line.fresh ? "" : "warning"}><Icon name={line.fresh ? "check" : "alert"} /><strong>{line.fresh ? "Not a stock phrase" : "A stock phrase"}.</strong></li>
              </ul>
            </section>
          )}
          <section aria-label="Scenes">
            <h3>Scenes</h3>
            <ol className="judged">
              {made.scenes.map((s, i) => {
                const m = marks?.plan.value[i];
                return (
                  <li key={i}>
                    <strong lang={lang}>{s.narration}</strong>
                    {m && <Status look={FIT[m.fit][0]}>{FIT[m.fit][1]}</Status>}
                    <p>{s.picture}{s.pose && ` The character ${s.pose}.`}</p>
                    {m && <p className="why">{!m.drawable && "Hard to draw. "}Judge: {m.why}</p>}
                  </li>
                );
              })}
            </ol>
          </section>
          {marks?.facts && (
            <section aria-label="Facts">
              <h3>Facts</h3>
              <ul className="judged">{marks.facts.value.claims.map((c, i) => <li key={i}><span>{c.claim}</span><Status look={VERDICT[c.verdict][0]}>{VERDICT[c.verdict][1]}</Status><p className="why">{c.why}</p></li>)}</ul>
            </section>
          )}
        </div>
      </details>
    </li>
  );
}

const DAMAGE: Record<string, string> = { writing: "big writing across it", frame: "a frame around it", collage: "four copies in one", swapped: "the wrong picture", sign: "a small misspelled sign", extra: "an extra character", twisted: "a twisted object", melted: "a twisted middle" };
const LOOKS = { shows: ["Fits the words", "Doesn't fit the words"], follows: ["Shows what was described", "Something described is missing"], clean: ["No mistakes", "Has a mistake"], character: ["Character right", "Character wrong"], pose: ["Pose right", "Pose wrong"] } as const;
const src = (file: string) => `/media/eval/${path.basename(file)}`;

/** One scene: the picture as it was drawn, its damaged copy, and what the app's check made of both. */
export function Picture({ row }: { row: SavedRow }) {
  const { good, damaged, seen } = row.output as PictureResult, kind = /-([a-z]+)\.jpg$/.exec(row.damaged ?? "")?.[1] ?? "", [narration, brief] = row.prompt.split(" | ");
  const fine = "passed" in row.grade, kept = seen.good?.ok !== false, caught = seen.damaged?.ok === false, old = PICTURES.find((c) => c.id === row.id)?.damage !== kind;
  const missing = Object.entries(LOOKS).filter(([id]) => good[id as keyof typeof LOOKS]?.yes === false);
  return (
    <li className="card">
      <div><h3>{narration}</h3>{row.rep > 0 && <small>Try {row.rep + 1}</small>}</div>
      <div className="both">
        <figure>
          <img src={src(row.picture!)} alt={brief} loading="lazy" />
          <figcaption>
            <strong>As drawn</strong>
            {kept ? (fine ? <Status look="done">The app kept it</Status> : <Status look="bad">The app kept a flawed picture</Status>) : fine ? <Status look="bad">The app rejected a good picture</Status> : <Status look="done">The app rightly rejected it</Status>}
            {!kept && <span className="quiet">{seen.good?.problem}</span>}
            {missing.map(([id, [, name]]) => <span key={id}><b>{name}.</b> {good[id as keyof typeof LOOKS]!.why}</span>)}
          </figcaption>
        </figure>
        <figure>
          <img src={src(row.damaged!)} alt={`The same scene with ${DAMAGE[kind] ?? "damage"}`} loading="lazy" />
          <figcaption>
            <strong>Damaged on purpose: {DAMAGE[kind] ?? kind}</strong>
            {caught ? <Status look="done">The app caught it</Status> : <Status look="bad">The app missed it</Status>}
            {caught && <span className="quiet">{seen.damaged?.problem}</span>}
            {!row.grade.judge && <span><b>The judge missed it too.</b></span>}
            {old && <span className="quiet">This damage has been replaced since, because it was too hard to see. The next run scores the new one.</span>}
          </figcaption>
        </figure>
      </div>
      <details>
        <summary><Icon name="chevron" />What the judge said</summary>
        {([["As drawn", good], ["Damaged copy", damaged]] as const).map(([name, marks]) => (
          <div key={name}>
            <h4 className="small">{name}</h4>
            <ul className="checks">{Object.entries(LOOKS).flatMap(([id, label]) => { const m = marks[id as keyof typeof LOOKS]; return m ? [<li key={id} className={m.yes ? "" : "warning"}><Icon name={m.yes ? "check" : "alert"} /><strong>{label[m.yes ? 0 : 1]}.</strong> {m.why}</li>] : []; })}</ul>
          </div>
        ))}
      </details>
    </li>
  );
}
