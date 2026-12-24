import type { SceneModule, ViewportSize } from "../shared/types";

/** A world whose code is fetched only when it is opened. */
export const createLater = (bring: () => Promise<SceneModule>): SceneModule => {
  let real: SceneModule | null = null;
  let size: ViewportSize | null = null;
  let gone = false;
  const own: SceneModule = {
    async init(ctx) {
      const world = await bring();
      if (gone) return;
      real = world;
      const ready = real.init(ctx);
      if (size) real.resize(size);
      await ready;
    },
    update: (dt, state) => real?.update(dt, state),
    resize(to) {
      size = to;
      real?.resize(to);
    },
    dispose() {
      gone = true;
      real?.dispose();
    },
  };
  // Whatever else it says about itself comes straight from the real one.
  return new Proxy(own, { get: (_, key) => (key in own ? own[key as keyof SceneModule] : real?.[key as keyof SceneModule]) });
};
