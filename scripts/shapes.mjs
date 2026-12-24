// Works out the shapes of Ade and his sister and keeps them in src/kept, so that
// nobody's device has to. Run `pnpm shapes` after changing src/worlds/ade-body.ts.
import { mkdir, writeFile } from "node:fs/promises";
import { createServer } from "vite";

const server = await createServer({ configFile: false, server: { middlewareMode: true, ws: false }, appType: "custom", optimizeDeps: { noDiscovery: true }, logLevel: "error" });
try {
  const { buildAde, buildSister, createBones } = await server.ssrLoadModule("/src/worlds/ade-body.ts");
  const { pack } = await server.ssrLoadModule("/src/worlds/kept-shapes.ts");
  const { DETAIL } = await server.ssrLoadModule("/src/worlds/detail.ts");
  await mkdir("src/kept", { recursive: true });
  for (const [name, coarse] of Object.entries(DETAIL)) {
    const parts = [];
    const shelf = { take: () => null, put: (...made) => parts.push(pack(...made)) };
    const straightOn = async () => {};
    await buildAde(createBones(), coarse, straightOn, shelf);
    await buildSister(createBones(), coarse * 1.1, straightOn, shelf);
    const file = Buffer.concat(parts);
    await writeFile(`src/kept/children-${name}.bin`, file);
    console.log(`children-${name}.bin: ${parts.length} shapes, ${Math.round(file.length / 1000)} KB`);
  }
} finally {
  await server.close();
}
