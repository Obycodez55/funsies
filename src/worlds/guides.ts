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
  hints: [{ skill: "leave", text: IS_TOUCH ? "Pinch to climb back to space" : "Scroll out to climb back to space" }],
  keys: IS_TOUCH
    ? [
        ["Your head", "Look around"],
        ["Two fingers together", "Back to space"],
      ]
    : [
        ["Your head", "Look around"],
        ["Scroll out", "Back to space"],
        ["−  or  Esc", "Back to space"],
        ["[  ]", "Depth strength"],
        ["Your hands", "Bring both together to go back"],
      ],
};
