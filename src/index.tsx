import {
  ButtonItem,
  ConfirmModal,
  DropdownItem,
  Field,
  PanelSection,
  PanelSectionRow,
  ProgressBarWithInfo,
  showModal,
  staticClasses,
} from "@decky/ui";
import { definePlugin, toaster } from "@decky/api";
import { useCallback, useEffect, useRef, useState } from "react";
import { BsGpuCard } from "react-icons/bs";
import {
  getStatus,
  installCandidate,
  installGuard,
  onBuildDone,
  reboot,
  resetOptions,
  Result,
  setMode,
  setOption,
  startBuild,
  Status,
  uninstall,
} from "./api";

const NEXT_BOOT: Record<string, string> = {
  steamos: "SteamOS driver (stock)",
  "ps5-once": "PS5 driver, next boot only",
  ps5: "PS5 driver, every boot",
};

const small = { fontSize: "12px", lineHeight: "16px", opacity: 0.8, whiteSpace: "pre-wrap" as const };

function confirm(title: string, description: string, ok: string, action: () => void, danger = false) {
  showModal(
    <ConfirmModal
      strTitle={title}
      strDescription={description}
      strOKButtonText={ok}
      bDestructiveWarning={danger}
      onOK={action}
    />,
  );
}

function note(res: Result, okTitle: string) {
  toaster.toast({ title: res.ok ? okTitle : "BC-250 GPU Driver", body: res.message || (res.ok ? "Done" : "Failed") });
}

