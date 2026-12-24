import { CAN_UNDERSTAND } from "../core/understand";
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
    { skill: "sky", text: IS_TOUCH ? "Tap the sky. By day it brings rain, by night a shooting star" : "Click the sky. By day it brings rain, by night a shooting star" },
    { skill: "dive", text: "Something is moving in the deep water. Touch it" },
    { skill: "inside", text: "Someone lives in that house. Knock on the lit window, then knock again" },
    { skill: "leave", text: IS_TOUCH ? "Pinch all the way out to climb back to space" : "Scroll all the way out to climb back to space" },
  ],
  keys: IS_TOUCH
    ? [
        ["Your head", "Look around"],
        ["Drag the island", "Go round it"],
        ["Two fingers", "Come closer, or go round"],
        ["Drag across the sky", "Change the time of day"],
        ["Tap the sky", "Rain by day, a shooting star by night"],
        ["Touch the water", "Stir it. It glows at night"],
        ["Tap anything", "Birds, palms, crabs, the fire, the basket"],
        ["Drag the canoe", "Push it about"],
        ["Tap the jellyfish in the deep water", "Go under the sea"],
        ["Tap the lit window twice", "Go into the house"],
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
        ["D  R", "Dolphins, the falls"],
        ["Click the sky, or  S", "Rain by day, a shooting star by night"],
        ["O  G", "Open the basket, rattle the game"],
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
    { skill: "touch", text: "Touch a jellyfish" },
    { skill: "meet", text: "Someone in the rocks is watching. Lean in, slowly" },
    { skill: "still", text: "Keep very still, and the little ones come to look at you" },
    { skill: "day", text: "Drag across the bright surface to bring the night, and watch the deep" },
    { skill: "around", text: IS_TOUCH ? "Drag the water to go round the jellyfish" : "Drag the water, or use the arrow keys, to go round the jellyfish" },
    { skill: "zoom", text: IS_TOUCH ? "Spread two fingers to come closer" : "Scroll to come closer" },
    { skill: "leave", text: IS_TOUCH ? "Pinch all the way out to come up for air" : "Scroll all the way out to come up for air" },
  ],
  keys: IS_TOUCH
    ? [
        ["Your head", "Look around"],
        ["Tap a jellyfish", "It lights up, and so do the rest"],
        ["Lean in slowly", "The octopus comes to meet you"],
        ["Hold the octopus and move", "It follows your finger"],
        ["Keep still", "Little fish come to look at you"],
        ["Drag the water", "Go round the jellyfish"],
        ["Drag across the surface", "Change the time of day"],
        ["Two fingers", "Closer or further"],
        ["Pinch all the way out", "Back up to the island"],
      ]
    : [
        ["Your head", "Look around"],
        ["Click a jellyfish, or  W", "It lights up, and so do the rest"],
        ["Lean in slowly, or point at it and scroll", "The octopus comes to meet you"],
        ["Hold the octopus and move, or  O", "It reaches for your hand"],
        ["Keep still", "Little fish come to look at you"],
        ["Hold out your hand or the mouse", "The jellyfish drift towards it"],
        ["D", "Call the whale"],
        ["Move your hand or the mouse", "Stir the water"],
        ["Drag the water, or  ←  →   ↑  ↓", "Go round the jellyfish"],
        ["Scroll, or  +  −", "Closer or further"],
        ["Drag across the surface, or  ,  .", "Change the time of day"],
        ["T", "The next of the day's best moments"],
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
    { skill: "touch", text: "Say hello to Ade. Stroke his head, or tickle his tummy" },
    { skill: "touch", text: IS_TOUCH ? "Drag the ball or the orange to him, and see what he does" : "Drag him the ball or the orange, and see what he does" },
    { skill: "zoom", text: IS_TOUCH ? "Spread two fingers to come closer" : "Scroll to come closer" },
    { skill: "around", text: IS_TOUCH ? "Drag the wall to look round the room" : "Drag the wall, or use the arrow keys, to look round the room" },
    { skill: "leave", text: IS_TOUCH ? "Pinch all the way out to go back outside" : "Scroll all the way out to go back outside" },
  ],
  keys: IS_TOUCH
    ? [
        ["Your head", "Look around"],
        ["Rub Ade's head", "He likes that"],
        ["Tap his tummy, nose, feet or cap", "See what he does"],
        ["Tap his hand, then his palm", "High five"],
        ["Tap his ear", `${EAR}. Tap again to stop`],
        ["Drag the ball or the orange to him", "He plays with it, or eats it"],
        ["Tap the drum or the book", "He plays, or reads"],
        ["Tap the door", "Call his little sister, Ajoke"],
        ["Tap the lantern", "Put it out, or light it"],
        ["Tap the jar of sea water", "It glows"],
        ["Drag the wall", "Look round the room"],
        ["Two fingers", "Closer or further"],
        ["Pinch all the way out", "Back outside"],
      ]
    : [
        ["Your head", "Look around"],
        ["Rub Ade's head, or  1", "He likes that"],
        ["Click his tummy, nose or feet, or  2  3  5", "See what he does"],
        ["Click his hand, then his palm, or  4  twice", "High five"],
        ["Click his ear, or  V", `${EAR}. Again to stop`],
        ["Drag him the ball or the orange, or  6  7", "He plays with it, or eats it"],
        ["Click the drum or the book, or  8  9", "He plays, or reads"],
        ["A", "He makes an animal's shadow"],
        ["X", "He straightens his cap"],
        ["Click the door, or  Y", "Call his little sister, Ajoke"],
        ["Click the lantern, or  J", "Put it out, or light it"],
        ["W  S", "Shake the jar of sea water, spin the planets"],
        ["Drag the wall, or  ←  →   ↑  ↓", "Look round the room"],
        ["Scroll, or  +  −", "Closer or further"],
        [",  .   T", "Change the time of day"],
        ["0", "Back to where you began"],
        ["Scroll all the way out, or  Esc", "Back outside"],
        ["[  ]", "Depth strength"],
        ["Your hands", "Pinch to touch or drag, both to come closer"],
      ],
};
