import assert from "node:assert/strict";
import test from "node:test";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createServer } from "node:net";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { io, type Socket } from "socket.io-client";

test(
  "shared school identifiers, manager isolation, transactional quotas and host-independent persistence on real server",
  { timeout: 60000 },
  async (t) => {
    const directory = mkdtempSync(path.join(os.tmpdir(), "novara-schools-"));
    const probe = createServer();
    await new Promise<void>((r) => probe.listen(0, "127.0.0.1", r));
    const port = (probe.address() as any).port;
    await new Promise<void>((r) => probe.close(() => r()));
    let child: ReturnType<typeof spawn> | undefined;
    const sockets: Socket[] = [];
    const stop = async () => {
      if (child && child.exitCode === null) {
        const stopped = new Promise((r) => child!.once("exit", r));
        child.kill("SIGTERM");
        await stopped;
      }
      child = undefined;
    };
    const start = async () => {
      child = spawn(process.execPath, ["--import", "tsx", "server/index.ts"], {
        env: {
          ...process.env,
          PORT: String(port),
          NOVARA_DATA_DIR: directory,
          NOVARA_UPLOADS_DIR: path.join(directory, "uploads"),
          NOVARA_CREATOR_PASSWORD: "school-test-secret",
        },
        stdio: ["ignore", "pipe", "pipe"],
      });
      let output = "";
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(Error(output)), 10000);
        child!.stdout!.on("data", (b) => {
          output += b;
          if (output.includes("server listening")) {
            clearTimeout(timer);
            resolve();
          }
        });
        child!.stderr!.on("data", (b) => (output += b));
        child!.once("exit", () => {
          clearTimeout(timer);
          reject(Error(output));
        });
      });
    };
    t.after(async () => {
      sockets.forEach((s) => s.disconnect());
      await stop();
      rmSync(directory, { recursive: true, force: true });
    });
    await start();
    const call = async (
      p: string,
      token?: string,
      b?: any,
      method = b ? "POST" : "GET",
    ) => {
      const response = await fetch(`http://127.0.0.1:${port}/api${p}`, {
        method,
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        ...(b ? { body: JSON.stringify(b) } : {}),
      });
      return { status: response.status, ...((await response.json()) as any) };
    };
    const login = (email: string, password: string) =>
      call("/auth/login", undefined, { email, password });
    const creator = await login("navid.sad.1391", "school-test-secret");
    assert.equal(creator.status, 200);
    assert.equal((await call("/schools")).status, 401);
    const createSchool = (slug: string) =>
      call("/schools", creator.token, {
        name: `مدرسه ${slug}`,
        slug,
        manager_name: `مدیر ${slug}`,
        manager_login: `manager-${slug}`,
        manager_password: "manager-secret",
        max_classes: 2,
        max_students: 30,
      });
    const a = await createSchool("school-a");
    const b = await createSchool("school-b");
    assert.equal(a.status, 201, JSON.stringify(a));
    assert.equal(b.status, 201);
    assert.equal(a.school.slug, "school-a");
    assert(!JSON.stringify(a).includes("manager-secret"));
    const manager = await login("manager-school-a", "manager-secret");
    const other = await login("manager-school-b", "manager-secret");
    assert.equal((await call("/schools", manager.token)).schools.length, 1);
    assert.equal(
      (await call("/school-classes?school_id=" + b.school.id, manager.token))
        .status,
      403,
    );
    assert.equal(
      (await call("/schools", manager.token, { name: "bypass" })).status,
      403,
    );
    assert.equal(
      (
        await call(
          "/schools/" + a.school.id,
          manager.token,
          { max_students_override: 999 },
          "PUT",
        )
      ).status,
      403,
    );
    assert.equal(
      (await call("/billing/checkout", manager.token, {})).status,
      403,
    );
    const room = (slug: string, capacity: number) => ({
      school_id: a.school.id,
      title: `کلاس ${slug}`,
      slug,
      teacher_username: "room-teacher",
      teacher_password: "teacher-secret",
      max_students: capacity,
    });
    const first = await call(
      "/school-classes",
      manager.token,
      room("math-a", 20),
    );
    assert.equal(first.status, 201, JSON.stringify(first));
    assert(first.class.room_id);
    assert.equal(
      (await call("/school-classes", other.token, room("bypass", 1))).status,
      403,
    );
    assert.equal(
      (await call("/school-classes", manager.token, room("over-capacity", 11)))
        .status,
      400,
    );
    // Competing requests cannot both consume the same remaining school capacity.
    const races = await Promise.all(
      ["science-a", "english-a"].map((slug) =>
        call("/school-classes", manager.token, room(slug, 10)),
      ),
    );
    assert.equal(races.filter((r) => r.status === 201).length, 1);
    assert.equal(
      (await call("/school-classes", manager.token, room("third-class", 1)))
        .status,
      400,
    );
    assert.equal(
      (
        await call(
          "/school-classes/" + first.class.id,
          other.token,
          { max_students: 1 },
          "PUT",
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await call(
          "/school-classes/" + first.class.id,
          manager.token,
          { max_students: 21 },
          "PUT",
        )
      ).status,
      400,
    );
    assert.equal(
      (
        await call(
          "/rooms/" + first.class.id,
          creator.token,
          { max_students: 999 },
          "PUT",
        )
      ).status,
      403,
      "generic room edit must not bypass school quotas",
    );
    const unpriv = await call("/platform/admins", creator.token, {
      name: "ادمین بدون مجوز",
      login: "no-school-grant",
      password: "admin-secret",
      permissions: [],
    });
    assert.equal(unpriv.status, 201);
    const unprivLogin = await login("no-school-grant", "admin-secret");
    assert.equal((await call("/schools", unprivLogin.token)).status, 403);
    const host = await call("/rooms/math-a/teacher-login", undefined, {
      username: "room-teacher",
      password: "teacher-secret",
    });
    assert.equal(host.status, 200);
    const remote = await call("/rooms/math-a");
    assert.equal(remote.room.title, "کلاس math-a");
    assert(!remote.room.teacher_password_hash);
    const monitor = await call("/platform/monitor", creator.token);
    assert.equal(monitor.schools.length, 2);
    assert.equal(
      monitor.rooms.find((r: any) => r.slug === "math-a").school_id,
      a.school.id,
    );
    const updated = await call(
      "/schools/" + a.school.id,
      creator.token,
      {
        manager_login: "manager-reset",
        manager_password: "manager-new-secret",
      },
      "PUT",
    );
    assert.equal(updated.status, 200);
    assert.equal(updated.school.slug, "school-a");
    assert.equal(
      (await login("manager-school-a", "manager-secret")).status,
      401,
    );
    const support = await call("/support/tickets", manager.token, {
      sender_name: "مدیر مدرسه",
      message: "نیاز به راهنمایی",
    });
    assert.equal(support.status, 201);
    await stop();
    await start();
    const reentered = await login("manager-reset", "manager-new-secret");
    assert.equal(reentered.status, 200);
    assert.equal(
      (await call("/schools", reentered.token)).schools[0].slug,
      "school-a",
    );
    assert.equal(
      (await call("/school-classes?school_id=" + a.school.id, reentered.token))
        .classes.length,
      2,
    );
    assert.equal(
      (await call("/support/tickets", reentered.token)).tickets[0].messages[0]
        .message,
      "نیاز به راهنمایی",
    );
    assert.equal(
      (
        await call(
          "/schools/" + a.school.id,
          creator.token,
          { max_students_override: 29 },
          "PUT",
        )
      ).status,
      400,
    );
    assert.equal(
      (
        await call(
          "/school-classes/" + first.class.id,
          reentered.token,
          undefined,
          "DELETE",
        )
      ).status,
      200,
    );
    assert.equal(
      (
        await call("/rooms/math-a/teacher-login", undefined, {
          username: "room-teacher",
          password: "teacher-secret",
        })
      ).status,
      404,
    );
    assert.equal((await call("/rooms/math-a")).status, 404);
    const socket = io(`http://127.0.0.1:${port}`, {
      transports: ["websocket"],
      reconnection: false,
    });
    sockets.push(socket);
    await new Promise<void>((resolve, reject) => {
      socket.once("connect", resolve);
      socket.once("connect_error", reject);
    });
    const admission = await new Promise<any>((resolve, reject) =>
      socket
        .timeout(3000)
        .emit(
          "room:join",
          { slug: "math-a", token: host.roomToken },
          (err: any, r: any) => (err ? reject(err) : resolve(r)),
        ),
    );
    assert.equal(admission.ok, false);
    assert.equal(
      (
        await call(
          "/school-classes",
          reentered.token,
          room("new-after-delete", 20),
        )
      ).status,
      201,
    );
  },
);
