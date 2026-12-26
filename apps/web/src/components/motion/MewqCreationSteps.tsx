import { useGT } from "gt-react";

export function MewqCreationSteps({ current }: { readonly current: 1 | 2 | 3 }) {
  const gt = useGT();
  const steps = [
    [1, gt("Choose a template")],
    [2, gt("Add your content")],
    [3, gt("Preview and export")],
  ] as const;
  return (
    <ol aria-label={gt("Video creation steps")} className="flex flex-wrap gap-x-4 gap-y-2 text-xs">
      {steps.map(([step, label]) => (
        <li
          key={step}
          aria-current={step === current ? "step" : undefined}
          className="flex items-center gap-1.5 text-muted-foreground aria-[current=step]:font-semibold aria-[current=step]:text-foreground"
        >
          <span
            aria-hidden
            className={
              step === current
                ? "grid size-5 place-items-center rounded-full bg-mewq-accent text-mewq-accent-foreground"
                : "grid size-5 place-items-center rounded-full border border-border"
            }
          >
            {step}
          </span>
          {label}
        </li>
      ))}
    </ol>
  );
}
