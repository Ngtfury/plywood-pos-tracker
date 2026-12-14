import React from "react";
import novixLogo from "@/assets/novix-cloud-logo.png";
import { IosSpinner } from "@/components/ui/IosSpinner";

interface StartupSplashScreenProps {
  statusMessage: string;
  subMessage?: string;
  footerAction?: React.ReactNode;
}

/**
 * TallyPrime / Office / Filmora style fixed rectangular startup splash screen.
 * Displays the Novix Cloud transparent logo in the square emblem and live loading
 * progress messages in the bottom-left corner.
 */
export function StartupSplashScreen({
  statusMessage,
  subMessage = "Enterprise POS, Accounting & Inventory Cloud Suite",
  footerAction,
}: StartupSplashScreenProps) {
  return (
    <div className="min-h-screen w-full bg-zinc-950 flex items-center justify-center p-4 select-none relative overflow-hidden">
      {/* Subtle ambient glow behind the fixed splash rectangle */}
      <div className="absolute w-[580px] h-[360px] rounded-full bg-cyan-500/10 blur-[110px] pointer-events-none" />

      {/* Fixed Rectangular Splash Window */}
      <div className="relative z-10 w-[560px] max-w-[95vw] h-[330px] rounded-xl border border-zinc-800/90 bg-gradient-to-br from-slate-900 via-zinc-950 to-slate-950 shadow-[0_25px_70px_-15px_rgba(0,0,0,0.85)] flex flex-col justify-between overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        {/* Top Header Strip */}
        <div className="flex items-center justify-between px-6 pt-5">
          <span className="text-[10px] font-semibold uppercase tracking-[0.22em] text-cyan-400/90">
            Novix Cloud • ERP &amp; POS
          </span>
          <span className="text-[10px] font-mono text-zinc-500">
            v0.1.0 • Production
          </span>
        </div>

        {/* Center Identity Area with Logo inside Rounded Square */}
        <div className="px-8 flex items-center gap-6">
          <div className="w-28 h-28 shrink-0 rounded-2xl bg-white p-2.5 shadow-xl shadow-cyan-950/50 ring-1 ring-white/25 flex items-center justify-center">
            <img
              src={novixLogo}
              alt="Novix Cloud"
              className="w-full h-full object-contain"
            />
          </div>

          <div className="min-w-0">
            <h1 className="text-3xl font-extrabold tracking-tight text-white">
              Novix Cloud
            </h1>
            <p className="text-xs text-zinc-400 mt-1.5 leading-relaxed">
              {subMessage}
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[10px] text-zinc-500 font-medium">
              <span className="px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-zinc-300">
                GST Billing
              </span>
              <span className="px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-zinc-300">
                Cloud Ledger
              </span>
              <span className="px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-zinc-300">
                Inventory &amp; BRS
              </span>
            </div>
          </div>
        </div>

        {/* Bottom-Left Live Loading Status Bar */}
        <div className="bg-zinc-950/90 border-t border-zinc-800/80 px-5 py-3 flex items-center justify-between gap-3 relative">
          <div className="flex items-center gap-2.5 min-w-0">
            <IosSpinner size="sm" className="text-cyan-400 shrink-0" />
            <span className="text-xs font-medium text-zinc-300 truncate">
              {statusMessage}
            </span>
          </div>

          {footerAction && (
            <div className="shrink-0">
              {footerAction}
            </div>
          )}

          {/* Animated bottom loading strip */}
          <div className="absolute bottom-0 left-0 right-0 h-[2px] bg-zinc-900 overflow-hidden">
            <div className="h-full w-1/2 bg-gradient-to-r from-cyan-500 via-blue-500 to-indigo-500 animate-pulse" />
          </div>
        </div>
      </div>
    </div>
  );
}
