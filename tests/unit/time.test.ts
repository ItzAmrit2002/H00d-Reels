import "../setup";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { nextSlot, utcToWallTime, wallTimeToUtc } from "../../src/lib/time";

const iso = (local: string, tz: string) => new Date(wallTimeToUtc(local, tz)).toISOString();

describe("posting times", () => {
  it("converts a local time in summer and winter", () => {
    assert.equal(iso("2027-01-15T18:00", "America/New_York"), "2027-01-15T23:00:00.000Z");
    assert.equal(iso("2027-07-15T18:00", "America/New_York"), "2027-07-15T22:00:00.000Z");
    assert.equal(iso("2027-01-15T18:00", "Asia/Kolkata"), "2027-01-15T12:30:00.000Z");
  });
  it("refuses a time that the clock change skips", () => {
    assert.throws(() => wallTimeToUtc("2026-03-08T02:30", "America/New_York"), /doesn't exist/);
  });
  it("uses the first of two equal times when the clock goes back", () => {
    assert.equal(iso("2026-11-01T01:30", "America/New_York"), "2026-11-01T05:30:00.000Z");
  });
  it("refuses anything that isn't a time", () => {
    assert.throws(() => wallTimeToUtc("tomorrow", "UTC"), /Pick a date/);
  });
  it("converts back to the same local time", () => {
    for (const tz of ["Asia/Kolkata", "America/St_Johns", "Pacific/Auckland"]) assert.equal(utcToWallTime(wallTimeToUtc("2027-04-02T09:05", tz), tz), "2027-04-02T09:05");
  });
  it("suggests today if there is enough time left, or else tomorrow", () => {
    assert.equal(nextSlot("18:00", "UTC", 20 * 60_000, Date.parse("2027-02-01T17:00:00Z")), "2027-02-01T18:00");
    assert.equal(nextSlot("18:00", "UTC", 20 * 60_000, Date.parse("2027-02-01T17:50:00Z")), "2027-02-02T18:00");
  });
  it("skips a day on which the usual time doesn't exist", () => {
    assert.equal(nextSlot("02:30", "America/New_York", 0, Date.parse("2026-03-08T05:30:00Z")), "2026-03-09T02:30");
  });
});
