import { CAN_UNDERSTAND } from "../core/understand";
import { IS_TOUCH } from "../shared/device";
import type { Guide } from "../shared/types";

/** What each place has to say about getting around in it. Ways in and out are told plainly; anything to be found is only ever hinted at, and the secrets never mentioned. */
export const SPACE_GUIDE: Guide = {
  name: "",
  hints: IS_TOUCH
    ? [
        { skill: "travel", text: "Drag to move through space" },
        { skill: "visit", text: "Tap a planet to fly to it" },
        { skill: "look", text: "Tilt your head to look around" },
        { skill: "zoom", text: "Pinch the screen to zoom" },
        { skill: "spin", text: "Drag a planet to spin it" },
        { skill: "feed", text: "A black hole. It looks hungry" },
      ]
    : [
        { skill: "look", text: "Move your head to look around" },
        { skill: "travel", text: "Drag to move through space" },
        { skill: "visit", text: "Click a planet to fly to it" },
        { skill: "zoom", text: "Scroll to zoom" },
        { skill: "hop", text: "Arrow keys jump between planets" },
        { skill: "spin", text: "Drag a planet to spin it" },
        { skill: "feed", text: "A black hole. It looks hungry" },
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
    { skill: "touch", text: "Go on, touch things" },
    { skill: "around", text: "There is more round the back" },
    { skill: "zoom", text: IS_TOUCH ? "Spread two fingers to come closer" : "Scroll to come closer" },
    { skill: "day", text: "Drag across the sky to change the time of day" },
    { skill: "sky", text: IS_TOUCH ? "Even the sky does something. Tap it" : "Even the sky does something. Click it" },
    { skill: "dive", text: "Something's moving in the deep water" },
    { skill: "inside", text: "Someone's home. Knock on the lit window" },
    { skill: "leave", text: IS_TOUCH ? "Pinch all the way out to climb back to space" : "Scroll all the way out to climb back to space" },
  ],
  keys: IS_TOUCH
    ? [
        ["Your head", "Look around"],
        ["Drag the island", "Go round it"],
        ["Two fingers", "Come closer, or go round"],
        ["Drag across the sky", "Change the time of day"],
        ["Tap anything", "See what it does"],
        ["Tap the jellyfish in the deep water", "Go under the sea"],
        ["Tap the lit window twice", "Go into the house"],
        ["Pinch all the way out", "Back to space"],
      ]
    : [
        ["Your head", "Look around"],
        ["Drag the island, or  ←  →   ↑  ↓", "Go round it"],
        ["Scroll, or  +  −", "Closer or further"],
        ["Drag across the sky, or  ,  .", "Change the time of day"],
        ["Click anything", "See what it does"],
        ["Letters and numbers", "Touch things without a mouse"],
        ["Click the jellyfish in the deep water, or  Enter", "Go under the sea"],
        ["Click the lit window twice, or  L  twice", "Go into the house"],
        ["0", "Back to where you began"],
        ["Scroll all the way out, or  Esc", "Back to space"],
        ["[  ]", "Depth strength"],
        ["Your hands", "Pinch to touch or drag, both to come closer or go back"],
      ],
};

export const SEA_GUIDE: Guide = {
  name: "sea-",
  hints: [
    { skill: "touch", text: "Go on, touch one" },
    { skill: "meet", text: "Someone in the rocks is watching you" },
    { skill: "still", text: "Try keeping very still" },
    { skill: "day", text: "Drag across the bright surface to change the time of day" },
    { skill: "around", text: IS_TOUCH ? "Drag the water to go round the jellyfish" : "Drag the water, or use the arrow keys, to go round the jellyfish" },
    { skill: "zoom", text: IS_TOUCH ? "Spread two fingers to come closer" : "Scroll to come closer" },
    { skill: "leave", text: IS_TOUCH ? "Pinch all the way out to come up for air" : "Scroll all the way out to come up for air" },
  ],
  keys: IS_TOUCH
    ? [
        ["Your head", "Look around"],
        ["Drag the water", "Go round the jellyfish"],
        ["Two fingers", "Closer or further"],
        ["Drag across the surface", "Change the time of day"],
        ["Tap anything", "See what it does"],
        ["Pinch all the way out", "Back up to the island"],
      ]
    : [
        ["Your head", "Look around"],
        ["Drag the water, or  ←  →   ↑  ↓", "Go round the jellyfish"],
        ["Scroll, or  +  −", "Closer or further"],
        ["Drag across the surface, or  ,  .", "Change the time of day"],
        ["Click anything", "See what it does"],
        ["Letters and numbers", "Touch things without a mouse"],
        ["0", "Back to where you began"],
        ["Scroll all the way out, or  Esc", "Back up to the island"],
        ["[  ]", "Depth strength"],
        ["Your hands", "Pinch to touch or drag, both to come closer or go back"],
      ],
};

const EAR = CAN_UNDERSTAND ? "Talk to him: he copies you, and does what you ask if you let him" : "He says back what you say, mostly";

export const ROOM_GUIDE: Guide = {
  name: "room-",
  hints: [
    { skill: "touch", text: "Say hello to Ade" },
    { skill: "touch", text: "Hand him something" },
    { skill: "zoom", text: IS_TOUCH ? "Spread two fingers to come closer" : "Scroll to come closer" },
    { skill: "around", text: IS_TOUCH ? "Drag the wall to look round the room" : "Drag the wall, or use the arrow keys, to look round the room" },
    { skill: "leave", text: IS_TOUCH ? "Pinch all the way out to go back outside" : "Scroll all the way out to go back outside" },
  ],
  keys: IS_TOUCH
    ? [
        ["Your head", "Look around"],
        ["Drag the wall", "Look round the room"],
        ["Two fingers", "Closer or further"],
        ["Tap anything, or drag it", "See what it does"],
        ["Tap Ade's ear", `${EAR}. Tap again to stop`],
        ["Tap the telescope, then again", "Look through it, to go back to space"],
        ["Pinch all the way out", "Back outside"],
      ]
    : [
        ["Your head", "Look around"],
        ["Drag the wall, or  ←  →   ↑  ↓", "Look round the room"],
        ["Scroll, or  +  −", "Closer or further"],
        ["Click anything, or drag it", "See what it does"],
        ["Click Ade's ear, or  V", `${EAR}. Again to stop`],
        ["Click the telescope, or  E.  Then again", "Look through it, to go back to space"],
        ["Letters and numbers", "Touch things without a mouse"],
        [",  .", "Change the time of day"],
        ["0", "Back to where you began"],
        ["Scroll all the way out, or  Esc", "Back outside"],
        ["[  ]", "Depth strength"],
        ["Your hands", "Pinch to touch or drag, both to come closer"],
      ],
};
