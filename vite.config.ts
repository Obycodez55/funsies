// @ts-expect-error node types aren't installed; only this file needs them
import { createHash } from "node:crypto";
// @ts-expect-error as above
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { pathTo, placeAt, TITLES, type Where } from "./src/shared/places";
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

const SITE = "https://funsies.obycodez.com";
const CARD_SLOT = /[ \t]*<!-- Its title and link picture.*?-->\n/;
/** What someone sees when they are sent a link. */
const PICTURED: Record<Where, string> = {
  space: "Saturn and its rings, with Jupiter behind",
  island: "A small house with a lit window on a beach at dusk, palm trees all round",
  sea: "Glowing jellyfish and striped fish under the sea",
  room: "Ade waving hello in his room, by the light of a lantern",
};
/** The code past space that someone who comes by that link is sure to need, so it can be asked for along with the rest. */
const NEEDED: Record<Where, string[]> = { space: [], island: ["beyond"], sea: ["beyond"], room: ["beyond", "room"] };
const cardFor = (place: Where): string => {
  const picture = `${SITE}/cards${place === "space" ? "/space" : pathTo(place)}.jpg`;
  const title = TITLES[place];
  const properties = {
    "og:type": "website", "og:site_name": TITLES.space, "og:title": title, "og:url": SITE + pathTo(place),
    "og:image": picture, "og:image:type": "image/jpeg", "og:image:width": "1200", "og:image:height": "630", "og:image:alt": PICTURED[place],
  };
  const tags = Object.entries(properties).map(([name, value]) => `<meta property="${name}" content="${value}" />`);
  return ["", `<title>${title}</title>`, ...tags, `<meta name="twitter:card" content="summary_large_image" />`].join("\n    ").slice(1) + "\n";
};

/**
 * Whatever makes the preview of a link never runs our code, so every address needs a page
 * that already says what it is. They are all the same page apart from that.
 */
const pagePerPlace = (): Plugin => ({
  name: "funsies-page-per-place",
  enforce: "post",
  transformIndexHtml: (html, { server, originalUrl }) =>
    server ? html.replace(CARD_SLOT, cardFor(placeAt((originalUrl ?? "/").split("?")[0]!))) : html,
  generateBundle(_options, bundle) {
    const page = bundle["index.html"];
    if (page?.type !== "asset") throw new Error("There is no page to give the links.");
    const html = String(page.source);
    if (!CARD_SLOT.test(html)) throw new Error("index.html has nowhere to put the title.");
    const codeFor = (place: Where): string => NEEDED[place].map((name) => {
      const chunk = Object.values(bundle).find((file) => file.type === "chunk" && file.name === name);
      if (!chunk) throw new Error(`There is no code called ${name} for ${pathTo(place)} to fetch.`);
      return `    <link rel="modulepreload" crossorigin href="/${chunk.fileName}">\n`;
    }).join("");
    for (const place of ["island", "sea", "room"] as const) {
      const source = html.replace(CARD_SLOT, cardFor(place)).replace(/(?=[ \t]*<\/head>)/, codeFor(place));
      this.emitFile({ type: "asset", fileName: `${pathTo(place).slice(1)}.html`, source });
    }
    page.source = html.replace(CARD_SLOT, cardFor("space"));
  },
});

/** A short mark for everything in public/ the page asks for by it, which changes whenever any of it does. */
const markFiles = async (): Promise<string> => {
  const hash = createHash("sha256");
  const entries = (await readdir("public", { recursive: true, withFileTypes: true })) as { name: string; parentPath: string; isFile(): boolean }[];
  // Link pictures and icons aren't: a new one shouldn't make everybody fetch every other file again.
  const paths = entries.filter((entry) => entry.isFile()).map((entry) => `${entry.parentPath}/${entry.name}`).filter((path) => !/^public\/(cards\/|favicon|apple-touch-icon)/.test(path)).sort();
  for (const path of paths) hash.update(path).update(await readFile(path));
  return hash.digest("hex").slice(0, 10);
};

export default defineConfig(async ({ command, mode }): Promise<UserConfig> => {
  const env = loadEnv(mode, process.cwd(), "");
  return {
    plugins: [pagePerPlace(), saveMeasurements(), serveUnderstanding(env.GEMINI_API_KEY)],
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
