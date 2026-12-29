"use client";

import { Smartphone } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";

export type InstallState = "hidden" | "can-install" | "ios" | "installed";

/** Which message to show. Pure, so the rules are easy to test. */
export function installState(i: { standalone: boolean; isIos: boolean; hasPrompt: boolean }): InstallState {
  if (i.standalone) return "installed";
  if (i.hasPrompt) return "can-install";
  if (i.isIos) return "ios";
  return "hidden";
}

interface PromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

/** The card's look for each state. Shown only when installing is actually possible; never pops up on its own. */
export function InstallCard({ state, onInstall }: { state: InstallState; onInstall?: () => void }) {
  if (state === "hidden") return null;
  return (
    <section aria-labelledby="install-h" className="mt-6 min-w-0 rounded-lg border border-border bg-surface p-4 shadow-sm">
      <div className="min-w-0">
        <div className="min-w-0">
          <h2 id="install-h" className="flex items-center gap-2 text-sm font-bold">
            <Smartphone className="size-4 text-indigo" aria-hidden /> Use QuoteCraft like an app
          </h2>
          {state === "installed" && <p className="mt-1 text-sm text-ink-2">QuoteCraft is installed on this device and opens full screen.</p>}
          {state === "can-install" && (
            <>
              <p className="mt-1 text-sm text-ink-2">
                Add QuoteCraft to your home screen or desktop. It opens full screen and starts faster. It still needs an internet connection to show and save your documents.
              </p>
              <Button className="mt-3" onClick={onInstall}>Install app</Button>
            </>
          )}
          {state === "ios" && (
            <p className="mt-1 text-sm text-ink-2">
              On iPhone or iPad: tap the Share button in Safari, then choose <strong className="text-ink">Add to Home Screen</strong>. It opens full screen. It still needs an internet connection to show and save your documents.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}

/** Settings card: reads the browser's install state after the page opens (so the server and first paint agree). */
export function InstallApp() {
  const [state, setState] = useState<InstallState>("hidden");

  useEffect(() => {
    let deferred: PromptEvent | null = null;
    const standalone = () =>
      window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
    const ua = navigator.userAgent;
    const isIos = /iPad|iPhone|iPod/.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua); // Safari: the only iPhone browser whose Share menu we describe
    const refresh = () => setState(installState({ standalone: standalone(), isIos, hasPrompt: deferred !== null }));
    const onPrompt = (e: Event) => {
      e.preventDefault(); // we show our own button instead of the browser's mini-bar
      deferred = e as PromptEvent;
      (window as Window & { __qcInstall?: PromptEvent }).__qcInstall = deferred;
      refresh();
    };
    const onInstalled = () => {
      deferred = null;
      refresh();
    };
    deferred = (window as Window & { __qcInstall?: PromptEvent }).__qcInstall ?? null;
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    refresh();
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  async function install() {
    const e = (window as Window & { __qcInstall?: PromptEvent }).__qcInstall;
    if (!e) return;
    await e.prompt();
    await e.userChoice.catch(() => undefined);
    (window as Window & { __qcInstall?: PromptEvent }).__qcInstall = undefined;
    setState("hidden");
  }

  return <InstallCard state={state} onInstall={install} />;
}
