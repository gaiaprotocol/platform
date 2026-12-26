import { readFileSync } from "node:fs";
import type { Abi, Hex } from "viem";

/** What forge built. Run `forge build` first. */
export function compiled(source: string, name = source): { abi: Abi; bytecode: Hex } {
  const file = new URL(`../out/${source}.sol/${name}.json`, import.meta.url);
  const { abi, bytecode } = JSON.parse(readFileSync(file, "utf8"));
  return { abi, bytecode: bytecode.object };
}
