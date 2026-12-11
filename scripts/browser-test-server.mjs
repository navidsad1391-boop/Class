// Isolated real backend for production-UI browser tests; never touches production data.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
const temporary = mkdtempSync(path.join(os.tmpdir(), "novara-browser-server-"));
const child = spawn(process.execPath, ["--import", "tsx", "server/index.ts"], {
  env: {
    ...process.env,
    NODE_ENV: "production",
    PORT: "5176",
    NOVARA_DATA_DIR: temporary,
    NOVARA_UPLOADS_DIR: path.join(temporary, "uploads"),
    NOVARA_CREATOR_PASSWORD: "browser-server-test-secret",
    NOVARA_ALLOWED_ORIGINS: "http://127.0.0.1:5176",
  },
  stdio: "inherit",
});
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => child.kill("SIGTERM"));
child.once("exit", (code) => {
  rmSync(temporary, { recursive: true, force: true });
  process.exit(code || 0);
});
