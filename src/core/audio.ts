export interface AudioController {
  update(dt: number): void;
  dispose(): void;
}

export type EventSoundType = "comet" | "supernova" | "shootingStar" | "warpStreak";

export interface EventPanner {
  setPosition(x: number, y: number, z: number): void;
  playBurst(type: EventSoundType): void;
  dispose(): void;
}

interface SpaceAudioController extends AudioController {
  resumeOnInteraction(): void;
  createEventPanner(): EventPanner;
  /** Mechanical shutter servo + thunk. */
  playShutter(open: boolean): void;
  /** 0 = shutters closed (ambience muffled to a murmur), 1 = fully open. */
  setWindowMix(mix: number): void;
  /** Feed the tracked head distance (cm); leaning in brings up a low rumble. */
  setHeadDistance(zCm: number): void;
}

const createAudioContext = (): AudioContext | null => {
  const Ctx =
    window.AudioContext ||
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  return new Ctx();
};

const nullEventPanner: EventPanner = {
  setPosition() {},
  playBurst() {},
  dispose() {},
};

/** Looping white-noise buffer shared by the ambient bed and event whooshes. */
const createNoiseBuffer = (context: AudioContext): AudioBuffer => {
  const length = context.sampleRate * 2;
  const buffer = context.createBuffer(1, length, context.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  return buffer;
};

/**
 * Deep-space ambience, fully procedural per the spec: a sub-bass drone with a
 * slow binaural beat, a filtered-noise "air" bed that drifts, a whisper of
 * high starlight hiss — and a low rumble that swells as the head leans in.
 * No music, no media files. Silence is part of the feel.
 */
export const createSpaceAudio = (): SpaceAudioController => {
  const context = createAudioContext();

  if (!context) {
    return {
      resumeOnInteraction() {},
      update() {},
      dispose() {},
      createEventPanner: () => nullEventPanner,
      playShutter() {},
      setWindowMix() {},
      setHeadDistance() {},
    };
  }

  const noiseBuffer = createNoiseBuffer(context);

  const masterGain = context.createGain();
  masterGain.gain.value = 0.0;
  masterGain.connect(context.destination);

  // ── Drone: two barely-detuned sines beating at ~0.35 Hz, one quiet octave ──
  const droneFilter = context.createBiquadFilter();
  droneFilter.type = "lowpass";
  droneFilter.frequency.value = 170;
  droneFilter.Q.value = 0.7;
  const droneGain = context.createGain();
  droneGain.gain.value = 0.16;
  droneFilter.connect(droneGain);
  droneGain.connect(masterGain);

  const droneOscA = context.createOscillator();
  droneOscA.type = "sine";
  droneOscA.frequency.value = 55;
  const droneOscB = context.createOscillator();
  droneOscB.type = "sine";
  droneOscB.frequency.value = 55.35;
  const droneOscC = context.createOscillator();
  droneOscC.type = "sine";
  droneOscC.frequency.value = 110.2;
  const droneOscCGain = context.createGain();
  droneOscCGain.gain.value = 0.25;
  droneOscA.connect(droneFilter);
  droneOscB.connect(droneFilter);
  droneOscC.connect(droneOscCGain);
  droneOscCGain.connect(droneFilter);

  // ── Air: looping noise through a slowly wandering bandpass ─────────────────
  const airSource = context.createBufferSource();
  airSource.buffer = noiseBuffer;
  airSource.loop = true;
  const airFilter = context.createBiquadFilter();
  airFilter.type = "bandpass";
  airFilter.frequency.value = 320;
  airFilter.Q.value = 0.6;
  const airGain = context.createGain();
  airGain.gain.value = 0.03;
  airSource.connect(airFilter);
  airFilter.connect(airGain);
  airGain.connect(masterGain);

  // ── Starlight hiss: near-threshold high shelf of the same noise ────────────
  const hissSource = context.createBufferSource();
  hissSource.buffer = noiseBuffer;
  hissSource.loop = true;
  hissSource.playbackRate.value = 1.31;
  const hissFilter = context.createBiquadFilter();
  hissFilter.type = "highpass";
  hissFilter.frequency.value = 6200;
  const hissGain = context.createGain();
  hissGain.gain.value = 0.005;
  hissSource.connect(hissFilter);
  hissFilter.connect(hissGain);
  hissGain.connect(masterGain);

  // ── Lean-in rumble: sub sine + low-passed noise, driven by head distance ───
  const rumbleOsc = context.createOscillator();
  rumbleOsc.type = "sine";
  rumbleOsc.frequency.value = 34;
  const rumbleOscGain = context.createGain();
  rumbleOscGain.gain.value = 0;
  rumbleOsc.connect(rumbleOscGain);
  rumbleOscGain.connect(masterGain);

  const rumbleNoise = context.createBufferSource();
  rumbleNoise.buffer = noiseBuffer;
  rumbleNoise.loop = true;
  rumbleNoise.playbackRate.value = 0.5;
  const rumbleNoiseFilter = context.createBiquadFilter();
  rumbleNoiseFilter.type = "lowpass";
  rumbleNoiseFilter.frequency.value = 90;
  const rumbleNoiseGain = context.createGain();
  rumbleNoiseGain.gain.value = 0;
  rumbleNoise.connect(rumbleNoiseFilter);
  rumbleNoiseFilter.connect(rumbleNoiseGain);
  rumbleNoiseGain.connect(masterGain);

  let disposed = false;
  let phase = 0;
  let listenersAttached = false;
  let started = false;
  let sourcesStarted = false;
  let proximity = 0; // 0 = at/beyond neutral distance, 1 = leaning right in
  let windowMix = 0; // ambience starts muffled behind closed shutters

  const MASTER_TARGET = 0.5;
  const eventTypes: (keyof WindowEventMap)[] = ["pointerdown", "keydown", "touchstart"];

  const startMaster = (): void => {
    if (disposed || started) {
      return;
    }
    started = true;
    const now = context.currentTime;
    if (!sourcesStarted) {
      sourcesStarted = true;
      droneOscA.start(now);
      droneOscB.start(now);
      droneOscC.start(now);
      rumbleOsc.start(now);
      airSource.start(now);
      hissSource.start(now, Math.random());
      rumbleNoise.start(now);
    }
    masterGain.gain.cancelScheduledValues(now);
    masterGain.gain.setValueAtTime(masterGain.gain.value, now);
    masterGain.gain.linearRampToValueAtTime(
      MASTER_TARGET * (0.12 + 0.88 * windowMix),
      now + 2.5,
    );
  };

  const clearInteractionListeners = (): void => {
    eventTypes.forEach((type) => window.removeEventListener(type, resume));
    listenersAttached = false;
  };

  const resume = (): void => {
    if (disposed) return;
    if (context.state === "running") {
      startMaster();
      clearInteractionListeners();
      return;
    }
    void context
      .resume()
      .then(() => {
        if (disposed) return;
        startMaster();
        clearInteractionListeners();
      })
      .catch(() => {});
  };

  return {
    resumeOnInteraction() {
      if (disposed) return;
      if (context.state === "running") {
        startMaster();
        return;
      }
      if (!listenersAttached) {
        eventTypes.forEach((type) =>
          window.addEventListener(type, resume, { once: true, passive: true }),
        );
        listenersAttached = true;
      }
    },

    setHeadDistance(zCm: number) {
      // Rumble ramps in below ~48cm, full at ~30cm.
      proximity = Math.min(Math.max((48 - zCm) / 18, 0), 1);
    },

    setWindowMix(mix: number) {
      windowMix = Math.min(Math.max(mix, 0), 1);
    },

    playShutter(open: boolean) {
      if (disposed || context.state !== "running") return;
      const now = context.currentTime;
      const duration = open ? 1.5 : 1.0;

      // Servo: bandpassed noise sweeping with the plate travel.
      const src = context.createBufferSource();
      src.buffer = noiseBuffer;
      const filter = context.createBiquadFilter();
      filter.type = "bandpass";
      filter.Q.value = 1.4;
      filter.frequency.setValueAtTime(open ? 170 : 720, now);
      filter.frequency.exponentialRampToValueAtTime(open ? 760 : 150, now + duration);
      const g = context.createGain();
      g.gain.setValueAtTime(0, now);
      g.gain.linearRampToValueAtTime(0.085, now + duration * 0.2);
      g.gain.linearRampToValueAtTime(0.05, now + duration * 0.8);
      g.gain.linearRampToValueAtTime(0, now + duration);
      src.connect(filter);
      filter.connect(g);
      g.connect(masterGain);
      src.start(now);
      src.stop(now + duration + 0.05);

      // End thunk: soft sub impact as the plates seat.
      const thunkAt = now + duration - 0.08;
      const osc = context.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(52, thunkAt);
      osc.frequency.exponentialRampToValueAtTime(34, thunkAt + 0.22);
      const og = context.createGain();
      og.gain.setValueAtTime(0, thunkAt);
      og.gain.linearRampToValueAtTime(open ? 0.14 : 0.18, thunkAt + 0.02);
      og.gain.linearRampToValueAtTime(0, thunkAt + 0.26);
      osc.connect(og);
      og.connect(masterGain);
      osc.start(thunkAt);
      osc.stop(thunkAt + 0.3);
    },

    update(dt: number) {
      if (disposed || context.state !== "running") return;
      phase += dt;
      const now = context.currentTime;

      // Closed shutters muffle the ambience to a murmur.
      if (started) {
        masterGain.gain.setTargetAtTime(
          MASTER_TARGET * (0.12 + 0.88 * windowMix),
          now,
          0.35,
        );
      }

      // Slow spectral drift on the air bed — never settles, never repeats.
      airFilter.frequency.setTargetAtTime(320 + 90 * Math.sin(phase * 0.11), now, 0.6);
      airGain.gain.setTargetAtTime(0.026 + 0.01 * Math.sin(phase * 0.07 + 1.7), now, 0.8);

      // The drone filter breathes over ~40s.
      droneFilter.frequency.setTargetAtTime(160 + 40 * Math.sin(phase * 0.16), now, 0.9);

      // Starlight hiss fades in and out over minutes.
      hissGain.gain.setTargetAtTime(0.004 + 0.003 * Math.sin(phase * 0.023), now, 1.2);

      // Lean-in rumble follows proximity smoothly.
      const eased = proximity * proximity;
      rumbleOscGain.gain.setTargetAtTime(eased * 0.2, now, 0.3);
      rumbleNoiseGain.gain.setTargetAtTime(eased * 0.12, now, 0.3);
    },

    createEventPanner(): EventPanner {
      if (disposed) return nullEventPanner;
      const panner = context.createPanner();
      panner.panningModel = "HRTF";
      panner.distanceModel = "inverse";
      panner.refDistance = 1;
      panner.maxDistance = 200;
      panner.rolloffFactor = 0.5;
      const eventGain = context.createGain();
      eventGain.gain.value = 1;
      panner.connect(eventGain);
      eventGain.connect(masterGain);

      let pannerDisposed = false;

      const noiseWhoosh = (
        startFreq: number,
        endFreq: number,
        duration: number,
        peakGain: number,
        filterType: BiquadFilterType = "bandpass",
      ): void => {
        const now = context.currentTime;
        const src = context.createBufferSource();
        src.buffer = noiseBuffer;
        const filter = context.createBiquadFilter();
        filter.type = filterType;
        filter.Q.value = 1.1;
        filter.frequency.setValueAtTime(startFreq, now);
        filter.frequency.exponentialRampToValueAtTime(Math.max(endFreq, 1), now + duration);
        const g = context.createGain();
        g.gain.setValueAtTime(0, now);
        g.gain.linearRampToValueAtTime(peakGain, now + duration * 0.3);
        g.gain.linearRampToValueAtTime(0, now + duration);
        src.connect(filter);
        filter.connect(g);
        g.connect(panner);
        src.start(now);
        src.stop(now + duration + 0.05);
      };

      const sineSweep = (
        startFreq: number,
        endFreq: number,
        duration: number,
        peakGain: number,
      ): void => {
        const now = context.currentTime;
        const osc = context.createOscillator();
        osc.type = "sine";
        osc.frequency.setValueAtTime(startFreq, now);
        osc.frequency.exponentialRampToValueAtTime(Math.max(endFreq, 1), now + duration);
        const g = context.createGain();
        g.gain.setValueAtTime(0, now);
        g.gain.linearRampToValueAtTime(peakGain, now + duration * 0.25);
        g.gain.linearRampToValueAtTime(0, now + duration);
        osc.connect(g);
        g.connect(panner);
        osc.start(now);
        osc.stop(now + duration + 0.05);
      };

      return {
        setPosition(x: number, y: number, z: number) {
          if (pannerDisposed) return;
          panner.positionX.setValueAtTime(x, context.currentTime);
          panner.positionY.setValueAtTime(y, context.currentTime);
          panner.positionZ.setValueAtTime(z, context.currentTime);
        },
        playBurst(type: EventSoundType) {
          if (pannerDisposed || context.state !== "running") return;
          if (type === "comet") {
            // Airy pass-by: falling noise whoosh over a faint low tone.
            noiseWhoosh(1200, 280, 1.1, 0.05);
            sineSweep(180, 120, 1.1, 0.02);
          } else if (type === "supernova") {
            // Distant detonation: sub drop + soft low noise bloom.
            sineSweep(90, 42, 1.6, 0.11);
            noiseWhoosh(320, 80, 1.4, 0.06, "lowpass");
          } else if (type === "shootingStar") {
            // Quick bright streak.
            sineSweep(1900, 900, 0.3, 0.028);
            noiseWhoosh(5200, 2400, 0.28, 0.02, "highpass");
          } else {
            // Warp streak: fast rising-then-gone whoosh.
            noiseWhoosh(420, 2100, 0.35, 0.035);
          }
        },
        dispose() {
          if (pannerDisposed) return;
          pannerDisposed = true;
          panner.disconnect();
          eventGain.disconnect();
        },
      };
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      eventTypes.forEach((type) => window.removeEventListener(type, resume));
      const now = context.currentTime;
      masterGain.gain.cancelScheduledValues(now);
      masterGain.gain.linearRampToValueAtTime(0.0, now + 0.2);
      if (sourcesStarted) {
        droneOscA.stop(now + 0.25);
        droneOscB.stop(now + 0.25);
        droneOscC.stop(now + 0.25);
        rumbleOsc.stop(now + 0.25);
        airSource.stop(now + 0.25);
        hissSource.stop(now + 0.25);
        rumbleNoise.stop(now + 0.25);
      }
      window.setTimeout(() => {
        droneOscA.disconnect();
        droneOscB.disconnect();
        droneOscC.disconnect();
        droneOscCGain.disconnect();
        droneFilter.disconnect();
        droneGain.disconnect();
        airSource.disconnect();
        airFilter.disconnect();
        airGain.disconnect();
        hissSource.disconnect();
        hissFilter.disconnect();
        hissGain.disconnect();
        rumbleOsc.disconnect();
        rumbleOscGain.disconnect();
        rumbleNoise.disconnect();
        rumbleNoiseFilter.disconnect();
        rumbleNoiseGain.disconnect();
        masterGain.disconnect();
        void context.close();
      }, 300);
    },
  };
};
