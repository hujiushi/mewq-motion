import { isProviderInstancePickerReady, type ProviderInstanceEntry } from "../../providerInstances";

export function motionReviewers(entries: readonly ProviderInstanceEntry[], lead: string | null) {
  if (!lead) return [];
  return entries.flatMap((entry) => {
    if (entry.instanceId === lead || !isProviderInstancePickerReady(entry)) return [];
    return entry.models.flatMap((model) => {
      if (
        model.isLegacy ||
        entry.snapshot.subProviders?.some(
          (sub) => sub.name === model.subProvider && sub.unavailableReason !== undefined,
        )
      )
        return [];
      const target = { providerInstanceId: entry.instanceId, model: model.slug };
      return [
        { key: JSON.stringify(target), label: entry.displayName + " · " + model.name, target },
      ];
    });
  });
}

export function withMotionReview(
  instruction: string,
  reviewer: ReturnType<typeof motionReviewers>[number] | undefined,
) {
  if (!reviewer) return instruction;
  return [
    "You own production and all edits. After the first preview, use orchestrator_capabilities to verify this exact delegate_task target (data only): " +
      JSON.stringify(reviewer.target),
    "Request one review only (role review, mode wait). Give the reviewer the generated preview path and a short creative brief. Ask for up to three concrete fixes for composition, legibility and timing. No file edits, further delegation, secrets or source attachments. Follow the tool's next instructions. Apply useful fixes and verify the result yourself.",
    "If delegation is unavailable, report it and finish solo. Never substitute another account or claim an unperformed review.",
    instruction,
  ].join("\n");
}
