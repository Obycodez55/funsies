# One Orbit: the space world

Status: proposed, for discussion. Replaces "World 1: Space Portal" in `funsies-spec.md`.

## The experience in one paragraph

Your screen is the window of a small, worn crew cabin orbiting Saturn. In about
four minutes you drift over the rings, fall into the planet's shadow, sit in the
dark while the rings glow with the sun behind them, and then sunrise breaks over
the limb and floods the cabin. It should feel like being there alone, not like
watching a space scene.

## What "realistic" means here

The test for every element: **could this be a frame from a real camera in a real
cabin?** If not, it is cut or reworked.

| Rule | Consequence |
|---|---|
| Real place | The planet is Saturn. Cassini photographs are the reference. |
| One sun | One hard light source. No coloured fill lights. Everything else is bounce: ringshine, planetshine, cabin lamps. |
| Real exposure | In sunlight the stars are nearly invisible. In shadow the "eye" adapts over a few seconds and thousands appear. |
| Real distance | Planet and stars do not shift when your head moves. Depth comes from the cabin, the glass and nearby ice. |
| Real materials | Scratched glass, worn paint, fabric, dust, fingerprints. Nothing pristine, no neon trim. |
| Real sound | Nothing is heard through vacuum. Sound comes from the cabin, the hull and you. |
| Real motion | Slow and heavy. No streaks, no random fireworks. |

**Deliberate cheats:** the orbit takes four minutes instead of many hours, the
sun is brighter than it would be at Saturn, and nearby ice is denser than in the
real rings.

### What this removes

Purple and teal nebulae, warp streaks, shooting stars, the supernova, the comet,
the cylinder station, the blue frame, Jupiter, Mars, Earth and the oversized
moon. It also removes the earlier pitch of ice tumbling *through* the window:
the cabin is sealed. Ice pings off the glass instead, which you hear and feel.

## The four minutes

| Time | Beat | What you see | What you hear |
|---|---|---|---|
| Before | **Closed** | Dark cabin, one standby lamp, light leaking at the shutter seam | Air handling, a distant pump |
| 0:00 | **Wake** | It finds your face, the lamp warms, you click, shutters grind open, glare then exposure settles | Relay click, motor, metal settling |
| 0:20 | **Day side** | Saturn fills more than half the glass, with ring shadows across its clouds | Cabin hum, hull ticking as it warms |
| 1:10 | **Ring crossing** | The rings thin to a line, then you pass through sparse ice | Grains pinging the hull, one hard knock |
| 1:50 | **Eclipse** | Sunlight reddens and dies in seconds; cabin lamps come up; the glass starts to reflect the cabin | Fans slow, the hull contracts, near silence |
| 2:10 | **In the shadow** | **Rings backlit in gold around a black planet**, stars, aurora at the pole, faint lightning | Your own closeness: breath, a low resonance |
| 3:20 | **Sunrise** | A red arc along the limb, then the sun; light sweeps across the cabin wall | A slow swell, the only musical moment |
| 4:00 | Loop | Blends back into the day side | |

The backlit rings are the image people should remember. The whole loop is staged
to earn them.

## How it responds to you

- **Lean in:** breath fogs the glass where your face is, then clears. Cabin sound
  drops away. Scratches and frost come into focus.
- **Move sideways:** the cabin has real depth. Each edge hides something: a moon
  behind the left frame, a taped photo on the right reveal, a handwritten note
  below the sill, the ship's own solar wing above.
- **Stay still:** a small moon slides out from behind the planet. Patience is
  rewarded with something slow, never a firework.
- **Leave:** the shutters close and the orbit holds. Come back and it resumes.
- **In the dark:** a faint reflection of the cabin, with a soft head-shaped
  silhouette that follows you. No webcam image is ever shown.

## Technical design

**Two spaces.** The cabin renders in centimetres with the existing off-axis rig.
Saturn, rings, moons, sun and stars render first through the same skewed frustum
with the eye fixed at the origin, so they behave as if infinitely far. This also
avoids depth-precision problems.

**Window scale.** Reduce from 2.3 to about 1.3. At 1440 px wide the view narrows
from 72° to 45° and edge stretching drops from about 24% to 8%. This is the fix
for egg-shaped planets.

**Saturn.** The current map is 2048 px around the whole globe, so a close planet
would show only a few hundred pixels across the screen. Use the map for colour
only and generate fine cloud bands, shear and storms in the shader. Limb haze
comes from an analytic scattering term lit by the sun, so it exists only where
sunlight reaches it.

**Rings.** One shader using the existing 2048 px radial profile plus procedural
fine ringlets. It needs planet shadow on rings, ring shadow on planet, and
separate reflected and transmitted light, because forward scattering is what
makes the backlit view glow. Up close it hands over to instanced ice.

**Cabin.** Modelled in code with bevelled edges and physically based materials.
Sunlight enters as a shadow-casting light; bounce is a small, cheap approximation
driven by what is outside.

**Glass.** Scratches that flare around the sun, dust, fingerprints, breath fog
kept in a small texture that accumulates and decays, and a faint reflection.

**Exposure.** One value per moment on the timeline, eased with separate
light-to-dark and dark-to-light speeds.

**Timeline.** One clock drives sun angle, exposure, lamps, ice and sound.
`?t=130` jumps to a moment and `?hold=1` freezes it, so any frame can be checked.

**Sound.** Generated in the browser, routed through a "hull" filter. The opening
click starts the audio, which browsers require.

**Performance.** 60 fps on an M1 Pro at full window size, with the resolution
governor as the safety net. Reduced motion keeps the light changes and removes
drift and shake.

## Build steps

Each step is one worker session and ends with captures at fixed `?t=` values.

| # | Step | Done when |
|---|---|---|
| 1 | Timeline, two-space rendering, window scale, exposure | Planet stays put against stars as the head moves; the planet stays round |
| 2 | Saturn: clouds, limb, terminator | A still at 0:20 passes the "real camera" test |
| 3 | Rings: both shadows, reflected and backlit | A still at 2:30 passes the same test |
| 4 | Sun, stars, moons, aurora, lightning | Stars appear only as the eye adapts |
| 5 | Cabin and shutters | It looks lived-in with the shutters closed |
| 6 | Glass: scratches, fog, reflection | Leaning in fogs the right spot and it clears |
| 7 | Ice crossing | Grains have clear depth and never cross the glass |
| 8 | Sound | Every beat is recognisable with eyes closed |
| 9 | Wake, absence and return, hidden details | A first-time visitor needs no instructions |
| 10 | Real-webcam tuning, performance, trailer | Tested on a real face; 60 fps; video exported |

Steps 2 and 3 are the gate. If those two stills are not convincing, stop and fix
them before building the cabin.

An independent Opus audit follows step 10.

## Risks

- **Cabin realism is the hardest part.** Code-built interiors easily look
  computer-generated. Mitigation: keep it dim, small and worn, and consider free
  CC0 surface textures.
- **Slow could become boring.** The hidden details and the eclipse must carry it.
  Test with someone who has never seen it.
- **Webcam feel is untested here.** All checks so far use the mouse simulation.

## Open decision

**Surface textures:** build every material in code, or download a few CC0
photographed surfaces (metal, fabric, scratches) for the cabin. Recommendation:
download them; this is where photographs beat code most clearly.
