import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// Only this game's site/ directory is generated. Never write to repository root,
// NOVARA pages-assets/, public/, dist/ or any existing deployment configuration.
const root = fileURLToPath(new URL("../", import.meta.url));
const result = spawnSync(
  process.execPath,
  [
    fileURLToPath(new URL("../node_modules/vite/bin/vite.js", import.meta.url)),
    "build",
    "--outDir",
    "site",
    "--emptyOutDir",
  ],
  {
    cwd: root,
    stdio: "inherit",
    env: {
      ...process.env,
      VITE_PAW_SERVER_URL: "",
      VITE_PAW_STATIC_ONLY: "true",
    },
  },
);
if (result.error) throw result.error;
process.exit(result.status ?? 1);
