---
name: mewq-motion
description: Turn a local narration, soundtrack, or executable Style Kit into verified motion scenes in a MewQ Motion thread, then render and publish through workspace tools.
---

# Make a short motion video

Use the user-selected narration, soundtrack, and files as source material. Keep supplied titles and factual claims intact. If the creator selects the provided example narration, use the three beats in that file. Keep scene IDs stable across revisions.

Find the workspace tools by the `mewq_motion` prefix. If tools are deferred, use `tool_search` first.

## Executable Style Kit workflow (recommended for all 5 built-in templates & .mewqkit packs)

All five built-in templates (`dark-engraving-beat`, `hero-profile`, `historical-timeline`, `science-explainer`, `harbor-letters`) and any installed `.mewqkit` packages run on the deterministic L1/L2 Style Kit engine:

1. Call `mewq_motion_inspect_style_kit` with the target `kitId` to read locked safe zones, emotion palettes, 9 scene archetypes (`hero-monolith`, `plate-montage`, `odds-versus-card`, `tactical-route`, `medal-monument`, `quote-closing`, `timeline-chronicle`, `diagram-steps`, `postcard-closing`), L2 `customSlot` rules, L4 `masterGrade`, text budgets, and `imagePromptContract`.
2. When using a soundtrack, call `mewq_motion_analyze_beats` with the thread's audio `attachmentId` (or project-relative `audioPath`) to get frame-aligned `hits`, `soft`, `durationSeconds`, and `audioHash`.
3. Author a structured `MotionEpisodeSpec` JSON with contiguous scenes, verified facts, optional period-accurate plate images with `focalBox` coordinates, optional sanitized L2 inline SVG `customSlot`, optional `companionRatio` for dual-ratio (`16:9` + `9:16`) delivery, and optional `coverRatio` for same-token `cover.html` + `cover.png`.
4. Call `mewq_motion_render_episode` with `episode` (plus `attachmentId`/`audioPath` and `expectedAudioHash` when audio is attached). It runs Gate 1 + Gate 2 before rendering, applies the kit's L4 `MotionGrade` master look, renders a same-token cover, optionally renders the `companionRatio` master, and verifies Gate 3 + Gate 4.
5. If `qaReport.passed` is false, fix each blocking issue using its `sceneId`, `selector`, and `fixHint`, re-verify with `mewq_motion_render_episode` or `mewq_motion_qa_verify`, then call `mewq_motion_publish` with the returned `videoPath` and `storyboard.scenes`.
6. Use `mewq_motion_render_cover` to iterate standalone `16:9` / `9:16` / `3:4` / `1:1` same-token covers, and `mewq_motion_export_bundle` to generate Jianying/CapCut drafts, Premiere Pro FCP7 XML, and SRT subtitle bundles.

For custom freeform engraving code outside the kit archetypes and L2 `customSlot`, `mewq_motion_prepare_engraving` and `mewq_motion_render_engraving` remain available.

## Custom animation & built-in storyboard workflows

For your own animation, render the complete video as an MP4 inside the project. Choose scene boundaries from the actual composition. Call `mewq_motion_publish` with the title, project-relative MP4 path, and ordered scenes with stable `id`, `title`, `startSeconds`, and `endSeconds`. Start at zero and cover the full MP4 without gaps or overlaps. The workbench receives the clip files and thumbnails automatically.

For a revision, read the current storyboard with `mewq_motion_project`. Edit the original animation for the selected scene and render that scene as a separate MP4. Call `mewq_motion_replace` with its stable ID, the replacement path, and `expectedRelativePath` from the storyboard. Pass the creator's target duration in `seconds`. Re-export the updated cut when requested.

For legacy single-scene compatibility (`mewq_motion_create` / `mewq_motion_render` / `mewq_motion_export`), scenes automatically compile with the matching Style Kit's locked tokens.
