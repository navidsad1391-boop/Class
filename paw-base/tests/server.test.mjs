import test from "node:test";
import assert from "node:assert/strict";
import { io } from "socket.io-client";
import { makeServer } from "../server/index.mjs";
import { missionInput, tokenEqual } from "../server/model.mjs";

test("mission validation rejects invalid, oversized and nonfinite scene data", () => {
  const mission = {
    title: "عملیات",
    objects: [{ kind: "fire", x: 0, z: 1, scale: 1, rotation: 0 }],
  };
  assert.equal(missionInput(mission).objects.length, 1);
  for (const invalid of [
    { ...mission, title: "" },
    { ...mission, objects: Array(41).fill(mission.objects[0]) },
    { ...mission, objects: [{ ...mission.objects[0], x: NaN }] },
    { ...mission, objects: [{ ...mission.objects[0], kind: "bad" }] },
  ])
    assert.throws(() => missionInput(invalid));
  assert.equal(tokenEqual("abc", "abd"), false);
  assert.equal(tokenEqual("abc", null), false);
});
test("real Socket.IO isolated groups, authority, roles, alarms, arrivals and token rejoin", async (t) => {
  const app = makeServer();
  await new Promise((r) => app.server.listen(0, "127.0.0.1", r));
  const origin = `http://127.0.0.1:${app.server.address().port}`;
  const clients = [];
  t.after(async () => {
    clients.forEach((c) => c.disconnect());
    await app.close();
  });
  const client = async () => {
    const s = io(origin, { transports: ["websocket"], reconnection: false });
    clients.push(s);
    await new Promise((resolve, reject) => {
      s.once("connect", resolve);
      s.once("connect_error", reject);
    });
    return s;
  };
  const emit = (s, event, data = {}) =>
    new Promise((resolve, reject) =>
      s.timeout(3000).emit(event, data, (e, r) => (e ? reject(e) : resolve(r))),
    );
  const commander = await client(),
    member = await client(),
    stranger = await client();
  const created = await emit(commander, "create", {
    name: "فرمانده",
    base: "پایگاه تست",
  });
  assert(created.ok);
  assert.match(created.session.code, /^\d{6}$/);
  const joined = await emit(member, "join", {
    code: created.session.code,
    name: "امدادگر",
  });
  assert(joined.ok);
  assert.equal(joined.state.members.length, 2);
  assert(!JSON.stringify(joined.state).includes(created.session.token));
  const separate = await emit(stranger, "create", { name: "تیم دیگر" });
  assert(separate.ok);
  assert.notEqual(separate.session.code, created.session.code);
  assert.equal(
    (await emit(member, "mission", { title: "تقلب", objects: [] })).ok,
    false,
  );
  assert.equal((await emit(member, "alarm")).ok, false);
  assert.equal((await emit(member, "role", { role: "creator" })).ok, false);
  assert.equal((await emit(member, "role", { role: "fire" })).ok, true);
  assert.equal(
    (
      await emit(commander, "mission", {
        title: "آتش جنگل",
        description: "حیوان را کمک کنید",
        objects: [{ kind: "animal", x: 0, z: 0, scale: 1, rotation: 0 }],
      })
    ).ok,
    true,
  );
  const alarm = new Promise((r) => member.once("alarm", r));
  assert((await emit(commander, "alarm")).ok);
  assert.equal((await alarm).title, "آتش جنگل");
  assert((await emit(member, "arrive")).ok);
  assert.equal(
    (
      await emit(stranger, "voice", {
        to: created.session.id,
        type: "offer",
        payload: { sdp: "bad" },
      })
    ).ok,
    false,
  );
  assert.equal(
    (
      await emit(member, "voice", {
        to: created.session.id,
        type: "offer",
        payload: {},
      })
    ).ok,
    false,
  );
  const oldSession = joined.session;
  member.disconnect();
  await new Promise((r) => setTimeout(r, 40));
  const restored = await client();
  assert.equal(
    (await emit(restored, "resume", { ...oldSession, token: "wrong" })).ok,
    false,
  );
  const result = await emit(restored, "resume", oldSession);
  assert(result.ok);
  assert.equal(
    result.state.members.find((m) => m.id === oldSession.id).arrived,
    true,
  );
  assert.equal(
    (await emit(restored, "command", { command: "done" })).ok,
    false,
  );
  assert((await emit(commander, "command", { command: "done" })).ok);
  const health = await (await fetch(origin + "/api/health")).json();
  assert.equal(health.ephemeral, true);
});
