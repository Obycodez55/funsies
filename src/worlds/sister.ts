import { type BufferAttribute, Mesh, PlaneGeometry, Quaternion, type ShaderMaterial, Vector3 } from "three";
import type { RoomSound } from "../core/room-sound";
import { clamp, smooth } from "../shared/math";
import type { Ade, Part } from "./ade";
import type { Feet, Step } from "./ade-feet";
import { TENT, type Sheet } from "./room-extras";
import { createPrayerSteps, type Mat, QIBLA, type Stool } from "./room-prayer";
import { BED_AT, createStock, DOOR, FLOOR, KIND, ROOM, SEAT } from "./room-set";
import { spots } from "./room-spots";
import type { Things } from "./room-things";

const DOORWAY = (DOOR.near + DOOR.far) / 2;
const OUT = [ROOM.half + 9, DOORWAY] as const;
/** Inside the tent, on her knees. */
const DEN = [TENT.x + 0.3, TENT.z - 0.4] as const;
export const BED = { x: BED_AT.x + 0.2, y: FLOOR + 6.1, z: BED_AT.z + 1.8 };

/** The curtain in the doorway, which bunches aside when someone runs through it. */
export const createCurtain = (material: ShaderMaterial) => {
  const [wide, tall] = [DOOR.near - DOOR.far - 0.6, DOOR.high - FLOOR - 0.5];
  const stock = createStock();
  const flat = new PlaneGeometry(wide, tall, 60, 14);
  stock.add(flat, null, 0xffffff, KIND.cloth);
  const shape = stock.finish();
  const at = shape.getAttribute("position") as BufferAttribute;
  const tint = shape.getAttribute("tint") as BufferAttribute;
  const rest = Float32Array.from(at.array);
  const stripes = [[0.50, 0.10, 0.05], [0.62, 0.36, 0.10], [0.05, 0.20, 0.22], [0.60, 0.48, 0.32], [0.30, 0.04, 0.09]];
  for (let i = 0; i < at.count; i++) {
    const c = stripes[Math.floor(((at.getX(i) / wide + 0.5) * 60 + 0.1) / 3) % 5]!;
    tint.setXYZW(i, c[0]!, c[1]!, c[2]!, 0.9);
  }
  const mesh = new Mesh(shape, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  mesh.position.set(ROOM.half - 0.5, (DOOR.high + FLOOR) / 2 + 0.1, DOORWAY);
  mesh.rotation.y = -Math.PI / 2;
  let open = 0;
  let push = 0;
  let drawn = 1;
  let time = 0;
  const shapeIt = (): void => {
    for (let i = 0; i < at.count; i++) {
      const [x, y] = [rest[i * 3]!, rest[i * 3 + 1]!];
      const down = 0.5 - y / tall;
      const aside = open * smooth(0, 0.5, down) * 0.8;
      const fold = (0.24 + 0.4 * aside) * Math.sin((x / wide) * 42) * (0.5 + 0.5 * down);
      at.setXYZ(i, x - (x + wide / 2) * aside, y, fold + push * down * down * 3.2 + 0.12 * down * Math.sin(time * 0.9 + x * 0.5));
    }
    at.needsUpdate = true;
    shape.computeVertexNormals();
  };
  shapeIt();
  return {
    mesh,
    /** `who` is near it, or nobody is. */
    update(dt: number, who: Vector3 | null): void {
      time += dt;
      const near = who ? 1 - smooth(1.5, 5, Math.abs(who.x - ROOM.half)) : 0;
      open += (near - open) * (1 - Math.exp(-dt * (near > open ? 12 : 3.2)));
      push += ((near > 0.1 ? 0.7 * near : 0) - push) * (1 - Math.exp(-dt * 5));
      drawn += dt;
      if (open > 0.004 || drawn > 0.12) {
        drawn = 0;
        shapeIt();
      }
    },
    dispose: () => shape.dispose(),
  };
};

export type SisterStart = "out" | "here" | "abed" | "learning" | "drawing" | "praying" | "tent";
type Whim = "steal" | "copy" | "shadow" | "kickabout" | "hop" | "show" | "peekaboo" | "press" | "window" | "sulk" | "hide" | "leap" | "dance" | "table" | "beside";

/** What she needs of her brother and his things, to get up to anything with him. */
export interface Partner {
  feet: Feet;
  stool: Stool;
  things: Things;
  sheet: Sheet;
  /** Whether he could be got into a game just now. */
  free(): boolean;
  /** Whether there is a light to make shadows by. */
  lit(): boolean;
  /** Her own shadow on the wall. */
  cast(): void;
  /** She has eaten his orange. */
  eaten(): void;
}

/** What Ajoke, his little sister, gets up to. He puts on the show; she ruins it. */
export const createSister = (child: Ade, feet: Feet, brother: Ade, mat: Mat, say: (what: RoomSound, strong: number) => void) => {
  const prayer = createPrayerSteps(child, { mat, on: spots.prayHer, kept: new Vector3(-25.2, FLOOR + 6.2, -37.4), keptTurn: Math.PI / 2, from: [-16.4, -37.4], face: -Math.PI / 2 });
  let where: "out" | "coming" | "here" | "abed" | "rite" = "out";
  /** Which of her places she is in: beside him, at her table, or in the tent. */
  let den: "beside" | "table" | "tent" = "beside";
  let restless = 0;
  let next = 6;
  let prayIn = Infinity;
  let watched = "";
  let him: Partner | null = null;
  let game: Whim | null = null;
  let last: Whim | null = null;
  /** Changes with every game, so nothing left over from the one before still happens. */
  let turn = 0;
  let time = 0;
  /** How much of your attention he has had lately, and she hasn't. */
  let ignored = 0;
  let tickled = -9;
  let late = false;
  const later: Array<{ at: number; turn: number; run: () => void }> = [];
  const [a, r] = [new Vector3(), new Quaternion()];

  const after = (seconds: number, run: () => void): void => void later.push({ at: time + seconds, turn, run });
  const place = (): readonly [number, number] => (den === "tent" ? DEN : den === "table" ? spots.table : spots.beside);
  const facing = (): number => (den === "tent" ? -0.3 : den === "table" ? -0.25 : 0.22);
  const settle = (): void => {
    where = "here";
    restless = 0;
    next = 3.5 + 5 * Math.random();
  };
  /** Back to one of her places. */
  const home = (then: () => void = () => child.rest(), pace = 14): void => {
    den = spots.narrow || Math.random() < 0.6 ? "beside" : "table";
    feet.plan([...(child.base.stand ? [] : [{ as: "stand" } as const]), { go: place(), arms: "swing", pace }, { face: facing() }, { as: "kneel" }], () => {
      settle();
      then();
    });
  };
  const over = (then?: () => void, pace?: number): void => {
    game = null;
    turn++;
    him?.sheet.hide();
    home(then, pace);
  };
  const up = (): Step[] => (child.base.stand ? [] : [{ as: "stand" }]);
  const sit = (): void => {
    if (him && brother.base.stand) him.feet.plan(him.stool.fetch());
  };
  /** Turned to look at someone, from wherever they stand. */
  const to = (from: readonly [number, number], at: readonly [number, number]): number => Math.atan2(at[0] - from[0], at[1] - from[1]);
  const inHand = (): { at: Vector3; how: Quaternion } => {
    child.palmAt("R", a, r);
    return { at: a, how: r.identity() };
  };
  const atFeet = (who: Ade, spot_: readonly [number, number], turned: number) => {
    const at = new Vector3(spot_[0] + Math.sin(turned) * 3.4 * who.scale, FLOOR + 1.15, spot_[1] + Math.cos(turned) * 3.4 * who.scale);
    const how = new Quaternion();
    return () => ({ at, how });
  };

  const GAMES: Record<Whim, () => void> = {
    steal: () => {
      const { things, feet: his, stool } = him!;
      const { at } = things.props.orange.home;
      const by: [number, number] = [at.x + 2.4, at.z - 4.2];
      feet.plan([
        ...up(), { go: spots.behind, arms: "sneak", pace: 11 }, { go: [SEAT.x + 5.5, SEAT.z - 7.4], pace: 9 }, { go: by, pace: 8 }, { face: to(by, [at.x, at.z]) },
        { wait: 0.45, run: () => { if (things.props.orange.mode === "home") things.fly("orange", inHand, 0.3, 0.6); } },
        { wait: 0.35, arms: "run", run: () => say("squeak", 0.9) },
        ...(spots.narrow ? [[9, -27], [-3, -31], [-7, -20]] : [[17, -31], [1, -35], [-17, -27], [-15, -11], [-9, -22]]).map((go) => ({ go: go as [number, number], arms: "run" as const, pace: 31 })),
        { face: 0.75 },
      ], () => {
        if (things.props.orange.mode !== "his") return over();
        const eats = Math.random() < 0.45;
        child.start(eats ? "eat" : "giggle");
        after(eats ? 0.1 : 1.6, () => {
          if (eats) things.fly("orange", bite, 0.3, 0);
          else things.goHome("orange", 1.1);
        });
        after(eats ? 2.7 : 1.8, () => {
          brother.start(eats ? "shrug" : "giggle");
          if (eats) say("raspberry", 0.7);
        });
        after(eats ? 5.4 : 3.6, () => {
          if (eats) him!.eaten();
          child.start("proud", "R", 1.8);
        });
        after(eats ? 7.4 : 5.6, () => {
          sit();
          over();
        });
      });
      // He misses it a moment too late.
      const wait = (): void => {
        if (things.props.orange.mode !== "his" && things.props.orange.mode !== "fly") return after(0.15, wait);
        after(0.5, () => {
          if (him!.free()) brother.start("wow");
          after(0.75, () => {
            if (brother.quiet) return;
            his.plan([...stool.leave(spots.narrow), ...(spots.narrow ? [[9, -26], [4.5, -23]] : [[15, -27], [3, -31], [-11, -28], [-12, -14], [5, -23]]).map((go) => ({ go: go as [number, number], arms: "run" as const, pace: 27 })), { face: -0.8 }], () => brother.start("dribble", "R", 2.2));
          });
        });
      };
      after(1, wait);
    },
    copy: () => {
      // Behind his back she does whatever he does. When he looks, she is admiring the ceiling.
      const tricks = (["shrug", "clap", "kufi"] as const).map((one) => [Math.random(), one] as const).sort((x, y) => x[0] - y[0]);
      feet.plan([...up(), { go: spots.behind, arms: "sneak", pace: 11 }, { face: 0.1 }], () => {
        tricks.forEach(([, trick], i) => {
          const at = 0.4 + i * 4.6;
          const caught = i === 2;
          after(at, () => him!.free() && brother.start(trick));
          after(at + 0.45, () => child.start(trick === "kufi" ? "proud" : trick, "R", 1.6));
          after(at + (caught ? 1.1 : 2.3), () => {
            if (brother.act === "clap" || brother.act === "kufi" || him!.free()) brother.start("look", "R", 1.9);
          });
          after(at + (caught ? 1.75 : 2.45), () => child.start(caught ? "wow" : "freeze", "R", 1.7));
        });
        after(12.4, () => {
          child.start("giggle");
          brother.start("giggle");
        });
        after(14.4, () => over());
      });
    },
    shadow: () => {
      const stand: [number, number] = spots.narrow ? [-2.2, -14] : [-5.6, -12.4];
      feet.plan([...up(), { go: stand }, { face: to(stand, [SEAT.x, SEAT.z]) }], () => {
        child.start("beg", "R", 2.6);
        after(1.6, () => him!.free() && brother.start("shrug"));
        after(2.7, () => feet.plan([{ face: -1.95 }], () => {
          if (!him!.lit()) return over();
          child.start("mime");
          him!.cast();
          after(2.6, () => him!.free() && brother.start("look", "R", 2.2));
          after(5.2, () => him!.free() && brother.start("wince", "R", 1.6));
          after(6.2, () => feet.plan([{ face: 0.1 }], () => {
            child.start("proud", "R", 2.8);
            say("laugh", 0.7);
            after(1.2, () => him!.free() && brother.start("clap"));
            after(3, () => over());
          }));
        }));
      });
    },
    kickabout: () => {
      const { things, feet: his, stool } = him!;
      const [mine, yours] = [spots.pitchHer, spots.pitch];
      const [me, he] = [to(mine, yours), to(yours, mine)];
      const [toMe, toHim] = [atFeet(child, mine, me), atFeet(brother, yours, he)];
      let ready = 0;
      const pass = (n: number): void => {
        const fromHim = n % 2 === 0;
        const [who, other] = fromHim ? [brother, child] : [child, brother];
        who.start("kick", "R");
        after(0.27, () => {
          say("thump", 0.7);
          if (n === 5) {
            // The big one.
            things.drop("ball", new Vector3(10 + 6 * Math.random(), 40, 46));
            after(1.0, () => {
              child.start("wow");
              brother.start("wince", "R", 1.3);
            });
            after(3.2, () => {
              child.start("giggle");
              brother.start("giggle");
            });
            after(5.2, () => {
              things.goHome("ball", 1);
              sit();
              over();
            });
            return;
          }
          const seconds = 0.8 + 0.25 * Math.random();
          things.fly("ball", fromHim ? toMe : toHim, seconds, 1 + 7 * Math.random() ** 2, () => say("thump", 0.35));
          other.start("dribble", "R", 9);
          after(0.7, () => who.act === "kick" && who.start("dribble", "R", 9));
          after(seconds + 0.12, () => pass(n + 1));
        });
      };
      const set = (): void => {
        if (++ready < 2) return;
        things.fly("ball", toHim, 0.9, 2.5, () => after(0.25, () => pass(0)));
      };
      feet.plan([...up(), { go: mine, arms: "run", pace: 24 }, { face: me }], () => {
        child.start("dribble", "R", 20);
        set();
      });
      after(0.7, () => his.plan([...stool.leave(spots.narrow), { go: yours, pace: 19 }, { face: he }], () => {
        brother.start("dribble", "R", 20);
        set();
      }));
    },
    hop: () => {
      feet.plan([...up(), { go: spots.hopFrom, pace: 19 }, { face: 0 }, { wait: 0.4, arms: "hop" }, { go: spots.hopTo, arms: "hop", pace: 10 }, { face: -0.15, arms: "swing" }], () => {
        child.start("proud", "R", 2.2);
        after(2.4, () => over());
      });
    },
    show: () => {
      const { sheet } = him!;
      feet.plan([...up(), { go: spots.table, pace: 22 }, { face: -0.25 }, { as: "kneel" }], () => {
        child.start("draw");
        after(5.5 + 3 * Math.random(), () => {
          say("paper", 0.8);
          sheet.next();
          feet.plan([{ as: "stand" }, { go: spots.glassHer, arms: "hold", pace: 27 }, { face: 0.05 }], () => {
            child.start("show", "R", 6.4);
            say("squeak", 0.8);
            after(1.8, () => say("giggle", 0.7));
            after(3.4, () => him!.free() && brother.start(Math.random() < 0.5 ? "clap" : "wow"));
            after(6.5, () => feet.plan([{ go: spots.table, arms: "hold", pace: 17 }], () => over()));
          });
        });
      });
    },
    peekaboo: () => feet.plan([...up(), { go: spots.glassHer, arms: "run", pace: 24 }, { face: 0.08 }], () => {
      child.start("peekaboo");
      after(7.8, () => over(undefined, 22));
    }),
    press: () => feet.plan([...up(), { go: spots.glassHer, pace: 18 }, { face: 0.05 }], () => {
      child.start("press", "R", 5);
      say("tap", 0.4);
      after(5.1, () => {
        child.start("hello");
        after(1.9, () => over());
      });
    }),
    window: () => feet.plan([...up(), { go: spots.window, pace: 17 }, { face: Math.PI }], () => {
      child.start("look", "R", 5);
      after(5.1, () => over());
    }),
    sulk: () => feet.plan([...up(), { face: 2.5 }, { as: "kneel" }], () => {
      say("huff", 0.9);
      child.start("sulk");
      after(1.6, () => him!.free() && brother.start("look", "R", 2.4));
      after(13, () => over(() => child.start("hello")));
    }),
    hide: () => feet.plan([
      ...up(), { go: [ROOM.half - 12, DOORWAY], arms: "run", pace: 33 }, { go: OUT, pace: 33, run: () => say("cloth", 1) }, { wait: 1.6, arms: "sneak" }, { face: -Math.PI / 2 },
      { go: [ROOM.half - 1.5, DOORWAY], arms: "sneak", pace: 8 },
    ], () => {
      child.start("freeze", "R", 1.9);
      after(2, () => over(() => child.start("giggle"), 24));
    }),
    leap: () => feet.plan(up(), () => {
      child.start("leap");
      after(1.9, () => {
        child.start("proud", "R", 1.4);
        after(1.5, () => over());
      });
    }),
    dance: () => {
      const on: [number, number] = spots.narrow ? [spots.beside[0] + 1, spots.beside[1]] : [-7.5, -15];
      feet.plan([...up(), { go: on }, { face: 0.35 }], () => {
        child.start("dance");
        const check = (): void => {
          if (brother.act === "drum") return after(0.4, check);
          child.start("clap");
          after(1.8, () => over());
        };
        after(2, check);
      });
    },
    table: () => {
      den = "table";
      game = null;
      feet.plan([...up(), { go: place() }, { face: facing() }, { as: "kneel" }], () => {
        settle();
        next = 16;
        child.start("draw");
      });
    },
    beside: () => {
      game = null;
      home();
    },
  };
  /** The orange, held up to be eaten. */
  const bite = (): { at: Vector3; how: Quaternion } => {
    child.palmAt("L", a, r);
    child.head.localToWorld(spare.set(-0.1, -1.9, 4.3));
    return { at: a.lerp(spare, 0.45), how: r.identity() };
  };
  const spare = new Vector3();
  /** The hiding is over. She never left her place for it. */
  const found = (): void => {
    game = null;
    restless = 0;
  };
  const play = (what: Whim): boolean => {
    if (game || !him || where !== "here") return false;
    turn++;
    game = last = what;
    child.rest();
    GAMES[what]();
    return true;
  };
  /** What takes her fancy. */
  const whim = (): void => {
    if (!him) return;
    const orange = him.things.props.orange;
    const could: Array<readonly [Whim | "sleep" | "hello", number]> = [["show", 2], ["peekaboo", 1.3], ["press", 1], ["table", 1.2], ["beside", den === "beside" ? 0 : 1]];
    if (!spots.narrow) could.push(["hop", 1.5], ["window", 0.8]);
    if (late) could.push(["sleep", 8]);
    if (him.free()) {
      if (orange.mode === "home" && orange.mesh.visible) could.push(["steal", 2.6]);
      if (him.things.props.ball.mode === "home") could.push(["kickabout", 2]);
      could.push(["copy", 2.4]);
      if (him.lit()) could.push(["shadow", 2.6]);
    }
    const from = could.filter(([one]) => one !== last);
    let at = Math.random() * from.reduce((sum, [, weight]) => sum + weight, 0);
    const pick = from.find(([, weight]) => (at -= weight) <= 0)?.[0] ?? "beside";
    if (pick === "sleep") child.start("sleep");
    else if (pick === "hello") child.start("hello");
    else play(pick);
  };
  const reset = (): void => {
    game = null;
    turn++;
    later.length = 0;
    ignored = 0;
    him?.sheet.hide();
  };

  return {
    child, mat,
    /** Her brother, his feet and his things. */
    join(partner: Partner): void {
      him = partner;
    },
    get here(): boolean {
      return where !== "out";
    },
    /** Out of bed, or on her way: anywhere she takes up room. */
    get beside(): boolean {
      return den !== "tent" && (where === "here" || where === "coming" || where === "rite");
    },
    get abed(): boolean {
      return where === "abed";
    },
    /** In the middle of something that he is in too. */
    get gaming(): boolean {
      return game === "steal" || game === "kickabout" || game === "copy" || game === "shadow";
    },
    /** Up to something he would watch. Not when she is behind his back. */
    get worthWatching(): boolean {
      return where === "here" && game !== null && game !== "copy" && game !== "sulk" && time % 5.5 < 4;
    },
    play,
    /** You did something for him. She noticed. */
    slighted(): void {
      ignored++;
    },
    /** You touched her. */
    poke(part: Part, at: Vector3): void {
      ignored = 0;
      if (where !== "here" || child.quiet) return void child.poke(part, at);
      if (game === "sulk") {
        // It never lasts.
        turn++;
        game = null;
        child.start("giggle");
        after(1.8, () => over(() => child.start("hello")));
        return;
      }
      if (game || feet.busy || child.act === "sleep") return void child.poke(part, at);
      if (part === "nose") child.start("boop");
      else if (part.startsWith("hand")) play("leap");
      else if ((part === "tummy" || part === "chest" || part.startsWith("foot") || part === "leg") && time - tickled < 5) {
        say("squeak", 1);
        play("hide");
      } else {
        if (part === "tummy" || part === "chest" || part.startsWith("foot") || part === "leg") tickled = time;
        if (child.act === "draw" && part === "arm") play("show");
        else child.poke(part, at);
      }
    },
    /** Where you find her. */
    find(how: SisterStart): void {
      reset();
      prayer.store();
      prayIn = Infinity;
      den = how === "tent" ? "tent" : how === "drawing" ? (spots.narrow ? "beside" : "table") : "beside";
      watched = brother.act;
      child.base.lie = 0;
      child.root.visible = how !== "out";
      if (how === "out") {
        where = "out";
        feet.put(OUT, "stand", -Math.PI / 2);
      } else if (how === "abed") {
        where = "abed";
        feet.put([BED.x, BED.z], "stand", 0);
        child.base.lie = 1;
        child.base.bed = BED.y;
        child.settle();
        child.start("abed");
      } else if (how === "learning") {
        where = "rite";
        feet.put(spots.learn, "kneel", 0.42);
        child.base.book.copy(spots.book).y += 2.3;
        child.base.book.x -= 0.6;
        child.start("recite");
      } else if (how === "praying") {
        where = "rite";
        prayer.ready();
        feet.put(prayer.on, "stand", QIBLA);
        child.start("pray");
      } else {
        feet.put(place(), "kneel", facing());
        settle();
        child.start(how === "drawing" ? "draw" : "idle");
        next = how === "drawing" ? 9 : how === "tent" ? 26 : 5;
      }
    },
    /** She comes running. */
    come(): void {
      if (where === "abed") return this.wake();
      if (where !== "out") return;
      reset();
      where = "coming";
      den = "beside";
      child.root.visible = true;
      feet.put(OUT, "stand", -Math.PI / 2);
      say("giggle", 0.6);
      feet.plan([{ go: [ROOM.half - 6, DOORWAY], pace: 30, arms: "run" }, { go: [ROOM.half - 14, DOORWAY], pace: 30, run: () => say("cloth", 1) }, { go: place(), pace: 28 }, { face: 0.22 }], () => {
        settle();
        child.start("hello");
        next = 2.5;
      });
    },
    /** Off to bed, of her own accord for once. */
    toBed(): void {
      if (where !== "here") return;
      reset();
      where = "coming";
      den = "beside";
      feet.plan([...(child.base.stand ? [] : [{ as: "stand" } as const]), { go: [-15.8, -36], arms: "swing", pace: 10 }, { wait: 1.2, arms: "up", run: () => say("yawn", 0.7) }, { face: 0 },
        { as: "stand", at: [BED.x, BED.z], run: () => Object.assign(child.base, { lie: 1, bed: BED.y }) }], () => {
        where = "abed";
        child.start("abed");
      });
    },
    wake(): void {
      if (where !== "abed") return;
      where = "coming";
      den = "beside";
      say("yawn", 0.7);
      child.base.lie = 0;
      feet.plan([{ as: "stand", at: [-15.8, -36] }, { wait: 0.8, arms: "up" }, { go: place(), arms: "swing", pace: 11 }, { face: 0.22 }, { as: "kneel" }], () => {
        settle();
        child.start("hello");
      });
    },
    /** She says it after him, higher. False if she is busy with something else. */
    echo(seconds: number): boolean {
      if (where !== "here" || feet.busy || game || ["sleep", "sulk"].includes(child.act)) return false;
      child.start("speak");
      after(seconds + 0.1, () => child.act === "speak" && child.start("giggle"));
      return true;
    },
    /** The lights came back, or went. */
    power(on: boolean): void {
      // Worth stopping a dance for.
      if (on && game === "dance" && !feet.busy) {
        turn++;
        after(5.2, () => game === "dance" && over());
        return child.start("cheer");
      }
      if (where !== "here" || feet.busy || game) return;
      child.start(on ? "cheer" : "wow");
      if (!on) say("gasp", 0.8);
    },
    /** You have hidden. So has she, for `seconds` at most. */
    cover(seconds: number): boolean {
      if (where !== "here" || feet.busy || game || ["sleep", "sulk", "speak"].includes(child.act)) return false;
      turn++;
      game = "peekaboo";
      child.start("cover", "L", seconds);
      after(seconds + 0.1, found);
      return true;
    },
    /** A moment after he does, and louder. */
    boo(): void {
      if (game !== "peekaboo" || child.act !== "cover") return;
      turn++;
      after(0.22, () => child.start("boo"));
      after(2.8, found);
    },
    /** You are cheering as well. */
    cheer(): void {
      if (child.act === "cheer") child.start("cheer", "L", 1.7);
    },
    hello(): void {
      if (where === "abed") this.wake();
      else if (where === "here" && !feet.busy && !game) child.start("hello");
    },
    /** A beat behind him, as little ones are. */
    pray(): void {
      if (where === "out" && Math.random() < 0.9) {
        this.come();
        prayIn = 0.5;
      }
      if (where === "here" || where === "abed") prayIn = where === "abed" ? 0.2 : 1.2;
    },
    /** The reading is over. */
    done(): void {
      if (where === "rite" && child.act === "recite") home(() => child.start("clap"));
    },
    /** `point` is what your hand is over, if anything. */
    update(dt: number, point: Vector3 | null, you: Vector3, isLate: boolean): void {
      time += dt;
      late = isLate;
      for (let i = 0; i < later.length; i++) {
        if (later[i]!.at > time) continue;
        const [one] = later.splice(i--, 1);
        if (one!.turn === turn) one!.run();
      }
      feet.update(dt);
      if (where === "out") return;
      // What they are playing with is yours now.
      if (game && him && ((game === "steal" && him.things.props.orange.mode === "yours") || (game === "kickabout" && him.things.props.ball.mode === "yours"))) {
        sit();
        over();
      }
      prayIn -= dt;
      if (prayIn < 0 && !feet.busy) {
        prayIn = Infinity;
        reset();
        const abed = where === "abed";
        child.base.lie = 0;
        where = "rite";
        feet.plan([{ as: "stand", ...(abed ? { at: [-15.8, -36] as const } : {}) }, ...prayer.down()], () => {
          child.start("pray");
          // Wherever he has got to, and half a moment after.
          if (brother.act === "pray") child.skip(Math.max(brother.since - 0.55, 0));
        });
      }
      if (where === "rite" && !feet.busy && child.act === "idle") feet.plan(prayer.up(), () => home());
      child.drowsy = late ? 0.55 : 0;
      const his = brother.act;
      if (where === "here" && !feet.busy && !game) {
        if (his !== watched) {
          if (his === "drum" && child.act !== "sleep") play("dance");
          else if (["bird", "octopus", "whale", "saturn"].includes(his)) child.start("wow");
          else if (his === "nose" || his === "tickle" || his === "tummy") child.start("giggle");
          watched = his;
        }
        if (game) return;
        // Asleep before the end of the story, every time.
        if (his === "read" && brother.since > 13 && child.act === "idle" && den === "beside") child.start("sleep");
        if (ignored > 6) {
          ignored = 0;
          return void play("sulk");
        }
        restless = child.act === "idle" || child.act === "draw" ? restless + dt : 0;
        if (restless > next && his !== "listen" && his !== "speak" && his !== "read" && prayIn === Infinity) {
          restless = 0;
          next = 4 + 6 * Math.random();
          whim();
        }
        if (child.act === "clap" && child.since > 3.2) child.rest();
      } else if (!game) watched = his;
      if (him?.sheet.mesh.visible) him.sheet.hold(child);
      child.update(dt, point, you);
    },
    /** Under the blanket this much. */
    get under(): number {
      return clamp(child.base.lie, 0, 1);
    },
  };
};
export type Sister = ReturnType<typeof createSister>;
