import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Hex } from "viem";

function parseEnvFile(path: string): Record<string, string> {
  const out: Record<string, string> = {};
  const text = readFileSync(path, "utf8");
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#") || !line.includes("=")) continue;
    const eq = line.indexOf("=");
    const key = line.slice(0, eq).trim();
    const value = line.slice(eq + 1).trim();
    out[key] = value;
  }
  return out;
}

export function loadAccountEnv(repoRoot: string): Record<string, string> {
  const file = parseEnvFile(resolve(repoRoot, "account/.env"));
  for (const [key, value] of Object.entries(file)) {
    if (!process.env[key]) process.env[key] = value;
  }
  return { ...file, ...process.env } as Record<string, string>;
}

export function requiredHex(env: Record<string, string>, name: string): Hex {
  const value = env[name];
  if (!value) throw new Error(`missing ${name}`);
  return (value.startsWith("0x") ? value : `0x${value}`) as Hex;
}

export function requiredText(env: Record<string, string>, name: string): string {
  const value = env[name];
  if (!value) throw new Error(`missing ${name}`);
  return value;
}
