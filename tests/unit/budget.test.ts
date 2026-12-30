import "../setup";
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { hold, LimitError, spend, spentBy, spentThisMonth, tooMuch, unspend } from "../../src/lib/budget";
import { db } from "../../src/lib/db";
import { IMAGE_MODEL, MUSIC_MODEL } from "../../src/lib/google";
import { CLIP_MODEL, TALK_MODEL } from "../../src/lib/pruna";
import { u } from "../helpers";

const limit = (usd: number) => db.prepare("UPDATE users SET monthly_limit_usd = ?").run(usd);
beforeEach(() => { db.prepare("DELETE FROM usage_events").run(); limit(1); });

describe("the monthly limit", () => {
  it("stops a request that would go over it", () => {
    spend(u, "x", "claude-sonnet-5-6", 0.9);
    assert.throws(() => hold(u, 0.2), LimitError);
    hold(u, 0.1)();
  });
  it("counts requests that are still running", () => {
    const first = hold(u, 0.6);
    assert.throws(() => hold(u, 0.6), LimitError);
    first();
    hold(u, 0.6)();
  });
  it("gives money back only once, however often it's released", () => {
    const a = hold(u, 0.5), b = hold(u, 0.5);
    a(); a();
    assert.throws(() => hold(u, 0.6), LimitError);
    b();
  });
  it("starts again every month", () => {
    const now = new Date();
    spend(u, "x", "claude-sonnet-5-6", 1);
    db.prepare("UPDATE usage_events SET created_at = ?").run(new Date(now.getFullYear(), now.getMonth(), 1).getTime() - 1);
    assert.equal(spentThisMonth(u), 0);
  });
  it("sorts spending by service, and leaves out ElevenLabs credits", () => {
    spend(u, "x", "claude-sonnet-5-6", 0.1);
    spend(u, "x", IMAGE_MODEL, 0.2);
    spend(u, "x", MUSIC_MODEL, 0.1);
    spend(u, "x", CLIP_MODEL, 0.25);
    spend(u, "x", TALK_MODEL, 0.05);
    spend(u, "x", "eleven_v4", 99);
    assert.deepEqual(spentBy(u).map((s) => [s.service, +s.usd.toFixed(2)]), [["Claude", 0.1], ["Google", 0.3], ["Pruna", 0.3]]);
  });
  it("forgets work that failed and isn't billed", () => {
    unspend(spend(u, "x", CLIP_MODEL, 0.5));
    assert.equal(spentThisMonth(u), 0);
  });
  it("says what is missing before a Reel starts", () => {
    assert.equal(tooMuch(u, 1), null);
    assert.match(tooMuch(u, 1.5)!, /about \$1\.50, but only \$1\.00 of your \$1\.00/);
  });
});
