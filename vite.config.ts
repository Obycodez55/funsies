// @ts-expect-error node types aren't installed; only this file needs them
import { createHash } from "node:crypto";
// @ts-expect-error as above
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { defineConfig, loadEnv, type Plugin, type UserConfig } from "vite";

declare const process: { env: Record<string, string | undefined>; cwd(): string };

/** Saves ?measure=1 recordings (see src/dev/measure.ts) to .measure/latest.json. */
const saveMeasurements = (): Plugin => ({
  name: "funsies-save-measurements",
  apply: "serve",
  configureServer(server) {
    const dir = `${server.config.root}/.measure`;
    server.ws.on("funsies:measure", async (data: unknown, client) => {
      try {
        await mkdir(dir, { recursive: true });
        await writeFile(`${dir}/latest.json`, JSON.stringify(data));
        client.send("funsies:measure-saved", { ok: true });
      } catch (error) {
        server.config.logger.error(`Saving the measurement failed: ${String(error)}`);
        client.send("funsies:measure-saved", { ok: false });
      }
    });
  },
});

/** Runs api/understand.ts here as Vercel would, so Ade can be talked to while building. */
const serveUnderstanding = (key: string | undefined): Plugin => ({
  name: "funsies-understanding",
  apply: "serve",
  configureServer(server) {
    if (key) process.env.GEMINI_API_KEY = key;
    else delete process.env.GEMINI_API_KEY;
    // So the voice test can show what he thought he heard.
    process.env.ADE_SHOWS_WORDS = "1";
    server.middlewares.use("/api/understand", async (incoming, res) => {
      const req = incoming as unknown as AsyncIterable<Uint8Array> & { method?: string; headers: Record<string, unknown> };
      try {
        const { POST } = (await server.ssrLoadModule("/api/understand.ts")) as { POST(request: Request): Promise<Response> };
        const parts: Uint8Array[] = [];
        for await (const part of req) parts.push(part);
        const headers = Object.entries(req.headers).flatMap(([name, value]) => (typeof value === "string" ? [[name, value] as [string, string]] : []));
        const body = await new Blob(parts as BlobPart[]).arrayBuffer();
        const answer = req.method === "POST" ? await POST(new Request("http://localhost/api/understand", { method: "POST", headers, body })) : new Response(null, { status: 405 });
        res.statusCode = answer.status;
        answer.headers.forEach((value, name) => res.setHeader(name, value));
        res.end(await answer.text());
      } catch (error) {
        server.config.logger.error(`Understanding failed: ${error instanceof Error ? error.message : "unknown"}`);
        res.statusCode = 500;
        res.end();
      }
    });
  },
});

/** A short mark for everything in public/, which changes whenever any of it does. */
const markFiles = async (): Promise<string> => {
  const hash = createHash("sha256");
  const entries = (await readdir("public", { recursive: true, withFileTypes: true })) as { name: string; parentPath: string; isFile(): boolean }[];
  const paths = entries.filter((entry) => entry.isFile()).map((entry) => `${entry.parentPath}/${entry.name}`).sort();
  for (const path of paths) hash.update(path).update(await readFile(path));
  return hash.digest("hex").slice(0, 10);
};

export default defineConfig(async ({ command, mode }): Promise<UserConfig> => {
  const env = loadEnv(mode, process.cwd(), "");
  return {
    plugins: [saveMeasurements(), serveUnderstanding(env.GEMINI_API_KEY)],
    // Here, a key is enough. A build understands nothing unless told to, so publishing can't turn it on by accident.
    define: {
      __ADE_UNDERSTANDS__: JSON.stringify(command === "serve" ? Boolean(env.GEMINI_API_KEY) : env.ADE_UNDERSTANDS === "1"),
      __FILES__: JSON.stringify(await markFiles()),
    },
    worker: { format: "es" },
    // On its own, so a change of ours doesn't make anyone fetch it again.
    build: { rolldownOptions: { output: { codeSplitting: { groups: [{ name: "three", test: /node_modules[\\/].*three/ }] } } } },
    resolve: { alias: { "@": "/src" } },
  };
});
