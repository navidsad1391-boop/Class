import { randomBytes, timingSafeEqual } from "node:crypto";
export const ROLES = ["police", "fire", "pilot", "engineer", "sea", "snow"];
export const KINDS = [
  "house",
  "fire",
  "person",
  "animal",
  "tree",
  "rock",
  "truck",
  "water",
];
export const COMMANDS = ["ready", "go", "help", "done"];
export const clean = (value, max = 80) =>
  String(value || "")
    .replace(/[\u0000-\u001f<>]/g, "")
    .trim()
    .slice(0, max);
export const secret = () => randomBytes(24).toString("hex");
export function tokenEqual(a, b) {
  return (
    typeof a === "string" &&
    typeof b === "string" &&
    a.length === b.length &&
    timingSafeEqual(Buffer.from(a), Buffer.from(b))
  );
}
export function missionInput(input) {
  if (!input || !clean(input.title)) throw Error("عنوان مأموریت را بنویس.");
  if (!Array.isArray(input.objects) || input.objects.length > 40)
    throw Error("حداکثر ۴۰ شیء مجاز است.");
  return {
    title: clean(input.title),
    description: clean(input.description, 600),
    objects: input.objects.map((o, i) => {
      if (!KINDS.includes(o.kind)) throw Error("نوع شیء معتبر نیست.");
      const number = (v, min, max) => {
        if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max)
          throw Error("موقعیت یا اندازه معتبر نیست.");
        return v;
      };
      return {
        id: String(i + 1),
        kind: o.kind,
        x: number(o.x, -10, 10),
        z: number(o.z, -10, 10),
        scale: number(o.scale, 0.3, 3),
        rotation: number(o.rotation, -20, 20),
      };
    }),
  };
}
export function publicRoom(room) {
  return {
    code: room.code,
    name: room.name,
    mission: room.mission,
    status: room.status,
    members: [...room.members.values()].map(
      ({ id, name, role, online, arrived }) => ({
        id,
        name,
        role,
        online,
        arrived,
      }),
    ),
    commanderId: room.commanderId,
    voiceEnabled: true,
  };
}