function Content() {
  const [s, setS] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const alive = useRef(true);

  const refresh = useCallback(async () => {
    try {
      const st = await getStatus();
      if (alive.current) {
        setS(st);
        setError("");
      }
    } catch (e) {
      if (alive.current) setError(String(e));
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    refresh();
    const timer = setInterval(refresh, s?.build.running ? 1000 : 3000);
    const off = onBuildDone((b) => {
      toaster.toast({ title: b.ok ? "PS5 driver ready" : "PS5 driver build failed", body: b.message });
      refresh();
    });
    return () => {
      alive.current = false;
      clearInterval(timer);
      off();
    };
  }, [refresh, s?.build.running]);

  const run = async (fn: () => Promise<Result>, okTitle: string) => {
    setBusy(true);
    try {
      note(await fn(), okTitle);
    } catch (e) {
      toaster.toast({ title: "BC-250 GPU Driver", body: String(e) });
    }
    setBusy(false);
    refresh();
  };

  if (!s) {
    return (
      <PanelSection>
        <PanelSectionRow>
          <Field label={error ? "Backend error" : "Loading…"} description={error} />
        </PanelSectionRow>
      </PanelSection>
    );
  }

  const buildSection = (
    <PanelSection title={s.module.ready ? "PS5 driver build" : "Step 2 · Get the PS5 driver"}>
      {!s.module.ready && !s.build.running && (
        <PanelSectionRow>
          <div style={small}>
            {s.candidate.path
              ? "A PS5 driver build for this kernel is already on disk: install it, or build a fresh one."
              : "Build the PS5 driver for the running kernel."}
          </div>
        </PanelSectionRow>
      )}
      {s.build.running || s.build.ok !== null ? (
        <PanelSectionRow>
          <ProgressBarWithInfo
            nProgress={s.build.progress}
            indeterminate={s.build.running && s.build.progress <= 0}
            sOperationText={s.build.running ? s.build.step || "Starting…" : s.build.message}
          />
        </PanelSectionRow>
      ) : null}
      {s.build.running && s.build.compiled > 0 && (
        <PanelSectionRow>
          <div style={small}>
            Compiled {s.build.compiled} of ~{s.build.expected} files · {Math.floor(s.build.elapsed / 60)}m{" "}
            {s.build.elapsed % 60}s
          </div>
        </PanelSectionRow>
      )}
      {s.candidate.path && !s.build.running && (
        <PanelSectionRow>
          <ButtonItem
            layout="below"
            disabled={busy}
            description={`Found a ${s.candidate.source} for ${s.kernel} (${s.candidate.sha256}).`}
            onClick={() => run(installCandidate, "PS5 driver installed")}
          >
            Use this build
          </ButtonItem>
        </PanelSectionRow>
      )}
      <PanelSectionRow>
        <ButtonItem
          layout="below"
          disabled={busy || s.build.running || !s.toolkitTreeReady}
          description={
            s.toolkitTreeReady
              ? "Builds the PS5 driver for the running kernel (about 4 minutes). Needed after every SteamOS kernel update."
              : "The toolkit's kernel tree is not prepared for this kernel: rebuild the toolkit driver (bc250-audio-fix/patch-driver.sh) first."
          }
          onClick={() => run(startBuild, "Building the PS5 driver")}
        >
          {s.module.present ? "Rebuild PS5 driver" : "Build PS5 driver"}
        </ButtonItem>
      </PanelSectionRow>
    </PanelSection>
  );

  const r = s.running;
  const runningLabel =
    r.driver === "ps5" ? "PS5 driver (Kyty)" : r.driver === "stock" ? "SteamOS driver (stock)" : "No GPU driver loaded";
  const last = s.lastBoot;
  const switchDisabled = busy || !s.installed;

  return (
    <>
      <PanelSection title="Status">
        <PanelSectionRow>
          <Field label="Running now" description={r.computeUnits ? `${r.computeUnits} compute units` : undefined}>
            {runningLabel}
          </Field>
        </PanelSectionRow>
        <PanelSectionRow>
          <Field label="Next boot">{NEXT_BOOT[s.nextBoot]}</Field>
        </PanelSectionRow>
        <PanelSectionRow>
          <Field
            label="PS5 driver"
            description={s.module.ready ? `Built for ${s.module.kernel}` : s.module.problem}
          >
            {s.module.ready ? "Ready" : s.module.present ? "Needs rebuild" : "Not installed"}
          </Field>
        </PanelSectionRow>
        {last.result && (
          <PanelSectionRow>
            <Field label="Last PS5 boot" description={`${last.reason} (${last.time})`}>
              {last.result === "confirmed" ? "Worked" : last.result === "pending" ? "In progress" : "Fell back to stock"}
            </Field>
          </PanelSectionRow>
        )}
        {s.escapeHatch && (
          <PanelSectionRow>
            <div style={small}>bc250.driver=stock is on the kernel command line: the PS5 driver is never loaded.</div>
          </PanelSectionRow>
        )}
      </PanelSection>

      {!s.installed ? (
        <PanelSection title="Step 1 · Setup">
          <PanelSectionRow>
            <div style={small}>
              {s.stockDriverInstalled
                ? "Installs a small boot guard in /etc. It never changes /usr, the initramfs, GRUB or the installed driver: until you pick the PS5 driver, every boot stays exactly as it is now."
                : "The bc250 toolkit's patched amdgpu is not installed for this kernel. Install it with the toolkit first."}
            </div>
          </PanelSectionRow>
          <PanelSectionRow>
            <ButtonItem layout="below" disabled={busy || !s.stockDriverInstalled} onClick={() => run(installGuard, "Boot guard installed")}>
              Install boot guard
            </ButtonItem>
          </PanelSectionRow>
        </PanelSection>
      ) : (
        <>
          {!s.module.ready && buildSection}

          <PanelSection title={s.module.ready ? "Switch driver" : "Step 3 · Switch driver"}>
            <PanelSectionRow>
              <ButtonItem
                layout="below"
                disabled={switchDisabled || !s.module.ready || s.nextBoot === "ps5-once"}
                description={
                  s.module.ready
                    ? s.nextBoot === "ps5-once"
                      ? "Selected: reboot to try the PS5 driver. The boot after it is stock again."
                      : "Recommended for testing: the boot after it is stock again, whatever happens."
                    : "Get the PS5 driver first (Step 2 above)."
                }
                onClick={() =>
                  confirm(
                    "PS5 driver for the next boot only",
                    "The next boot loads the PS5 driver. The one after it uses the stock driver again automatically. If the screen stays black or the system hangs, hold the power button to turn it off and on: it starts with the stock driver.",
                    "Use for next boot",
                    () => run(() => setMode("ps5-once"), "Next boot: PS5 driver (once)"),
                  )
                }
              >
                PS5 driver: next boot only
              </ButtonItem>
            </PanelSectionRow>
            <PanelSectionRow>
              <ButtonItem
                layout="below"
                disabled={switchDisabled || !s.module.persistentAllowed || s.nextBoot === "ps5"}
                description={
                  s.module.persistentAllowed
                    ? "Every boot uses the PS5 driver. A session that does not end with a clean shutdown falls back to stock."
                    : "Unlocked after one successful 'next boot only' test of this driver and options."
                }
                onClick={() =>
                  confirm(
                    "PS5 driver on every boot",
                    "Every boot will use the PS5 driver. If a session ever ends without a clean shutdown (hang, power cut), the next boot uses the stock driver and this mode is switched off.",
                    "Use on every boot",
                    () => run(() => setMode("ps5"), "PS5 driver on every boot"),
                  )
                }
              >
                PS5 driver: every boot
              </ButtonItem>
            </PanelSectionRow>
            <PanelSectionRow>
              <ButtonItem
                layout="below"
                disabled={switchDisabled || s.nextBoot === "steamos"}
                onClick={() => run(() => setMode("steamos"), "Next boot: SteamOS driver")}
              >
                SteamOS driver (stock)
              </ButtonItem>
            </PanelSectionRow>
            <PanelSectionRow>
              <ButtonItem
                layout="below"
                disabled={busy || s.build.running}
                onClick={() =>
                  confirm("Reboot now?", `Next boot: ${NEXT_BOOT[s.nextBoot]}. Save your work first.`, "Reboot", () =>
                    run(reboot, "Rebooting"),
                  )
                }
              >
                Reboot now
              </ButtonItem>
            </PanelSectionRow>
          </PanelSection>

          {s.module.ready && buildSection}

          <PanelSection title="PS5 driver options">
            <PanelSectionRow>
              <div style={small}>Applied on the next PS5-driver boot. Changing one requires a new 'next boot only' test.</div>
            </PanelSectionRow>
            {s.options.map((o) => (
              <PanelSectionRow key={o.key}>
                <DropdownItem
                  label={o.label}
                  description={o.value === o.recommended ? undefined : "Not the recommended value"}
                  disabled={busy}
                  rgOptions={o.choices.map((c) => ({
                    data: c.value,
                    label: c.value === o.recommended ? `${c.label} ★` : c.label,
                  }))}
                  selectedOption={o.value}
                  onChange={(opt) => {
                    if (opt.data !== o.value) run(() => setOption(o.key, String(opt.data)), `${o.label} changed`);
                  }}
                />
              </PanelSectionRow>
            ))}
            <PanelSectionRow>
              <ButtonItem layout="below" disabled={busy} onClick={() => run(resetOptions, "Options reset")}>
                Reset to recommended
              </ButtonItem>
            </PanelSectionRow>
          </PanelSection>

          <PanelSection title="Log">
            <PanelSectionRow>
              <div style={small}>{s.log.length ? s.log.join("\n") : "Nothing yet."}</div>
            </PanelSectionRow>
            <PanelSectionRow>
              <ButtonItem
                layout="below"
                disabled={busy || s.build.running}
                description="Removes the boot guard and the PS5 driver from /etc. The stock driver is used from the next boot."
                onClick={() =>
                  confirm(
                    "Uninstall?",
                    "Removes the boot guard, the PS5 driver and its settings. The stock driver is used from the next boot.",
                    "Uninstall",
                    () => run(uninstall, "Uninstalled"),
                    true,
                  )
                }
              >
                Uninstall
              </ButtonItem>
            </PanelSectionRow>
          </PanelSection>
        </>
      )}
    </>
  );
}

export default definePlugin(() => ({
  name: "BC-250 GPU Driver",
  titleView: <div className={staticClasses.Title}>BC-250 GPU Driver</div>,
  content: <Content />,
  icon: <BsGpuCard />,
}));
