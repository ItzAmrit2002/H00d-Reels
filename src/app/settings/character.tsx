import { currentUserId, db } from "@/lib/db";
import { pictureMaker } from "@/lib/pictures";
import { activeCharacter, lastJob } from "@/lib/studio";
import type { Character } from "@/lib/types";
import { chooseCharacter } from "../actions";
import { Act, Refresh, Working } from "../ui";
import { CharacterForm } from "./forms";

/** The one character that talks in every new Reel. */
export function CharacterCard() {
  const u = currentUserId(), maker = pictureMaker(u), online = maker === "google";
  if (!maker) return <div className="card"><p>The picture maker isn&apos;t installed, so Claude draws your Reels. The README explains how to install it.</p></div>;
  const job = lastJob(`character:${u}`), working = !!job && ["queued", "running"].includes(job.status);
  const current = activeCharacter(u);
  const others = db.prepare("SELECT * FROM characters WHERE user_id = ? AND closed_file IS NOT NULL AND active = 0 ORDER BY created_at DESC LIMIT 6").all(u) as Character[];
  return (
    <div className="card stack">
      {working && <Refresh every={2500} />}
      {current ? (
        <div className="cast">
          <img src={`/media/picture/${current.id}`} alt="" />
          <div>
            <p>{current.brief}</p>
            <p className="quiet">Talks in every new Reel, in front of pictures made {online ? "by Nano Banana 3" : "on this Mac"}.</p>
            <Act action={chooseCharacter.bind(null, null)} look="plain flush">Use Claude&apos;s drawings instead</Act>
          </div>
        </div>
      ) : <p>With your own character, new Reels use pictures made {online ? "by Nano Banana 3" : "on this Mac, at no cost"}. Without one, Claude draws everything.</p>}
      {others.length > 0 && (
        <ul className="faces">
          {others.map((c) => <li key={c.id}><img src={`/media/picture/${c.id}`} alt={c.brief} /><Act action={chooseCharacter.bind(null, c.id)}>Use this one</Act></li>)}
        </ul>
      )}
      {job?.status === "failed" && <p className="error" role="alert">{job.error}</p>}
      {working ? <Working text={job.progress} /> : <CharacterForm again={!!current || others.length > 0} online={online} />}
    </div>
  );
}
