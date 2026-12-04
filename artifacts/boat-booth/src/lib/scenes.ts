// Scene background images, keyed by scene id — shared by create.tsx (shown
// while picking a scene) and the face compositor (the existing scene/body
// stays intact and only the marked face is replaced).
import pontoonImg from "@assets/pontoon_wi.jpg_1780096222900.jpeg";
import wakeImg from "@assets/wakesurfing.jpg_1780096222900.jpeg";
import bassImg from "@assets/bass_fishing.jpg_1780096222901.jpeg";
import boatCruisingImg from "@assets/boat_cruising.png";
import jetSkiingImg from "@assets/jet_skiing.png";
import trophyCatchImg from "@assets/trophy_catch.png";

export const SCENE_IMAGES: Record<string, string> = {
  "pontoon-sunset": pontoonImg,
  "wakesurfing": wakeImg,
  "bass-fishing": bassImg,
  "boat-cruising": boatCruisingImg,
  "jet-skiing": jetSkiingImg,
  "trophy-catch": trophyCatchImg,
};

// Face locations in the fixed scene assets, in original-image pixels. These
// select the intended person (the surfer, driver, or angler), not a bystander.
// Explicit landmarks also support the small faces in the wider boat scenes.
export const SCENE_FACE_TARGETS: Record<string, {
  bounds: [number, number, number, number];
  eyes: [[number, number], [number, number]];
}> = {
  "pontoon-sunset": { bounds: [633, 315, 16, 21], eyes: [[638, 322], [644, 322]] },
  "wakesurfing": { bounds: [743, 245, 30, 40], eyes: [[751, 260], [765, 258]] },
  "bass-fishing": { bounds: [525, 129, 37, 52], eyes: [[536, 147], [550, 148]] },
  "boat-cruising": { bounds: [199, 149, 59, 64], eyes: [[214, 173], [238, 175]] },
  "jet-skiing": { bounds: [282, 54, 34, 47], eyes: [[292, 74], [308, 75]] },
  "trophy-catch": { bounds: [272, 122, 60, 63], eyes: [[284, 140], [311, 140]] },
};
