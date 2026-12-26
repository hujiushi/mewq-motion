import { T, useGT } from "gt-react";
import { BookmarkPlusIcon, HistoryIcon, PlayIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "../ui/button";
import {
  Menu,
  MenuCheckboxItem,
  MenuItem,
  MenuPopup,
  MenuSeparator,
  MenuTrigger,
} from "../ui/menu";
import type { MotionSeriesPreset } from "./motionCreationRecipe";

export interface MotionCreationRecipeChoices {
  readonly template: boolean;
  readonly model: boolean;
  readonly skills: boolean;
  readonly music: boolean;
}

export function MewqCreationRecipe({
  templateLabel,
  modelLabel,
  skillCount,
  hasRememberedMusic,
  seriesPresets = [],
  onApply,
  onSaveSeriesPreset,
  onNextSeriesEpisode,
}: {
  readonly templateLabel: string | null;
  readonly modelLabel: string | null;
  readonly skillCount: number;
  readonly hasRememberedMusic: boolean;
  readonly seriesPresets?: readonly MotionSeriesPreset[];
  readonly onApply: (choices: MotionCreationRecipeChoices) => void;
  readonly onSaveSeriesPreset?: (() => void) | undefined;
  readonly onNextSeriesEpisode?: ((presetId: string) => void) | undefined;
}) {
  const gt = useGT();
  const [overrides, setOverrides] = useState<Partial<MotionCreationRecipeChoices>>({});
  const template = templateLabel !== null && (overrides.template ?? true);
  const model = modelLabel !== null && (overrides.model ?? true);
  const skills = skillCount > 0 && (overrides.skills ?? true);
  const music = template && hasRememberedMusic && (overrides.music ?? true);
  const canApply = template || model || skills;
  if (
    templateLabel === null &&
    modelLabel === null &&
    skillCount === 0 &&
    seriesPresets.length === 0
  )
    return null;

  return (
    <Menu onOpenChange={(open) => open && setOverrides({})}>
      <MenuTrigger render={<Button size="compact" variant="outline" />}>
        <HistoryIcon />
        {seriesPresets.length > 0 ? <T>Series presets</T> : <T>Reuse last setup</T>}
      </MenuTrigger>
      <MenuPopup side="top" align="start">
        {seriesPresets.length > 0 && onNextSeriesEpisode ? (
          <>
            {seriesPresets.slice(0, 5).map((preset) => (
              <MenuItem key={preset.id} onClick={() => onNextSeriesEpisode(preset.id)}>
                <PlayIcon />
                <span className="min-w-0 flex-1 truncate">
                  {gt("{name} · Next EP{episode}", {
                    name: preset.name,
                    episode: String(preset.episodeNumber + 1).padStart(2, "0"),
                  })}
                </span>
              </MenuItem>
            ))}
            <MenuSeparator />
          </>
        ) : null}
        {templateLabel === null ? null : (
          <MenuCheckboxItem
            checked={template}
            closeOnClick={false}
            onCheckedChange={(checked) =>
              setOverrides((current) => ({ ...current, template: checked }))
            }
          >
            <span className="block min-w-0">
              <span className="block">
                <T>Template and video settings</T>
              </span>
              <span className="block truncate text-xs text-muted-foreground">{templateLabel}</span>
            </span>
          </MenuCheckboxItem>
        )}
        {modelLabel === null ? null : (
          <MenuCheckboxItem
            checked={model}
            closeOnClick={false}
            onCheckedChange={(checked) =>
              setOverrides((current) => ({ ...current, model: checked }))
            }
          >
            <span className="block min-w-0">
              <span className="block">
                <T>Model</T>
              </span>
              <span className="block truncate text-xs text-muted-foreground">{modelLabel}</span>
            </span>
          </MenuCheckboxItem>
        )}
        {skillCount > 0 ? (
          <MenuCheckboxItem
            checked={skills}
            closeOnClick={false}
            onCheckedChange={(checked) =>
              setOverrides((current) => ({ ...current, skills: checked }))
            }
          >
            {gt("Skills ({count})", { count: skillCount })}
          </MenuCheckboxItem>
        ) : null}
        {hasRememberedMusic ? (
          <MenuCheckboxItem
            checked={music}
            disabled={!template}
            closeOnClick={false}
            onCheckedChange={(checked) =>
              setOverrides((current) => ({ ...current, music: checked }))
            }
          >
            <T>Remembered music</T>
          </MenuCheckboxItem>
        ) : null}
        <MenuSeparator />
        <MenuItem disabled={!canApply} onClick={() => onApply({ template, model, skills, music })}>
          <T>Apply setup</T>
        </MenuItem>
        {onSaveSeriesPreset && templateLabel !== null ? (
          <MenuItem onClick={onSaveSeriesPreset}>
            <BookmarkPlusIcon />
            <T>Save as series preset</T>
          </MenuItem>
        ) : null}
      </MenuPopup>
    </Menu>
  );
}
