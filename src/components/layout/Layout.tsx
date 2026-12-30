import { useEffect, useState } from "react";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import { Sidebar } from "./Sidebar";
import { QuickEntryModal } from "../QuickEntryModal";
import { CurrentBalanceModal } from "../CurrentBalanceModal";
import { GoToPalette, ShortcutsHelpModal } from "../GoToPalette";
import { useStore } from "@/store";
import { AnimatePresence, motion } from "framer-motion";
import { OfflineIndicator } from "@/licensing";
import { isShortcutsEnabled } from "@/lib/shortcuts";

export function Layout() {
  const isQuickIncomeOpen = useStore(s => s.isQuickIncomeOpen);
  const isQuickExpenseOpen = useStore(s => s.isQuickExpenseOpen);
  const isBalanceModalOpen = useStore(s => s.isBalanceModalOpen);
  const setQuickIncomeOpen = useStore(s => s.setQuickIncomeOpen);
  const setQuickExpenseOpen = useStore(s => s.setQuickExpenseOpen);
  const setBalanceModalOpen = useStore(s => s.setBalanceModalOpen);
  const location = useLocation();
  const navigate = useNavigate();

  const [goToOpen, setGoToOpen] = useState(false);
  const [shortcutsHelpOpen, setShortcutsHelpOpen] = useState(false);

  useEffect(() => {
    const onOpenGoTo = () => setGoToOpen(true);
    const onOpenHelp = () => setShortcutsHelpOpen(true);
    window.addEventListener("erp-open-goto", onOpenGoTo);
    window.addEventListener("erp-open-shortcuts-help", onOpenHelp);
    return () => {
      window.removeEventListener("erp-open-goto", onOpenGoTo);
      window.removeEventListener("erp-open-shortcuts-help", onOpenHelp);
    };
  }, []);

  useEffect(() => {
    const submitActiveForm = () => {
      const dialog = document.querySelector('[role="dialog"]');
      const scope = dialog || document.querySelector("main");
      if (!scope) return false;
      const form = scope.querySelector("form") as HTMLFormElement | null;
      if (form) {
        form.requestSubmit();
        return true;
      }
      const submitBtn = scope.querySelector('button[type="submit"]') as HTMLButtonElement | null;
      if (submitBtn && !submitBtn.disabled) {
        submitBtn.click();
        return true;
      }
      return false;
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (!isShortcutsEnabled()) return;

      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toUpperCase() || "";
      const isTyping = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || !!target?.isContentEditable;
      const key = e.key.toLowerCase();

      // Function keys (TallyPrime standard)
      if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        switch (e.key) {
          case "F1":
            e.preventDefault();
            setShortcutsHelpOpen(v => !v);
            return;
          case "F2": {
            e.preventDefault();
            const scope = document.querySelector('[role="dialog"]') || document.querySelector("main");
            const dateInput = scope?.querySelector('input[type="date"]') as HTMLInputElement | null;
            if (dateInput) {
              dateInput.focus();
              try {
                (dateInput as unknown as { showPicker?: () => void }).showPicker?.();
              } catch {
                // ignore browsers that restrict showPicker
              }
            }
            return;
          }
          case "F4":
            e.preventDefault();
            navigate("/banking");
            return;
          case "F5":
            e.preventDefault();
            navigate("/vouchers/payment");
            return;
          case "F6":
            e.preventDefault();
            navigate("/vouchers/receipt");
            return;
          case "F7":
            e.preventDefault();
            navigate("/journal");
            return;
          case "F8":
            e.preventDefault();
            navigate("/vouchers/sales");
            return;
          case "F9":
            e.preventDefault();
            navigate("/vouchers/purchase");
            return;
          case "F10":
            e.preventDefault();
            navigate("/vouchers/expense");
            return;
          case "Escape":
            if (goToOpen) {
              e.preventDefault();
              setGoToOpen(false);
              return;
            }
            if (shortcutsHelpOpen) {
              e.preventDefault();
              setShortcutsHelpOpen(false);
              return;
            }
            if (!document.querySelector('[role="dialog"]') && !isTyping && location.pathname !== "/") {
              e.preventDefault();
              navigate(-1);
            }
            return;
        }
      }

      // Alt + Key shortcuts
      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        switch (key) {
          case "g":
            e.preventDefault();
            setGoToOpen(v => !v);
            return;
          case "i":
            e.preventDefault();
            setQuickIncomeOpen(true);
            return;
          case "e":
            e.preventDefault();
            setQuickExpenseOpen(true);
            return;
          case "b":
            e.preventDefault();
            setBalanceModalOpen(true);
            return;
          case "d":
            e.preventDefault();
            navigate("/");
            return;
          case "t":
            e.preventDefault();
            navigate("/transactions");
            return;
          case "p":
            e.preventDefault();
            navigate("/inventory/products");
            return;
          case "m":
            e.preventDefault();
            navigate("/masters");
            return;
          case "r":
            e.preventDefault();
            navigate("/reports");
            return;
          case "s":
            e.preventDefault();
            navigate("/settings");
            return;
          case "c": {
            e.preventDefault();
            const main = document.querySelector("main");
            if (!main) return;
            const explicit = main.querySelector("[data-shortcut-create]") as HTMLButtonElement | null;
            if (explicit && !explicit.disabled) {
              explicit.click();
              return;
            }
            const buttons = Array.from(main.querySelectorAll("button")) as HTMLButtonElement[];
            const createBtn = buttons.find(btn => {
              if (btn.disabled) return false;
              const txt = (btn.textContent || "").toLowerCase();
              return /\b(new|add|create|record|post|issue)\b/.test(txt);
            });
            createBtn?.click();
            return;
          }
        }
      }

      // Ctrl+S (always save active form) & Ctrl+A (TallyPrime Accept when not editing text)
      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        if (key === "s") {
          if (submitActiveForm()) {
            e.preventDefault();
          }
          return;
        }
        if (key === "a" && !isTyping) {
          if (submitActiveForm()) {
            e.preventDefault();
          }
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    navigate,
    location.pathname,
    goToOpen,
    shortcutsHelpOpen,
    setQuickIncomeOpen,
    setQuickExpenseOpen,
    setBalanceModalOpen,
  ]);

  return (
    <div className="flex h-screen w-full bg-background font-sans">
      <Sidebar />
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        <OfflineIndicator />
        <main className="flex-1 overflow-y-auto overflow-x-hidden min-h-0">
          <AnimatePresence mode="wait">
            <motion.div
              key={location.pathname}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.12, ease: "easeInOut" }}
              className="min-h-full p-6 sm:p-8 pb-16 w-full"
            >
              <Outlet />
            </motion.div>
          </AnimatePresence>
        </main>
      </div>
      
      <QuickEntryModal 
        type="IN" 
        isOpen={isQuickIncomeOpen} 
        onClose={() => setQuickIncomeOpen(false)} 
      />
      
      <QuickEntryModal 
        type="OUT" 
        isOpen={isQuickExpenseOpen} 
        onClose={() => setQuickExpenseOpen(false)} 
      />

      <CurrentBalanceModal
        isOpen={isBalanceModalOpen}
        onClose={() => setBalanceModalOpen(false)}
      />

      <GoToPalette
        open={goToOpen}
        onOpenChange={setGoToOpen}
      />

      <ShortcutsHelpModal
        open={shortcutsHelpOpen}
        onOpenChange={setShortcutsHelpOpen}
      />
    </div>
  );
}
