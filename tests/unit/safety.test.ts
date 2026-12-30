// What keeps other websites, model output and other people's eyes out.
import "../setup";
import assert from "node:assert/strict";
import { statSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { decrypt, encrypt } from "../../src/lib/crypto";
import { refuse } from "../../src/lib/guard";
import { DATA_DIR } from "../../src/lib/paths";
import { checkSvg } from "../../src/lib/svg";

describe("requests to the app", () => {
  const ask = (method: string, headers: Record<string, string>) => refuse(method, new Headers(headers));
  it("accepts its own pages", () => {
    assert.equal(ask("GET", { host: "127.0.0.1:4310" }), null);
    assert.equal(ask("POST", { host: "localhost:4310", "sec-fetch-site": "same-origin" }), null);
  });
  it("refuses other host names, which is how DNS rebinding gets in", () => {
    for (const host of ["evil.example", "127.0.0.1.evil.example", "localhost.evil.example:4310", ""]) assert.ok(ask("GET", { host }), host);
  });
  it("refuses changes sent from another website", () => {
    for (const site of ["cross-site", "same-site", "none"]) assert.equal(ask("POST", { host: "127.0.0.1:4310", "sec-fetch-site": site }), "Blocked");
  });
});

describe("saved keys", () => {
  it("come back as they were, and look different every time", () => {
    const a = encrypt("a key ✓"), b = encrypt("a key ✓");
    assert.equal(decrypt(a), "a key ✓");
    assert.notEqual(a, b);
    assert.ok(!Buffer.from(a, "base64").includes("a key"));
  });
  it("can't be changed unnoticed", () => {
    const sealed = Buffer.from(encrypt("a key"), "base64");
    sealed[sealed.length - 1] ^= 1;
    assert.throws(() => decrypt(sealed.toString("base64")));
  });
  it("are locked with a file only this user can read", () => {
    assert.equal(statSync(path.join(DATA_DIR, "secret.key")).mode & 0o777, 0o600);
  });
});

describe("drawings by Claude", () => {
  const svg = (inside: string) => `<svg viewBox="0 0 10 10">${inside}</svg>`;
  it("accepts plain shapes and links inside the drawing", () => {
    assert.match(checkSvg(svg(`<defs><linearGradient id="g"/></defs><rect width="5" height="5" fill="url(#g)"/>`)), /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  });
  it("refuses anything that could run code or load something", () => {
    for (const bad of ["<script>1</script>", "<foreignObject/>", `<image href="x.png"/>`, `<rect onload="x()"/>`, `<rect fill="url(http://evil.example)"/>`, `<rect fill="url('//evil.example')"/>`, "<style>*{}</style>"]) {
      assert.throws(() => checkSvg(svg(bad)), Error, bad);
    }
  });
  it("refuses a drawing that was cut off or is far too large", () => {
    assert.throws(() => checkSvg("<svg><rect/>"), /complete/);
    assert.throws(() => checkSvg(svg("<rect/>".repeat(10_000))), /too large/);
  });
});
