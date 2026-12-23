import { IS_TOUCH } from "../shared/device";
import type { Guide } from "../shared/types";

/** What each place has to say about getting around in it. */
export const SPACE_GUIDE: Guide = {
  name: "",
  hints: IS_TOUCH
    ? [
        { skill: "travel", text: "Drag to move through space" },
        { skill: "visit", text: "Tap a planet to fly to it" },
        { skill: "look", text: "Tilt your head to look around" },
        { skill: "zoom", text: "Pinch the screen to zoom" },
        { skill: "spin", text: "Drag a planet to spin it" },
        { skill: "feed", text: "A black hole. Tap it to feed it rocks" },
      ]
    : [
        { skill: "look", text: "Move your head to look around" },
        { skill: "travel", text: "Drag to move through space" },
        { skill: "visit", text: "Click a planet to fly to it" },
        { skill: "zoom", text: "Scroll to zoom" },
        { skill: "hop", text: "Arrow keys jump between planets" },
        { skill: "spin", text: "Drag a planet to spin it" },
        { skill: "feed", text: "A black hole. Click it to feed it rocks" },
      ],
  keys: IS_TOUCH
    ? [
        ["Drag", "Move through space"],
        ["Tap a planet", "Fly to it"],
        ["Drag a planet", "Spin it"],
        ["Two fingers", "Zoom"],
        ["Your head", "Look around"],
      ]
    : [
        ["Drag", "Move through space"],
        ["Click a planet", "Fly to it"],
        ["Drag a planet", "Spin it"],
        ["Scroll", "Zoom"],
        ["Arrow keys", "Jump between planets"],
        ["+  −", "Zoom"],
        ["Enter", "Go closer, where you can"],
        ["0", "Back to the start"],
        ["[  ]", "Depth strength"],
        ["Your head", "Look around"],
        ["Your hands", "Pinch to grab, both to zoom"],
      ],
};

export const ISLAND_GUIDE: Guide = {
  name: "island-",
  hints: [
    { skill: "around", text: IS_TOUCH ? "Drag the island to go round it" : "Drag the island, or use the arrow keys, to go round it" },
    { skill: "touch", text: IS_TOUCH ? "Touch the water, the birds, the palms" : "Touch things: the water, the birds, the palms" },
    { skill: "around", text: IS_TOUCH ? "There is a waterfall round the back. Hold your finger in it" : "There is a waterfall round the back. Press R, then hold your hand in it" },
    { skill: "zoom", text: IS_TOUCH ? "Spread two fingers to come closer" : "Scroll to come closer" },
    { skill: "day", text: "Drag across the sky to change the time of day" },
    { skill: "leave", text: IS_TOUCH ? "Pinch all the way out to climb back to space" : "Scroll all the way out to climb back to space" },
  ],
  keys: IS_TOUCH
    ? [
        ["Your head", "Look around"],
        ["Drag the island", "Go round it"],
        ["Two fingers", "Come closer, or go round"],
        ["Drag across the sky", "Change the time of day"],
        ["Touch the water", "Stir it. It glows at night"],
        ["Tap anything", "Birds, palms, crabs, the fire, the basket"],
        ["Drag the canoe", "Push it about"],
        ["Pinch all the way out", "Back to space"],
      ]
    : [
        ["Your head", "Look around"],
        ["Drag the island, or swipe sideways", "Go round it"],
        ["←  →   ↑  ↓", "Go round, higher or lower"],
        ["Scroll, or  +  −", "Closer or further"],
        ["Drag across the sky, or  ,  .", "Change the time of day"],
        ["T", "The next of the day's best moments"],
        ["Drag the water or the canoe", "Stir it, push it about"],
        ["Click anything", "Birds, palms, crabs, the fire, the basket"],
        ["W  C  L", "Water, canoe, window"],
        ["B  P  K", "Birds, a palm, crabs"],
        ["F  J", "The fire, the jetty lamp"],
        ["D  S  R", "Dolphins, a shooting star, the falls"],
        ["O  G", "Open the basket, rattle the game"],
        ["0", "Back to where you began"],
        ["Scroll all the way out, or  Esc", "Back to space"],
        ["[  ]", "Depth strength"],
        ["Your hands", "Pinch to touch or drag, both to come closer or go back"],
      ],
};
