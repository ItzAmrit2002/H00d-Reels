import { Icon } from "@/app/icons";
import { curveOf, linesOf, momentAt, type PostedVideo } from "@/lib/results";
import { ago } from "@/lib/time";
import { clock, count, length, percent } from "./numbers";
import { Retention } from "./retention";

/** How one Short is doing, on the page of its Reel. */
export function VideoResults({ v, allowed }: { v: PostedVideo; allowed: boolean }) {
  const curve = curveOf(v), lines = v.seconds ? linesOf(v.render_file) : [];
  const numbers: [string, string][] = [["Views", count(v.views)], ["Likes", count(v.likes)], ["Comments", count(v.comments)]];
  if (v.measured_at) numbers.splice(1, 0, ["Watched on average", percent(v.average_percent)], ["Average time", v.average_seconds === null ? "–" : length(v.average_seconds)], ["Engaged views", count(v.engaged)]);
  if (v.measured_at) numbers.push(["Shares", count(v.shares)], ["New subscribers", count(v.subscribers)]);
  return (
    <section id="results" className="card stack outcome" aria-labelledby="results-title">
      <h2 id="results-title">Results on YouTube</h2>
      {v.gone ? <p className="quiet">This video isn&apos;t on the connected channel, or it was deleted there.</p> : v.counted_at === null ? <p className="quiet">Waiting for YouTube&apos;s first numbers.</p> : (
        <>
          <dl className="tiles">{numbers.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
          {curve.length > 1 && v.seconds ? (
            <>
              <Retention curve={curve} seconds={v.seconds} lines={lines} />
              {lines.length > 0 && (
                <details>
                  <summary><Icon name="chevron" />Line by line</summary>
                  <table className="results lines">
                    <thead><tr><th scope="col">Time</th><th scope="col">What is said</th><th scope="col">Still watching</th></tr></thead>
                    <tbody>{lines.map((l) => <tr key={l.from}><td>{clock(l.from)}</td><td>{l.text}</td><td>{percent(momentAt(curve, l.from, v.seconds!).watching * 100)}</td></tr>)}</tbody>
                  </table>
                </details>
              )}
            </>
          ) : <p className="quiet">{!allowed ? "To see how long people watch, allow it on the Results page." : v.measured_at ? "YouTube shows where people leave once enough of them have watched." : "YouTube needs two to three days to work out how long people watch."}</p>}
          <p className="quiet small">From YouTube. Views updated {ago(v.counted_at)}{v.measured_at ? `, watch figures ${ago(v.measured_at)}` : ""}.{(v.average_percent ?? 0) > 100 && " More than 100% means people watched it again."}</p>
        </>
      )}
    </section>
  );
}
