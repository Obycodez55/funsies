// @ts-expect-error node types aren't installed; only this dev-server file needs them
import { mkdir, writeFile } from "node:fs/promises";
import { defineConfig, type Plugin } from "vite";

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

export default defineConfig({
  plugins: [saveMeasurements()],
  worker: { format: "es" },
  resolve: {
    alias: {
      "@": "/src",
    },
  },
});
