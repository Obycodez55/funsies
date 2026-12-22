import { Vector3, type Object3D, type PerspectiveCamera } from "three";
import { DEFAULT_HEAD_Z_CM } from "../shared/constants";
import { IS_TOUCH } from "../shared/device";
import { clamp } from "../shared/math";

/**
 * Sound for the space world, all generated and all driven by where your head
 * is. Calm until you move: a warm chord that opens as you lean in, then strings
 * you play by swaying, planets that ring when you uncover them, and rocks that
 * rush past.
 *
 * Laptop speakers can't play much below 100 Hz, so nothing here relies on it.
 */

export interface SoundPlaces {
  /** Biggest first: the bigger the planet, the lower it rings. */
  planets: Object3D[];
  /** The planet others hide behind. */
  hero: Object3D;
  /** Rocks close enough to hear going by. */
  rocks: Object3D[];
}

// D major pentatonic, so any order of notes sounds good together.
const SCALE = [293.66, 329.63, 369.99, 440, 493.88, 587.33, 659.26, 739.99, 880, 987.77];
const CHORD = [110, 146.83, 220, 277.18, 329.63, 369.99];
const PLANET_NOTES = [146.83, 220, 277.18, 329.63, 369.99, 440, 493.88, 554.37];

/** How far your viewpoint moves, in cm, between one string and the next. */
const STRING_SPACING = 3;
const MASTER_LEVEL = 0.8;
const REVERB_SECONDS = 4.5;
/** The echo is most of the work; a long one makes phones miss their deadline and crackle. */
const LIGHT_REVERB_SECONDS = 1.4;
/** Steering the sound more often than this can't be heard, and piles up work. */
const UPDATE_SECONDS = 1 / 30;

