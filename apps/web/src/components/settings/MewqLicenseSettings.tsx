import type { MotionLicenseStatus, DesktopBridge } from "@t3tools/contracts";
import { useState, useEffect } from "react";
import { useGT } from "gt-react";
import { BadgeCheckIcon, KeyRoundIcon } from "lucide-react";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { SettingsSection } from "./settingsLayout";

type LicenseApi = NonNullable<DesktopBridge["motionLicense"]>;
export function MewqLicenseSettings({ license }: { license: LicenseApi }) {
  const gt = useGT();
  const [code, setCode] = useState("");
  const [status, setStatus] = useState<MotionLicenseStatus>();
  const [busy, setBusy] = useState(false);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Read the main process's verified lease when About opens.
  useEffect(() => {
    let current = true;
    void license({ action: "status" }).then(
      (value) => {
        if (current) setStatus(value);
      },
      () => {
        if (current) setStatus({ state: "storage" });
      },
    );
    return () => {
      current = false;
    };
  }, [license]);
  async function run(request: Parameters<LicenseApi>[0]) {
    setBusy(true);
    try {
      setStatus(await license(request));
    } catch {
      setStatus({ state: "storage" });
    } finally {
      setBusy(false);
      setCode("");
    }
  }
  const available = !!status && status.state !== "unconfigured" && status.state !== "storage";
  const label = !status
    ? gt("Loading")
    : status.state === "unconfigured"
      ? gt("Activation server not configured")
      : status.state === "storage"
        ? gt("Secure storage unavailable")
        : status.state === "denied"
          ? gt("Code rejected, expired or in use on another device")
          : status.state === "offline" && !status.plan
            ? gt("Connect to verify your license")
            : status.plan === "buyout"
              ? gt("Lifetime license")
              : status.plan === "subscription"
                ? gt("Subscription ends {date}", {
                    date: new Date(status.expires! * 1000).toLocaleDateString(),
                  })
                : gt("Not activated");
  return (
    <SettingsSection id="mewq-license" title={gt("Product activation")}>
      <div className="@container grid min-w-0 grid-cols-1 gap-3 p-3 text-sm sm:p-4">
        <div role="status" className="flex items-center gap-3">
          <span
            aria-hidden
            className="grid size-9 shrink-0 place-items-center rounded-lg bg-mewq-accent/10 text-mewq-accent"
          >
            {status?.plan ? (
              <BadgeCheckIcon className="size-5" />
            ) : (
              <KeyRoundIcon className="size-5" />
            )}
          </span>
          <div className="min-w-0 space-y-1">
            <p className="font-medium">{label}</p>
            {status?.until && (
              <p className="text-xs text-muted-foreground">
                {gt("Offline access until {date}", {
                  date: new Date(status.until * 1000).toLocaleString(),
                })}
              </p>
            )}
          </div>
        </div>
        {!status?.plan && (
          <form
            className="grid grid-cols-1 items-center gap-2 @min-[24rem]:grid-cols-[minmax(0,1fr)_auto]"
            onSubmit={(event) => {
              event.preventDefault();
              if (!busy && available && code.trim())
                void run({ action: "activate", code: code.trim().toUpperCase() });
            }}
          >
            <Input
              type="password"
              autoComplete="off"
              spellCheck={false}
              aria-label={gt("Activation code")}
              placeholder={gt("Activation code")}
              maxLength={64}
              disabled={!available || busy}
              value={code}
              onChange={(event) => setCode(event.target.value)}
            />
            <Button
              type="submit"
              size="sm"
              variant="motion"
              disabled={!available || busy || !code.trim()}
            >
              {gt("Activate license")}
            </Button>
          </form>
        )}
        <div className="flex flex-wrap gap-2 border-t border-(--mewq-divider)/50 pt-3">
          {(
            [
              ["buyoutUrl", gt("Buy once")],
              ["subscriptionUrl", gt("Subscription plans")],
            ] as const
          ).map(([key, text]) => {
            const url = status?.[key];
            return (
              <Button
                key={key}
                size="sm"
                variant="outline"
                disabled={!url}
                render={
                  url ? <a href={url} target="_blank" rel="noopener noreferrer" /> : undefined
                }
              >
                {text}
              </Button>
            );
          })}
          {available && (
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => void run({ action: "refresh" })}
            >
              {gt("Verify license")}
            </Button>
          )}
          {status?.plan && (
            <Button
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => void run({ action: "forget" })}
            >
              {gt("Clear local license")}
            </Button>
          )}
        </div>
        {status?.plan && (
          <p className="text-xs text-muted-foreground">
            {gt("Clearing removes local access only. Contact the seller to transfer devices.")}
          </p>
        )}
      </div>
    </SettingsSection>
  );
}
