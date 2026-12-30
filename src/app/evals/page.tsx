import { existsSync } from "node:fs";
import path from "node:path";
import type { Metadata } from "next";
import Link from "next/link";
import { Icon } from "@/app/icons";
import { claudeName, DEFAULT_MODEL } from "@/lib/models";
import { PLAN } from "../../../evals/cases/calibration";
import { PICTURES } from "../../../evals/cases/pictures";
import { SCRIPTS } from "../../../evals/cases/scripts";
import { ASKED, mean, pairsOf, variantsOf, winners, type Suite } from "../../../evals/report";
import { QUESTIONS } from "../../../evals/scripts";
import { readJson, ROOT } from "../../../evals/store";
import { FIT, pct, Picture, Scores, Script } from "./parts";

export const metadata: Metadata = { title: "Evals" };

const SUITES: Record<Suite, { name: string; ids: string[]; one: string }> = { scripts: { name: "Scripts", ids: SCRIPTS.map((c) => c.id), one: "script" }, pictures: { name: "Pictures", ids: PICTURES.map((c) => c.id), one: "check" } };
/** What the judge was asked, instead of the test's short name. */
function asked(name: string): string {
  const [, n, what] = /^plan (\d+) (fit|drawable)$/.exec(name) ?? [], p = PLAN[+n - 1];
  return !p ? name : what === "fit" ? `“${p.narration}” with this picture: ${p.picture} Expected: ${FIT[p.fit][1].toLowerCase()}.` : `Can this be drawn? ${p.picture} Expected: ${p.drawable ? "yes" : "no"}.`;
}
interface Tested { judge: string; right: number; of: number; answers: { name: string; right: boolean; why: string }[] }

export default async function Evals({ searchParams }: { searchParams: Promise<{ show?: string; v?: string }> }) {
  const q = await searchParams, suite: Suite = q.show === "pictures" ? "pictures" : "scripts", variants = variantsOf(suite), first = variants[0], v = variants.find((x) => x.name === q.v) ?? first;
  const to = (show: Suite, name?: string) => { const p = new URLSearchParams({ ...(show === "pictures" && { show }), ...(name && name !== "baseline" && { v: name }) }).toString(); return p ? `/evals?${p}` : "/evals"; };
  const judge = v?.rows[0].judge, file = path.join(ROOT, "calibration", `${judge}.json`), tested = judge && existsSync(file) ? readJson<Tested>(file) : null, missed = tested?.answers.filter((a) => !a.right) ?? [];
  const done = new Set(v?.rows.map((r) => r.id)), left = SUITES[suite].ids.filter((id) => !done.has(id)).length, model = v?.rows[0].model ?? DEFAULT_MODEL;
  const command = `npm run eval -- ${suite}${v && v.name !== "baseline" ? ` --variant ${v.name}` : ""}${v ? ` --model ${model}` : ""}`;
  const score = (g: Record<string, number>) => mean(Object.values(g)), rows = v ? [...v.rows].sort((a, b) => score(a.grade) - score(b.grade)) : [], pairs = suite === "scripts" ? variants.flatMap((x) => pairsOf(x.name)) : [];
  return (
    <>
      <h1>Evals</h1>
      <section aria-labelledby="scores">
        <div className="head">
          <nav className="row" aria-label="What was scored">{(Object.keys(SUITES) as Suite[]).map((s) => <Link key={s} className="button plain" aria-current={s === suite ? "true" : undefined} href={to(s)} scroll={false}>{SUITES[s].name}</Link>)}</nav>
          {variants.length > 1 && <nav className="row" aria-label="Variant">{variants.map((x) => <Link key={x.name} className="button plain" aria-current={x === v ? "true" : undefined} href={to(suite, x.name)} scroll={false}>{x.name}</Link>)}</nav>}
        </div>
        {!v ? (
          <div className="card empty"><p>Nothing has been scored yet. This command shows what a run would cost, and pays nothing:</p><code className="command">{command}</code></div>
        ) : (
          <div className="stack">
            <div>
              <h2 id="scores">{v.about || claudeName(model)}</h2>
              <p className="quiet">{v.about && v.about !== claudeName(model) && `${claudeName(model)}. `}{done.size} of {SUITES[suite].ids.length} test cases. A {SUITES[suite].one} cost ${mean(v.rows.map((r) => r.usd)).toFixed(3)} and took {Math.round(mean(v.rows.map((r) => r.seconds)))} seconds on average.{v.failed > 0 && ` ${v.failed} ${v.failed === 1 ? "try" : "tries"} failed and didn't count.`}</p>
            </div>
            <Scores suite={suite} v={v} first={first} />
            {v !== first && judge !== first.rows[0].judge && <p className="error">{v.name} and {first.name} were scored by different versions of the judge, so they can&apos;t be compared.</p>}
            {left > 0 && <div className="card stack"><p>{left} {left === 1 ? "case hasn't" : "cases haven't"} been scored yet, so these numbers can still move. This command shows what the rest would cost, and pays nothing:</p><code className="command">{command}</code></div>}
          </div>
        )}
      </section>
      {v && (
        <section className="card stack" aria-labelledby="judge">
          <h2 id="judge">Can the judge be trusted?</h2>
          {!tested ? <p>Not known yet. This judge hasn&apos;t been tested on material with known answers.</p> : (
            <>
              <p>{claudeName(tested.judge)} gave the scores. On material with known answers it got <b>{tested.right} of {tested.of}</b> right.</p>
              {missed.length > 0 && <details><summary><Icon name="chevron" />What it got wrong</summary><ul className="checks">{missed.map((m) => <li key={m.name} className="warning"><Icon name="alert" /><strong>{asked(m.name)}</strong> The judge said {m.why}</li>)}</ul></details>}
            </>
          )}
        </section>
      )}
      {pairs.length > 0 && (
        <section aria-labelledby="pairs">
          <div className="head"><h2 id="pairs">Side by side</h2></div>
          <div className="card scroll">
            <table className="results">
              <thead><tr><th scope="col">Compared</th>{QUESTIONS.map((x) => <th key={x} scope="col">{ASKED[x]}</th>)}</tr></thead>
              <tbody>{winners(pairs).map((g) => <tr key={g.name}><th scope="row">{g.name}<small>{g.cases} {g.cases === 1 ? "case" : "cases"}</small></th>{g.asked.map((s, i) => <td key={i}>{s ? <>{pct(s.mean)}<small>{s.clear ? (s.mean > 0.5 ? "Clearly better" : "Clearly worse") : "No clear winner"}</small></> : "–"}</td>)}</tr>)}</tbody>
            </table>
          </div>
          <p className="quiet small after">How often the judge preferred the first one. 50% means that neither is better.</p>
        </section>
      )}
      {v && (
        <section aria-labelledby="cases">
          <div className="head"><h2 id="cases">Test cases</h2><p className="quiet small">Weakest first</p></div>
          {suite === "scripts" ? <ul className="cases">{rows.map((r) => <Script key={`${r.id}${r.rep}`} row={r} />)}</ul> : <ul className="drawn">{rows.map((r) => <Picture key={`${r.id}${r.rep}`} row={r} />)}</ul>}
        </section>
      )}
    </>
  );
}