/** The engine, on any audio context so it can also be rendered to a file. */
export const createSoundEngine = (context: BaseAudioContext, { planets, hero, rocks }: SoundPlaces, light = false) => {
  const rate = context.sampleRate;
  const gain = (level: number, to: AudioNode): GainNode => {
    const node = context.createGain();
    node.gain.value = level;
    node.connect(to);
    return node;
  };
  const sources: AudioScheduledSourceNode[] = [];
  const oscillator = (type: OscillatorType, frequency: number, to: AudioNode): OscillatorNode => {
    const node = context.createOscillator();
    node.type = type;
    node.frequency.value = frequency;
    node.connect(to);
    return node;
  };

  // ─── Output: everything into one limiter, with a large soft space around it ─
  const limiter = context.createDynamicsCompressor();
  limiter.threshold.value = -12;
  limiter.ratio.value = 12;
  limiter.attack.value = 0.004;
  limiter.connect(context.destination);
  const master = gain(0, limiter);

  const reverb = context.createConvolver();
  const impulse = context.createBuffer(2, rate * (light ? LIGHT_REVERB_SECONDS : REVERB_SECONDS), rate);
  for (let channel = 0; channel < 2; channel++) {
    const data = impulse.getChannelData(channel);
    let smooth = 0;
    for (let i = 0; i < data.length; i++) {
      const t = i / data.length;
      // The tail darkens as it fades, as it would in a real space.
      smooth += (Math.random() * 2 - 1 - smooth) * (0.7 - 0.6 * t);
      data[i] = smooth * Math.pow(1 - t, 3) * Math.min(1, i / (rate * 0.02));
    }
  }
  reverb.buffer = impulse;
  reverb.connect(gain(0.9, master));

  const noise = context.createBuffer(1, rate * 3, rate);
  const noiseData = noise.getChannelData(0);
  for (let i = 0; i < noiseData.length; i++) noiseData[i] = Math.random() * 2 - 1;

  const group = (level: number, wet: number): GainNode => {
    const node = gain(level, master);
    node.connect(gain(wet, reverb));
    return node;
  };
  const groups = {
    chord: group(0.8, 0.5),
    strings: group(0.45, 0.5),
    planets: group(0.8, 0.9),
    rocks: group(0.9, 0.25),
  };

  // ─── The chord: each note breathes on its own slow clock ────────────────────
  const chordFilter = context.createBiquadFilter();
  chordFilter.type = "lowpass";
  chordFilter.frequency.value = 500;
  chordFilter.connect(groups.chord);
  const chordNotes = CHORD.map((frequency, i) => {
    const pan = context.createStereoPanner();
    pan.pan.value = (i % 2 ? 1 : -1) * i * 0.13;
    pan.connect(chordFilter);
    const level = gain(0, pan);
    for (const cents of light ? [0] : [-6, 5]) {
      const osc = oscillator("sawtooth", frequency, level);
      osc.detune.value = cents;
      sources.push(osc);
    }
    return level;
  });

  // ─── Rocks: a rush of air whose loudness is how fast they cross your view ───
  const rockSounds = rocks.map((rock) => {
    const pan = context.createStereoPanner();
    pan.connect(groups.rocks);
    const level = gain(0, pan);
    const filter = context.createBiquadFilter();
    filter.type = "bandpass";
    filter.Q.value = 1.2;
    filter.connect(level);
    const source = context.createBufferSource();
    source.buffer = noise;
    source.loop = true;
    source.connect(filter);
    sources.push(source);
    return { rock, pan, level, filter, lastX: null as number | null };
  });
  for (const source of sources) source.start();

  // ─── Single notes ───────────────────────────────────────────────────────────
  /** Glassy pluck: a pure tone plus the uneven overtones of a struck bar. */
  const pluck = (frequency: number, loudness: number, pan: number, to: AudioNode, delay = 0): void => {
    const at = context.currentTime + delay;
    const panner = context.createStereoPanner();
    panner.pan.value = clamp(pan, -0.9, 0.9);
    panner.connect(to);
    [[1, 1, 1.6], [2.76, 0.28, 0.5], [5.4, 0.1, 0.16]].forEach(([ratio, share, seconds]) => {
      const level = gain(0, panner);
      level.gain.setValueAtTime(0, at);
      level.gain.linearRampToValueAtTime(loudness * share!, at + 0.004);
      level.gain.exponentialRampToValueAtTime(0.0001, at + seconds!);
      const osc = oscillator("sine", frequency * ratio!, level);
      osc.start(at);
      osc.stop(at + seconds! + 0.02);
      if (ratio === 1) osc.onended = () => panner.disconnect();
    });
  };

  // ─── What you can see ───────────────────────────────────────────────────────
  const at = new Vector3();
  const heroAt = new Vector3();
  const size = new Vector3();
  const onScreen = (object: Object3D, camera: PerspectiveCamera): Vector3 =>
    object.getWorldPosition(at).sub(camera.position).applyMatrix4(camera.projectionMatrix);

  /** 0 at the middle of the view, 1 where it slips out of sight. */
  const hiddenness = (planet: Object3D, camera: PerspectiveCamera): number => {
    planet.getWorldPosition(at).sub(camera.position);
    let behind = 0;
    if (planet !== hero) {
      hero.getWorldPosition(heroAt).sub(camera.position);
      const cover = Math.asin(Math.min(1, hero.getWorldScale(size).x / heroAt.length()));
      behind = cover / Math.max(at.angleTo(heroAt), 0.001);
    }
    at.applyMatrix4(camera.projectionMatrix);
    return Math.max(Math.abs(at.x), Math.abs(at.y), behind);
  };
  const seen = planets.map(() => null as boolean | null);

  let time = 0;
  let anchor: number | null = null;
  let lastX = 0;
  let turned = 0;
  let ringNote = 0;

  return {
    /** A soft knock as your fingers close on something, lower the bigger it is. */
    grab(sizeCm: number, pan: number): void {
      const step = Math.round(clamp(4 - 2 * Math.log2(sizeCm), 0, SCALE.length - 1));
      pluck(SCALE[step]! / 2, 0.3, pan, groups.planets);
    },

    /** A rush of air as a rock leaves your hand. */
    toss(force: number, pan: number): void {
      if (force < 0.05) return;
      const now = context.currentTime;
      const seconds = 0.5 + 0.7 * force;
      const panner = context.createStereoPanner();
      panner.pan.value = clamp(pan, -0.9, 0.9);
      panner.connect(groups.rocks);
      const level = gain(0, panner);
      level.gain.setValueAtTime(0, now);
      level.gain.linearRampToValueAtTime(0.15 + 0.4 * force, now + 0.05);
      level.gain.exponentialRampToValueAtTime(0.0005, now + seconds);
      const filter = context.createBiquadFilter();
      filter.type = "bandpass";
      filter.Q.value = 1.4;
      filter.frequency.setValueAtTime(500 + 1300 * force, now);
      filter.frequency.exponentialRampToValueAtTime(180, now + seconds);
      filter.connect(level);
      const source = context.createBufferSource();
      source.buffer = noise;
      source.connect(filter);
      source.start(now, Math.random());
      source.stop(now + seconds);
      source.onended = () => panner.disconnect();
    },

    /** A turning planet plays notes that slow down as the spin does. */
    spin(speed: number, pan: number, dt: number): void {
      turned += speed * dt;
      // Never more than about ten notes a second, however hard you flick it.
      if (speed < 0.15 || turned < Math.max(0.35, speed * 0.1)) return;
      turned = 0;
      ringNote = (ringNote + (Math.random() < 0.75 ? 1 : 3)) % SCALE.length;
      pluck(SCALE[ringNote]!, 0.1 + 0.16 * clamp(speed / 6, 0, 1), pan * 0.6 + (Math.random() - 0.5) * 0.5, groups.planets);
    },

    /** Call every frame once the camera is placed. Presence: 0 nobody there, 1 watching. */
    update(dt: number, camera: PerspectiveCamera, presence: number): void {
      if (dt <= 0) return;
      time += dt;
      const now = context.currentTime;
      master.gain.setTargetAtTime(MASTER_LEVEL * (light ? 1.6 : 1) * presence, now, 0.1);

      const { x, z } = camera.position;
      const speed = Math.abs(x - lastX) / dt;
      lastX = x;

      const close = clamp((DEFAULT_HEAD_Z_CM - z) / 28, 0, 1);
      chordFilter.frequency.setTargetAtTime(480 + 1900 * close * close, now, 0.2);
      chordNotes.forEach((level, i) => {
        const breath = 0.5 + 0.5 * Math.sin(time * (0.13 + i * 0.037) + i * 2.1);
        level.gain.setTargetAtTime((0.02 + 0.05 * breath) * (1 + 0.5 * close), now, 0.3);
      });

      // You pluck a string each time your view passes one, harder when faster.
      anchor ??= x;
      if (Math.abs(x - anchor) >= STRING_SPACING) {
        anchor += Math.trunc((x - anchor) / STRING_SPACING) * STRING_SPACING;
        const step = Math.round(anchor / STRING_SPACING) + 4;
        const index = ((step % SCALE.length) + SCALE.length) % SCALE.length;
        pluck(SCALE[index]!, 0.07 + 0.16 * clamp(speed / 90, 0, 1), x / 30, groups.strings);
      }

      planets.forEach((planet, i) => {
        const hidden = hiddenness(planet, camera);
        const was = seen[i];
        // The gap between the two limits stops a planet on the edge from chattering.
        const is = hidden > 1.05 ? false : hidden < 0.92 ? true : was ?? false;
        seen[i] = is;
        if (was !== false || !is) return;
        const pan = onScreen(planet, camera).x * 0.8;
        const note = PLANET_NOTES[i % PLANET_NOTES.length]!;
        [2, 3, 4].forEach((ratio, k) => pluck(note * ratio, 0.17 - k * 0.03, pan, groups.planets, k * 0.11));
      });

      for (const sound of rockSounds) {
        const across = onScreen(sound.rock, camera).x;
        const rush = sound.lastX === null ? 0 : Math.abs(across - sound.lastX) / dt;
        sound.lastX = across;
        const amount = clamp((rush - 0.25) / 3, 0, 1) * clamp(1.6 - Math.abs(across), 0, 1);
        sound.level.gain.setTargetAtTime(amount * 0.5, now, 0.06);
        sound.filter.frequency.setTargetAtTime(260 + 900 * amount, now, 0.06);
        sound.pan.pan.setTargetAtTime(clamp(across, -1, 1), now, 0.04);
      }
    },

    dispose(): void {
      for (const source of sources) source.stop();
      limiter.disconnect();
    },
  };
};

