import { currentUserId, db } from "@/lib/db";
import { pictureMaker } from "@/lib/pictures";
import { activeCharacter, getProfile, lastJob } from "@/lib/studio";
import type { Character } from "@/lib/types";
import { chooseCharacter, chooseIdeaStyle } from "../actions";
import { Act, Refresh, Working } from "../ui";
import { CharacterForm } from "./forms";

/** Who talks in Reels from Claude's ideas. For your own scripts, that's chosen with the script. */
export function CharacterCard() {
  const u = currentUserId(), maker = pictureMaker(u), online = maker === "google", { idea_style, voice_only } = getProfile(u), drawn = idea_style === "drawn";
  if (!maker) return <div className="card"><p>The picture maker isn&apos;t installed, so Claude draws your Reels. The README explains how to install it.</p></div>;
  const job = lastJob(`character:${u}`), working = !!job && ["queued", "running"].includes(job.status);
  const current = activeCharacter(u);
  const others = db.prepare("SELECT * FROM characters WHERE user_id = ? AND closed_file IS NOT NULL AND active = 0 ORDER BY created_at DESC LIMIT 6").all(u) as Character[];
  if (drawn) return (
    <div className="card stack">
      <p>Reels from Claude&apos;s ideas are simple drawings by Claude, without {online ? "Nano Banana 3 or " : ""}video clips.</p>
      <div className="row"><Act action={chooseIdeaStyle.bind(null, "pictures")}>Use pictures and video instead</Act></div>
    </div>
  );
  if (voice_only) return (
    <div className="card stack">
      <p>New Reels have no character. A voice tells the story in the background, and every scene shows the objects and places it talks about.</p>
      <p className="quiet">This applies to Claude&apos;s ideas, and it&apos;s what your own scripts start with. You can change it there for each Reel.</p>
      <div className="row"><Act action={chooseIdeaStyle.bind(null, "pictures")}>Use a character</Act></div>
    </div>
  );
  return (
    <div className="card stack">
      {working && <Refresh every={2500} />}
      {current ? (
        <div className="cast">
          <img src={`/media/picture/${current.id}`} alt="" />
          <div>
            <p>{current.brief}</p>
            <p className="quiet">Talks in every new Reel from Claude&apos;s ideas, with pictures made {online ? "by Nano Banana 3" : "on this Mac"}.</p>
            <Act action={chooseCharacter.bind(null, null)} look="plain flush">{online ? "Let Claude invent a new one for each idea" : "Use Claude's drawings instead"}</Act>
          </div>
        </div>
      ) : online ? <p>Claude invents a new character for each idea, and Nano Banana 3 draws it. Choose or make one here to use the same character every time.</p>
        : <p>With your own character, Reels from ideas use pictures made on this Mac, at no cost. Without one, Claude draws everything.</p>}
      {others.length > 0 && (
        <ul className="faces">
          {others.map((c) => <li key={c.id}><img src={`/media/picture/${c.id}`} alt={c.brief} /><Act action={chooseCharacter.bind(null, c.id)}>Use this one</Act></li>)}
        </ul>
      )}
      {job?.status === "failed" && <p className="error" role="alert">{job.error}</p>}
      {working ? <Working text={job.progress} /> : <CharacterForm again={!!current || others.length > 0} online={online} />}
      <Act action={chooseIdeaStyle.bind(null, "voice")} look="plain flush">No character, only a voice in the background</Act>
      {online && <Act action={chooseIdeaStyle.bind(null, "drawn")} look="plain flush">Use Claude&apos;s simple drawings instead of pictures and video</Act>}
    </div>
  );
}
