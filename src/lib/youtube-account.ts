import { decrypt, encrypt } from "./crypto";
import { db } from "./db";
import { accessFrom, finishSignIn, revoke, signIn, youtube, YouTubeError, type Client } from "./youtube";

export interface YouTubeAccount {
  user_id: string; client_id: string; client_secret_enc: string; channel_id: string; channel_title: string; token_enc: string;
  status: "connected" | "needs_reconnect"; last_error: string | null; checked_at: number;
}
export const getYouTube = (u: string) => db.prepare("SELECT * FROM youtube_accounts WHERE user_id = ?").get(u) as YouTubeAccount | undefined;

const SIGN_IN_LASTS = 15 * 60_000;

/** Returns the Google page to open. Without a client, it uses the one saved when YouTube was connected. */
export function startSignIn(u: string, client?: Client): string {
  if (!client) {
    const saved = getYouTube(u);
    if (!saved) throw new YouTubeError("rejected", "Enter the client ID and secret first.");
    client = { id: saved.client_id, secret: decrypt(saved.client_secret_enc) };
  }
  const { url, state, verifier } = signIn(client);
  db.transaction(() => {
    db.prepare("DELETE FROM youtube_signins WHERE user_id = ? OR created_at < ?").run(u, Date.now() - SIGN_IN_LASTS);
    db.prepare("INSERT INTO youtube_signins VALUES (?,?,?,?,?,?)").run(state, u, client.id, encrypt(client.secret), encrypt(verifier), Date.now());
  })();
  return url;
}

/** Handles Google's answer. Each `state` works once, only for the person who started, and only for a few minutes. */
export async function completeSignIn(u: string, state: string, code: string | null): Promise<string> {
  const s = db.prepare("DELETE FROM youtube_signins WHERE state = ? AND user_id = ? RETURNING *").get(state, u) as
    { client_id: string; client_secret_enc: string; verifier_enc: string; created_at: number } | undefined;
  if (!s || s.created_at < Date.now() - SIGN_IN_LASTS) throw new YouTubeError("rejected", "That sign-in expired.", "expired");
  if (!code) throw new YouTubeError("rejected", "Google didn't give the app access.", "declined");
  const client = { id: s.client_id, secret: decrypt(s.client_secret_enc) };
  const t = await finishSignIn(client, code, decrypt(s.verifier_enc));
  const channel = await youtube(t.access).channel();
  db.prepare(`INSERT INTO youtube_accounts VALUES (?,?,?,?,?,?,'connected',NULL,?) ON CONFLICT (user_id) DO UPDATE SET client_id = excluded.client_id,
    client_secret_enc = excluded.client_secret_enc, channel_id = excluded.channel_id, channel_title = excluded.channel_title, token_enc = excluded.token_enc,
    status = 'connected', last_error = NULL, checked_at = excluded.checked_at`)
    .run(u, client.id, s.client_secret_enc, channel.id, channel.title, encrypt(t.refresh), Date.now());
  db.prepare("INSERT INTO results_access (user_id, allowed) VALUES (?,?) ON CONFLICT (user_id) DO UPDATE SET allowed = excluded.allowed, count_error = NULL, count_after = 0, measure_error = NULL, measure_after = 0").run(u, t.watching ? 1 : 0);
  // Another channel has other videos, and figures that were refused before may be allowed now.
  db.prepare("UPDATE video_results SET count_after = 0, measure_after = 0 WHERE user_id = ?").run(u);
  return channel.title;
}

// Google's hourly passes are only kept in memory. A new sign-in has a different saved token, so it never gets an old pass.
const passes = new Map<string, { access: string; expires: number }>();

export async function connect(a: YouTubeAccount) {
  let pass = passes.get(a.token_enc);
  if (!pass || pass.expires < Date.now()) {
    pass = await accessFrom({ id: a.client_id, secret: decrypt(a.client_secret_enc) }, decrypt(a.token_enc));
    passes.set(a.token_enc, pass);
  }
  return youtube(pass.access);
}
export const forgetPass = (a: YouTubeAccount) => passes.delete(a.token_enc);

/** Deletes the saved sign-in and everything read with it, and takes the access away at Google. Returns whether Google confirmed that. */
export async function disconnectYouTube(u: string): Promise<boolean> {
  const a = getYouTube(u);
  db.prepare("DELETE FROM youtube_signins WHERE user_id = ?").run(u);
  if (!a) return true;
  const done = await revoke(decrypt(a.token_enc)).then(() => true, (e) => e instanceof YouTubeError && e.reason === "invalid_token");
  for (const t of ["video_results", "results_access", "youtube_accounts"]) db.prepare(`DELETE FROM ${t} WHERE user_id = ?`).run(u);
  return done;
}