/** How long the invitation to turn sound on stays up. */
const HINT_MS = 9000;

/** Plays the engine live, from the first key press or tap browsers insist on. */
export const createSpaceSound = (places: SoundPlaces) => {
  let context: AudioContext | null = null;
  let engine: ReturnType<typeof createSoundEngine> | null = null;
  let since = 0;
  let resting = false;

  const hint = document.createElement("div");
  hint.className = "sound-hint visible";
  hint.textContent = IS_TOUCH ? "Tap for sound" : "Click or press a key for sound";
  document.body.appendChild(hint);
  const hideHint = (): void => hint.classList.remove("visible");
  const hintTimer = window.setTimeout(hideHint, HINT_MS);

  const close = (): void => {
    engine?.dispose();
    void context?.close();
    engine = context = null;
  };
  const open = (): void => {
    // Phones get a bigger buffer: a moment's delay is far less noticeable than crackling.
    context = new AudioContext({ latencyHint: IS_TOUCH ? "playback" : "interactive" });
    engine = createSoundEngine(context, places, IS_TOUCH);
  };
  const unlock = (): void => {
    if (!context) open();
    if (!resting && context!.state !== "running") void context!.resume();
    hideHint();
  };
  const onVisibility = (): void => {
    if (document.hidden) void context?.suspend();
    else if (!resting) void context?.resume();
  };
  // Phones only accept the end of a touch, not the start.
  const gestures = ["keydown", "pointerdown", "pointerup"] as const;
  for (const type of gestures) window.addEventListener(type, unlock);
  document.addEventListener("visibilitychange", onVisibility);

  const playing = (): boolean => context?.state === "running";

  return {
    /**
     * Turning the camera on can change how a phone plays sound, which garbles
     * anything already running. Start again on the new settings.
     */
    cameraSettled(): void {
      if (!IS_TOUCH || !context) return;
      close();
      open();
      void context!.resume();
    },
    update(dt: number, camera: PerspectiveCamera, presence: number): void {
      if (!context) return;
      // Nobody listening: stop working altogether, not just quietly.
      if (resting !== (presence === 0)) {
        resting = presence === 0;
        void (resting ? context.suspend() : context.resume());
      }
      since += dt;
      if (since < UPDATE_SECONDS || !playing()) return;
      engine!.update(since, camera, presence);
      since = 0;
    },
    grab(sizeCm: number, pan: number): void {
      if (playing()) engine!.grab(sizeCm, pan);
    },
    toss(force: number, pan: number): void {
      if (playing()) engine!.toss(force, pan);
    },
    spin(speed: number, pan: number, dt: number): void {
      if (playing()) engine!.spin(speed, pan, dt);
    },
    dispose(): void {
      window.clearTimeout(hintTimer);
      for (const type of gestures) window.removeEventListener(type, unlock);
      document.removeEventListener("visibilitychange", onVisibility);
      hint.remove();
      close();
    },
  };
};
