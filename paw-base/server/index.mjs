import express from "express";
import http from "node:http";
import { Server } from "socket.io";
import { fileURLToPath } from "node:url";
import { randomInt } from "node:crypto";
import {
  ROLES,
  COMMANDS,
  clean,
  secret,
  tokenEqual,
  missionInput,
  publicRoom,
} from "./model.mjs";
export function makeServer() {
  const app = express();
  app.disable("x-powered-by");
  const server = http.createServer(app);
  const origins = new Set(
    (process.env.PAW_ORIGINS || "").split(",").filter(Boolean),
  );
  const io = new Server(server, {
    maxHttpBufferSize: 64 * 1024,
    cors: {
      origin: (origin, cb) =>
        cb(
          null,
          !origin ||
            origins.has(origin) ||
            (!process.env.PAW_ORIGINS && process.env.NODE_ENV !== "production"),
        ),
    },
  });
  const rooms = new Map();
  const limits = new Map();
  app.use("/api", (req, res, next) => {
    const origin = req.headers.origin;
    if (
      origin &&
      (origins.has(origin) ||
        (!process.env.PAW_ORIGINS && process.env.NODE_ENV !== "production"))
    ) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
    }
    next();
  });
  app.get("/api/health", (_q, r) =>
    r.json({ ok: true, service: "paw-base", ephemeral: true }),
  );
  app.get("/api/ice", (_q, r) => {
    let ice = [];
    try {
      ice = JSON.parse(process.env.PAW_ICE_JSON || "[]");
    } catch {}
    r.json({ iceServers: Array.isArray(ice) ? ice : [] });
  });
  app.use(express.static(fileURLToPath(new URL("../dist/", import.meta.url))));
  const broadcast = (room) => io.to(room.code).emit("state", publicRoom(room));
  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [code, room] of rooms)
      if (
        now - room.updated > 6 * 60 * 60 * 1000 &&
        !Array.from(room.members.values()).some((m) => m.online)
      )
        rooms.delete(code);
    for (const [ip, v] of limits) if (v.until < now) limits.delete(ip);
  }, 60000);
  sweep.unref();
  io.on("connection", (socket) => {
    let room,
      member,
      rate = { at: Date.now(), count: 0 };
    const handler = (event, fn) =>
      socket.on(event, (data, ack = () => {}) => {
        if (typeof ack !== "function") ack = () => {};
        try {
          if (Date.now() - rate.at > 10000) rate = { at: Date.now(), count: 0 };
          if (++rate.count > 100)
            throw Error("کمی آرام‌تر؛ درخواست‌ها زیاد شدند.");
          ack({ ok: true, ...fn(data || {}) });
        } catch (e) {
          ack({ ok: false, error: e.message });
        }
      });
    const logged = () => {
      if (!room || !member || !member.online || member.socketId !== socket.id)
        throw Error("دوباره به پایگاه وصل شو.");
      room.updated = Date.now();
    };
    const commander = () => {
      logged();
      if (member.id !== room.commanderId)
        throw Error("این کار مخصوص فرمانده است.");
    };
    const bind = (r, m) => {
      if (room && room !== r) throw Error("ابتدا از پایگاه قبلی خارج شو.");
      room = r;
      member = m;
      member.online = true;
      member.socketId = socket.id;
      room.updated = Date.now();
      socket.join(room.code);
      broadcast(room);
      return {
        session: { code: room.code, id: member.id, token: member.token },
        state: publicRoom(room),
      };
    };
    handler("create", (data) => {
      if (room) throw Error("قبلاً وارد پایگاه شده‌ای.");
      const ip = socket.handshake.address;
      let v = limits.get(ip) || { count: 0, until: Date.now() + 3600000 };
      if (v.until < Date.now()) v = { count: 0, until: Date.now() + 3600000 };
      if (++v.count > 20 || rooms.size >= 300)
        throw Error("ساخت پایگاه فعلاً محدود شده؛ بعداً تلاش کن.");
      limits.set(ip, v);
      const name = clean(data.name, 24);
      if (!name) throw Error("نامت را بنویس.");
      let code;
      do {
        code = String(randomInt(100000, 1000000));
      } while (rooms.has(code));
      const m = {
        id: secret().slice(0, 16),
        token: secret(),
        name,
        role: "police",
        arrived: false,
      };
      const r = {
        code,
        name: clean(data.base, 32) || "پایگاه نجات",
        commanderId: m.id,
        members: new Map([[m.id, m]]),
        mission: null,
        status: "waiting",
        updated: Date.now(),
      };
      rooms.set(code, r);
      return bind(r, m);
    });
    handler("join", (data) => {
      if (room) throw Error("قبلاً وارد پایگاه شده‌ای.");
      const r = rooms.get(String(data.code));
      if (!r) throw Error("این کد پیدا نشد؛ از فرمانده کد تازه بگیر.");
      if (r.members.size >= 8) throw Error("پایگاه پُر است (۸ امدادگر).");
      const name = clean(data.name, 24);
      if (!name) throw Error("نامت را بنویس.");
      const m = {
        id: secret().slice(0, 16),
        token: secret(),
        name,
        role: "fire",
        arrived: false,
      };
      r.members.set(m.id, m);
      return bind(r, m);
    });
    handler("resume", (data) => {
      const r = rooms.get(String(data.code));
      const m = r?.members.get(data.id);
      if (!m || !tokenEqual(m.token, data.token))
        throw Error("پایگاه قبلی بسته شده؛ دوباره وارد شو.");
      if (m.socketId && m.socketId !== socket.id)
        io.sockets.sockets.get(m.socketId)?.disconnect(true);
      return bind(r, m);
    });
    handler("role", (data) => {
      logged();
      if (!ROLES.includes(data.role)) throw Error("نقش معتبر نیست.");
      member.role = data.role;
      broadcast(room);
      return {};
    });
    handler("mission", (data) => {
      commander();
      room.mission = missionInput(data);
      room.status = "waiting";
      for (const m of room.members.values()) m.arrived = false;
      broadcast(room);
      return {};
    });
    handler("alarm", () => {
      commander();
      if (!room.mission) throw Error("اول مأموریت را ذخیره کن.");
      room.status = "active";
      broadcast(room);
      io.to(room.code).emit("alarm", { title: room.mission.title });
      return {};
    });
    handler("command", (data) => {
      commander();
      if (!COMMANDS.includes(data.command)) throw Error("فرمان معتبر نیست.");
      if (data.command === "done") {
        room.status = "done";
        broadcast(room);
      }
      io.to(room.code).emit("command", { command: data.command });
      return {};
    });
    handler("arrive", () => {
      logged();
      if (room.status !== "active") throw Error("مأموریت هنوز اعلام نشده.");
      member.arrived = true;
      broadcast(room);
      return {};
    });
    handler("voice", (data) => {
      logged();
      const target = [...room.members.values()].find(
        (m) => m.id === data.to && m.online,
      );
      if (!target || target.id === member.id) throw Error("گیرنده متصل نیست.");
      if (member.id !== room.commanderId && target.id !== room.commanderId)
        throw Error("فقط ارتباط فرمانده مجاز است.");
      if (data.type === "offer" && member.id !== room.commanderId)
        throw Error("فقط فرمانده صدای گروه را آغاز می‌کند.");
      if (
        !["offer", "answer", "candidate", "stop"].includes(data.type) ||
        JSON.stringify(data.payload ?? {}).length > 16000
      )
        throw Error("پیام صوتی معتبر نیست.");
      io.to(target.socketId).emit("voice", {
        from: member.id,
        type: data.type,
        payload: data.payload,
      });
      return {};
    });
    socket.on("disconnect", () => {
      if (room && member?.socketId === socket.id) {
        member.online = false;
        room.updated = Date.now();
        broadcast(room);
      }
    });
  });
  return {
    app,
    server,
    io,
    close: async () => {
      clearInterval(sweep);
      await new Promise((r) => io.close(r));
    },
  };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { server } = makeServer();
  server.listen(
    Number(process.env.PORT) || 4100,
    process.env.BIND_HOST || "0.0.0.0",
    () => console.log("Paw Base ready"),
  );
}
