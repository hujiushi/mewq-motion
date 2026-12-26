import { type MotionClickModifier } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { updateClientSettings, useClientSettings } from "../../hooks/useSettings";
import { SettingsRow, SettingsSection } from "../settings/settingsLayout";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";
import { Switch } from "../ui/switch";

export function MewqShortcutSettings() {
  const gt = useGT();
  const range = useClientSettings((settings) => settings.motionRangeSelection);
  const toggle = useClientSettings((settings) => settings.motionToggleSelection);
  const autoSend = useClientSettings((settings) => settings.motionAutoSendRevision);
  const modifiers = {
    shift: gt("Shift + Left click"),
    ctrl: gt("Ctrl + Left click"),
    alt: gt("Alt + Left click"),
    meta: gt("Command / Windows + Left click"),
    disabled: gt("Disabled"),
  } satisfies Record<MotionClickModifier, string>;
  const rangeTitle = gt("Select a clip range");
  const toggleTitle = gt("Add or remove individual clips from the selection");

  function modifierSelect(
    label: string,
    value: MotionClickModifier,
    update: (next: MotionClickModifier) => void,
  ) {
    return (
      <Select
        value={value}
        onValueChange={(next) => {
          if (next !== null) update(next);
        }}
      >
        <SelectTrigger aria-label={label}>
          <SelectValue>{modifiers[value]}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {Object.entries(modifiers).map(([key, text]) => (
            <SelectItem key={key} value={key}>
              {text}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  }

  return (
    <SettingsSection id="motion-shortcuts" title={gt("Motion shortcuts")}>
      <SettingsRow
        title={rangeTitle}
        control={modifierSelect(rangeTitle, range, (next) => {
          void updateClientSettings({
            motionRangeSelection: next,
            ...(next !== "disabled" && next === toggle && { motionToggleSelection: range }),
          });
        })}
      />
      <SettingsRow
        title={toggleTitle}
        control={modifierSelect(toggleTitle, toggle, (next) => {
          void updateClientSettings({
            motionToggleSelection: next,
            ...(next !== "disabled" && next === range && { motionRangeSelection: toggle }),
          });
        })}
      />
      <SettingsRow
        title={gt("Send scene revisions immediately")}
        description={gt(
          "When enabled, the Agent button sends the revision with your current model. If the composer already has a draft, the revision is added for review.",
        )}
        control={
          <Switch
            checked={autoSend}
            aria-label={gt("Send scene revisions immediately")}
            onCheckedChange={(checked) =>
              void updateClientSettings({ motionAutoSendRevision: checked })
            }
          />
        }
      />
    </SettingsSection>
  );
}
