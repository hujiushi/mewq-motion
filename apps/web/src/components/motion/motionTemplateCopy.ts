import type { MotionTemplateField, MotionTemplateId } from "@t3tools/shared/motionTemplates";
import { msg } from "gt-react";

export const motionTemplateCopy = {
  "historical-engraving-beat": {
    sample: msg("Sample video · Zhou Yu at Red Cliffs"),
    example: msg("For example, Zhou Yu"),
    guide: msg("Tell a hero’s story in glowing engravings, cut to the music you choose."),
    name: msg("Dark Engraving · Historical Beats"),
    description: msg(
      "Make an original engraved history short from your soundtrack, with measured beats, a bound Skill, and editable render code.",
    ),
    outline: msg("Original soundtrack · Beat analysis · HyperFrames project"),
  },
  "hero-profile": {
    sample: msg("Sample video · Hua Mulan"),
    example: msg("For example, Hua Mulan"),
    guide: msg("Introduce a historical figure in the style of an archive documentary."),
    name: msg("Hero Profile"),
    description: msg(
      "Introduce a historical hero in an archive-documentary style, from one turning point to their legacy.",
    ),
    outline: msg("Person and period → Turning point → Legacy"),
  },
  "historical-timeline": {
    sample: msg("Sample video · The Silk Road"),
    example: msg("For example, Zhang Qian’s journey"),
    guide: msg("Show what happened and when, with dates and animated maps."),
    name: msg("Historical Timeline"),
    description: msg(
      "Explain a historical event with animated dates, maps, and a clear sequence of events.",
    ),
    outline: msg("Before the event → Turning point → Aftermath"),
  },
  "science-explainer": {
    sample: msg("Sample video · Why rainbows form"),
    example: msg("For example, why rainbows form"),
    guide: msg("Explain a question with simple animated diagrams."),
    name: msg("Science Explainer"),
    description: msg("Explain one concept with clean animated diagrams and an everyday example."),
    outline: msg("Question → How it works → Everyday example"),
  },
  "harbor-letters": {
    sample: msg("Sample video · A letter from the harbor"),
    example: msg("For example, a walk through Qingdao’s old town"),
    guide: msg("Introduce a place or route as an animated travel postcard."),
    name: msg("Harbor Letters"),
    description: msg(
      "Build a warm travel-journal short around a place, a route, or a sequence of landmarks.",
    ),
    outline: msg("Place name → Route or landmark → Postcard ending"),
  },
} satisfies Record<
  MotionTemplateId,
  {
    name: ReturnType<typeof msg>;
    description: ReturnType<typeof msg>;
    outline: ReturnType<typeof msg>;
    sample: ReturnType<typeof msg>;
    example: ReturnType<typeof msg>;
    guide: ReturnType<typeof msg>;
  }
>;

export const motionTemplateFieldCopy = {
  heroName: msg("Hero name"),
  eventName: msg("Historical event"),
  topic: msg("Science topic"),
  place: msg("Place or route"),
  focus: msg("Story focus"),
  duration: msg("Video duration (seconds)"),
  ratio: msg("Aspect ratio"),
  accent: msg("Template accent color"),
} satisfies Record<MotionTemplateField, ReturnType<typeof msg>>;
