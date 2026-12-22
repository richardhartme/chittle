import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

const ALLOWED_SCRIPTS = new Set(["migrate", "seed"]);
const name = process.argv[2];

if (!name || !ALLOWED_SCRIPTS.has(name)) {
  console.error(`Usage: node scripts/run-db.mjs <${[...ALLOWED_SCRIPTS].join("|")}>`);
  process.exit(1);
}

const sourceFile = path.resolve("src", "db", `${name}.ts`);
const bundledFile = path.resolve("dist", "db", `${name}.cjs`);

const run = (command, args) => {
  const result = spawnSync(command, args, { stdio: "inherit" });
  if (result.error) {
    console.error(result.error);
    process.exit(1);
  }
  process.exit(result.status ?? 1);
};

// In local dev the TypeScript source and tsx are present, so run live source.
// In the production container image only the bundled script exists (no devDependencies).
if (existsSync(sourceFile)) {
  const tsxBin = path.resolve("node_modules", ".bin", process.platform === "win32" ? "tsx.cmd" : "tsx");
  if (existsSync(tsxBin)) {
    run(tsxBin, [sourceFile]);
  }
}

if (existsSync(bundledFile)) {
  run(process.execPath, [bundledFile]);
}

console.error(`Neither ${sourceFile} (with tsx) nor ${bundledFile} was found. Run "npm run db:build" first.`);
process.exit(1);
