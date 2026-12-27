import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import type { AstroIntegration } from "astro";
import ts from "typescript";

const all = (text: string, pattern: RegExp) =>
  [...text.matchAll(pattern)].map(([, found]) => found);

/** Files of other alphabets than ours load when someone writes in them. */
const isOtherFont = (path: string) =>
  path.endsWith(".woff") || (path.endsWith(".woff2") && !/latin-(?!ext)/.test(path));

/**
 * What the app needs to open without a connection: everything that its page asks for, and what that
 * asks for in turn. Parts that load only when they are needed, such as the wallets, are left out.
 */
export async function neededBy(page: string, dist: URL): Promise<string[]> {
  const needed = new Set<string>();
  const follow = async (text: string): Promise<void> => {
    const paths = [
      ...all(text, /["'(=](\/_astro\/[\w.@-]+\.\w+)/g),
      // Parts of a script name each other like this. import("…") is for later.
      ...all(text, /\b(?:from|import)\s*["']\.\/([\w.@-]+\.js)["']/g).map(
        (name) => `/_astro/${name}`,
      ),
    ].filter((path) => path !== undefined && !needed.has(path) && !isOtherFont(path)) as string[];
    for (const path of new Set(paths)) {
      needed.add(path);
      if (/\.(?:js|css)$/.test(path))
        await follow(await readFile(new URL(`.${path}`, dist), "utf8"));
    }
  };
  await follow(page);
  return [...needed].sort();
}

/** Writes the service worker, once it is known which files the app is made of. */
export const serviceWorker: AstroIntegration = {
  name: "valhalla:service-worker",
  hooks: {
    "astro:build:done": async ({ dir, logger }) => {
      const page = await readFile(new URL("index.html", dir), "utf8");
      const files = await neededBy(page, dir);
      const source = await readFile(new URL("../sw/sw.ts", import.meta.url), "utf8");
      const code = ts.transpileModule(source, {
        compilerOptions: { target: ts.ScriptTarget.ES2023, removeComments: true },
      }).outputText;
      // The names of the files change with what is in them, but the page always has the same one.
      const version = createHash("sha256").update(page).update(code).digest("hex").slice(0, 12);
      const known = `const VERSION = "${version}";\nconst FILES = ${JSON.stringify(files)};\n`;
      await writeFile(new URL("sw.js", dir), known + code);
      logger.info(`${files.length} files stay on the phone`);
    },
  },
};
