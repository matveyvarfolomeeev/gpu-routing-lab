import assert from "node:assert/strict";
import test from "node:test";
import { lunches, lunchStudy } from "../../lunch-model.mjs";
import {
  menus,
  packetPoints,
  playLunches,
} from "../../first-lesson.js";

test("on the same days a one-point first-day sacrifice buys a four-point total gain", () => {
  const stay = playLunches(menus.first, "home");
  const probe = playLunches(menus.first, "garden");
  assert.deepEqual(
    stay.map((v) => v.points),
    [5, 2, 3, 3],
  );
  assert.deepEqual(
    probe.map((v) => v.points),
    [4, 5, 4, 4],
  );
  assert.equal(stay[0].total - probe[0].total, 1);
  assert.equal(probe.at(-1).total - stay.at(-1).total, 4);
});

test("bad first observation leads back to the familiar café without revealing later hidden scores", () => {
  const a = playLunches(menus.other, "home"),
    b = playLunches(menus.other, "garden");
  assert.deepEqual(
    b.map((v) => v.cafe),
    ["garden", "home", "home", "home"],
  );
  assert.deepEqual([a.at(-1).total, b.at(-1).total], [16, 13]);
  assert.deepEqual(
    b,
    playLunches({ ...menus.other, garden: [1, 1, 1, 1] }, "garden"),
  );
});

test("on the last transmission buying earlier feedback cannot change the realized delivery", () => {
  for (const delivered of [true, false]) {
    assert.equal(
      packetPoints(delivered, false) - packetPoints(delivered, true),
      1,
    );
  }
});

test("manual play and takeover update only the café visited on that day", () => {
  const visits = lunches(menus.first, ["home", "garden", "home"]);
  assert.deepEqual(
    visits.map((v) => v.cafe),
    ["home", "garden", "home", "garden"],
  );
  assert.deepEqual(
    visits.map((v) => v.points),
    [5, 5, 3, 4],
  );
  assert.equal(visits[0].garden, null);
  assert.equal(visits[2].garden, 5);
  assert.equal(visits[2].home, 17 / 5);
  assert.equal(visits[3].total, 17);
});

test("paired menus preserve observations across policies, horizons and repeated runs", () => {
  const control = lunchStudy(4, 0);
  assert.equal(control.ties, 256);
  assert.equal(control.agentMean, control.controlMean);
  const one = lunchStudy(4, 1);
  assert.deepEqual(one, lunchStudy(4, 1));
  assert.equal(one.wins + one.losses + one.ties, one.rows.length);
  assert.ok(one.losses > 0 && one.wins > 0);
  const longer = lunchStudy(5, 1);
  for (const [i, row] of one.rows.entries()) {
    assert.equal(control.rows[i].score, row.control);
    for (const key of ["control", "score"]) {
      const additional = longer.rows[i][key] - row[key];
      assert.ok(additional >= 1 && additional <= 5);
    }
  }
  assert.throws(() => lunchStudy(4, 5));
  assert.throws(() => lunchStudy(0, 0));
});
