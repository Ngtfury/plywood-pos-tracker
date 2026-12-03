import React, { useState, useEffect, useMemo, useRef } from "react";
import { useNavigate } from "react-router-dom";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Search, Keyboard, ArrowRight } from "lucide-react";
import { GO_TO_DESTINATIONS, SHORTCUTS_REGISTRY, GoToDestination } from "@/lib/shortcuts";
import { useStore } from "@/store";

interface GoToPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function GoToPalette({ open, onOpenChange }: GoToPaletteProps) {
  const navigate = useNavigate();
  const setQuickIncomeOpen = useStore((s) => s.setQuickIncomeOpen);
  const setQuickExpenseOpen = useStore((s) => s.setQuickExpenseOpen);
  const setBalanceModalOpen = useStore((s) => s.setBalanceModalOpen);

  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return GO_TO_DESTINATIONS;
    return GO_TO_DESTINATIONS.filter(
      (d) =>
        d.title.toLowerCase().includes(q) ||
        d.subtitle.toLowerCase().includes(q) ||
        d.keywords.toLowerCase().includes(q) ||
        (d.shortcut || "").toLowerCase().includes(q)
    );
  }, [query]);

  useEffect(() => {
    if (open) {
      setQuery("");
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [open]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  const handleSelect = (dest: GoToDestination) => {
    onOpenChange(false);
    if (dest.action === "quick_income") {
      setQuickIncomeOpen(true);
    } else if (dest.action === "quick_expense") {
      setQuickExpenseOpen(true);
    } else if (dest.action === "balance_modal") {
      setBalanceModalOpen(true);
    } else if (dest.path) {
      navigate(dest.path);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => Math.min(filtered.length - 1, prev + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) => Math.max(0, prev - 1));
    } else if (e.key === "Enter" && filtered[activeIndex]) {
      e.preventDefault();
      handleSelect(filtered[activeIndex]);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[540px] p-0 overflow-hidden bg-zinc-900/95 border-zinc-800 backdrop-blur-xl">
        <div className="flex items-center gap-2.5 border-b border-zinc-800 px-4 py-3">
          <Search className="h-4 w-4 text-emerald-400 shrink-0" />
          <Input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Go To (Alt+G): Type voucher, report, master, or shortcut..."
            className="border-0 bg-transparent p-0 h-auto text-sm focus-visible:ring-0 focus-visible:ring-offset-0"
          />
          <Badge variant="outline" className="text-[10px] font-mono border-zinc-700 text-zinc-400 shrink-0">
            ESC
          </Badge>
        </div>

        <div className="max-h-[360px] overflow-y-auto p-2 space-y-1">
          {filtered.length === 0 ? (
            <div className="py-8 text-center text-xs text-muted-foreground">
              No matching destination for "{query}"
            </div>
          ) : (
            filtered.map((dest, idx) => (
              <button
                key={dest.id}
                type="button"
                onClick={() => handleSelect(dest)}
                onMouseEnter={() => setActiveIndex(idx)}
                className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-left transition-colors cursor-pointer ${
                  idx === activeIndex
                    ? "bg-emerald-600/20 border border-emerald-500/40 text-white"
                    : "border border-transparent hover:bg-zinc-800/60 text-zinc-300"
                }`}
              >
                <div className="min-w-0 pr-3">
                  <div className="text-xs font-semibold truncate">{dest.title}</div>
                  <div className="text-[11px] text-zinc-400 truncate">{dest.subtitle}</div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {dest.shortcut && (
                    <Badge variant="outline" className="font-mono text-[10px] border-zinc-700 text-emerald-400 bg-zinc-950/60">
                      {dest.shortcut}
                    </Badge>
                  )}
                  <ArrowRight className="h-3.5 w-3.5 text-zinc-500" />
                </div>
              </button>
            ))
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

interface ShortcutsHelpModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function ShortcutsHelpModal({ open, onOpenChange }: ShortcutsHelpModalProps) {
  const categories = ["Vouchers", "Actions", "Navigation"] as const;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[680px] max-h-[85vh] overflow-y-auto bg-zinc-900/95 border-zinc-800">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <Keyboard className="h-5 w-5 text-emerald-400" />
            <span>TallyPrime Keyboard Shortcuts Reference</span>
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {categories.map((cat) => (
            <div key={cat} className="space-y-2">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-emerald-400 border-b border-zinc-800 pb-1">
                {cat}
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {SHORTCUTS_REGISTRY.filter((s) => s.category === cat).map((s) => (
                  <div
                    key={s.keys}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-zinc-800/80 bg-zinc-950/60 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-zinc-100">{s.label}</div>
                      <div className="text-[11px] text-zinc-400 truncate">{s.description}</div>
                    </div>
                    <Badge variant="outline" className="font-mono text-[10px] border-emerald-500/40 text-emerald-400 bg-emerald-500/10 shrink-0">
                      {s.keys}
                    </Badge>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
