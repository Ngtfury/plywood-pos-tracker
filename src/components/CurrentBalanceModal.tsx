// =========================================================================
// PLYWOOD POS & ERP - CASH IN HAND & BANK BALANCE MANAGEMENT MODAL
// src/components/CurrentBalanceModal.tsx
// Separates Cash-in-Hand (physical cash) from per-Bank Account balances,
// allowing viewing, setting, adding, and updating both independently.
// =========================================================================

import React, { useState, useEffect, useMemo } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Wallet,
  Building2,
  Landmark,
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  AlertCircle,
  History,
  Pencil,
  Trash2,
} from "lucide-react";
import { getErpSettings, saveErpSetting } from "@/lib/db/inventory";
import { useStore } from "@/store";
import {
  Transaction,
  getCompanyLiveCashBalance,
  setCompanyDesiredCurrentBalance,
  addFundsToCompanyBalance,
} from "@/lib/db/queries";
import {
  getBusinessEntities,
  getBankAccounts,
  getBankAccountBalanceBreakdown,
  setBankAccountDesiredCurrentBalance,
  addFundsToBankAccountBalance,
} from "@/lib/db/accounting";
import type { BusinessEntity, BankAccount } from "@/lib/db/erp";
import { IosSpinner } from "@/components/ui/IosSpinner";

interface BalanceLogEntry {
  id: string;
  timestamp: string;
  scope: "CASH" | "BANK";
  targetId?: string;
  targetName: string;
  action: "SET" | "ADD";
  amount: number;
  previousBalance: number;
  newBalance: number;
  note?: string;
  sourceBankId?: string;
  sourceBankLabel?: string;
}

function formatBankIdentifier(bank?: BankAccount | null): string {
  if (!bank) return "";
  const parts = [`${bank.bank_name} • A/c: ${bank.account_no}`];
  if (bank.branch_name) parts.push(`(${bank.branch_name})`);
  return parts.join(" ");
}


interface CurrentBalanceModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function CurrentBalanceModal({ isOpen, onClose }: CurrentBalanceModalProps) {
  const selectedEntityId = useStore((s) => s.selectedBusinessEntityId);
  const setSelectedEntityId = useStore((s) => s.setSelectedBusinessEntityId);
  const triggerRefresh = useStore((s) => s.triggerRefresh);
  const refreshTrigger = useStore((s) => s.refreshTrigger);

  const [balanceScope, setBalanceScope] = useState<"CASH" | "BANK">("CASH");

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [entities, setEntities] = useState<BusinessEntity[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [cashVouchers, setCashVouchers] = useState<any[]>([]);
  const [cashSalaries, setCashSalaries] = useState<any[]>([]);
  const [cashStats, setCashStats] = useState({ currentBalance: 0, totalCashIn: 0, totalCashOut: 0 });
  const [targetEntityId, setTargetEntityId] = useState<string>("");

  // Bank accounts state
  const [bankAccounts, setBankAccounts] = useState<BankAccount[]>([]);
  const [targetBankId, setTargetBankId] = useState<string>("");
  const [bankBreakdown, setBankBreakdown] = useState({
    openingBalance: 0,
    bankInflow: 0,
    bankOutflow: 0,
    currentBalance: 0,
  });

  // Action Mode: "SET_CURRENT" | "ADD_FUNDS"
  const [mode, setMode] = useState<"SET_CURRENT" | "ADD_FUNDS">("SET_CURRENT");
  const [amountInput, setAmountInput] = useState<string>("");
  const [entryDateInput, setEntryDateInput] = useState<string>(() => new Date().toISOString().split("T")[0]);
  const [noteInput, setNoteInput] = useState<string>("");
  const [sourceBankId, setSourceBankId] = useState<string>("NONE");
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [balanceLogs, setBalanceLogs] = useState<BalanceLogEntry[]>([]);
  const [showLogs, setShowLogs] = useState<boolean>(false);

  // Editable log state
  const [editingLogId, setEditingLogId] = useState<string | null>(null);
  const [editLogDate, setEditLogDate] = useState<string>("");
  const [editLogAction, setEditLogAction] = useState<"SET" | "ADD">("ADD");
  const [editLogAmount, setEditLogAmount] = useState<string>("");
  const [editLogNote, setEditLogNote] = useState<string>("");
  const [editLogSourceBankId, setEditLogSourceBankId] = useState<string>("NONE");
  const [logActionSaving, setLogActionSaving] = useState<boolean>(false);

  useEffect(() => {
    if (isOpen) {
      setTargetEntityId(selectedEntityId || "");
      setAmountInput("");
      setEntryDateInput(new Date().toISOString().split("T")[0]);
      setNoteInput("");
      setSourceBankId("NONE");
      setEditingLogId(null);
      setFeedback(null);
    }
  }, [isOpen, selectedEntityId]);

  // Load companies, live cash stats, and bank accounts
  useEffect(() => {
    if (!isOpen) return;
    setLoading(true);

    Promise.all([
      getBusinessEntities(),
      getCompanyLiveCashBalance(targetEntityId || null),
      getBankAccounts(targetEntityId || undefined),
      getErpSettings(),
    ])
      .then(([entList, liveCash, bList, settings]) => {
        try {
          const parsedLogs = settings.balance_adjustment_logs ? JSON.parse(settings.balance_adjustment_logs) : [];
          if (Array.isArray(parsedLogs)) setBalanceLogs(parsedLogs);
        } catch {
          setBalanceLogs([]);
        }
        const activeEnts = entList.filter((e) => e.is_active !== false);
        setEntities(activeEnts);
        if (!targetEntityId && activeEnts.length > 0) {
          setTargetEntityId(activeEnts[0].id);
          setSelectedEntityId(activeEnts[0].id);
        }
        setTransactions(liveCash.transactions);
        setCashVouchers(liveCash.vouchers);
        setCashSalaries(liveCash.salaryRecords);
        setCashStats({
          currentBalance: liveCash.currentBalance,
          totalCashIn: liveCash.totalCashIn,
          totalCashOut: liveCash.totalCashOut,
        });
        setBankAccounts(bList);
        if (bList.length > 0 && (!targetBankId || !bList.some((b) => b.id === targetBankId))) {
          setTargetBankId(bList[0].id);
        }
      })
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [isOpen, targetEntityId, refreshTrigger]);

  // Load selected bank account breakdown
  useEffect(() => {
    if (!isOpen || !targetBankId) return;
    getBankAccountBalanceBreakdown(targetBankId)
      .then(setBankBreakdown)
      .catch(console.error);
  }, [isOpen, targetBankId, refreshTrigger]);

  const balanceStats = cashStats;

  const activeCompanyName = useMemo(() => {
    return entities.find((e) => e.id === targetEntityId)?.name || "Selected Company";
  }, [entities, targetEntityId]);

  const activeBank = useMemo(
    () => bankAccounts.find((b) => b.id === targetBankId) || null,
    [bankAccounts, targetBankId]
  );

  const handleEntityChange = async (val: string) => {
    setTargetEntityId(val);
    setAmountInput("");
    setFeedback(null);
    if (val) {
      setSelectedEntityId(val);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const val = parseFloat(amountInput);
    if (isNaN(val)) {
      setFeedback({ type: "error", text: "Please enter a valid numeric amount." });
      return;
    }

    setSaving(true);
    setFeedback(null);

    try {
      let logEntry: BalanceLogEntry | null = null;
      const logTimestamp = entryDateInput
        ? `${entryDateInput}T${new Date().toISOString().slice(11)}`
        : new Date().toISOString();
      const cleanNote = noteInput.trim() || undefined;
      if (balanceScope === "CASH") {
        const compId = targetEntityId || null;
        const prevBal = cashStats.currentBalance;
        const chosenSourceBank =
          sourceBankId && sourceBankId !== "NONE"
            ? bankAccounts.find((b) => b.id === sourceBankId) || null
            : null;
        const sourceLabel = chosenSourceBank ? formatBankIdentifier(chosenSourceBank) : undefined;
        if (mode === "SET_CURRENT") {
          await setCompanyDesiredCurrentBalance(val, transactions, compId, cashVouchers, cashSalaries);
          setFeedback({
            type: "success",
            text: `Cash in Hand for ${activeCompanyName} updated to ₹${val.toLocaleString()}!`,
          });
          logEntry = {
            id: `blog_${Date.now()}`,
            timestamp: logTimestamp,
            scope: "CASH",
            targetId: compId || undefined,
            targetName: activeCompanyName,
            action: "SET",
            amount: val,
            previousBalance: prevBal,
            newBalance: val,
            note: cleanNote,
            sourceBankId: chosenSourceBank?.id,
            sourceBankLabel: sourceLabel,
          };
        } else {
          if (val <= 0) {
            setFeedback({ type: "error", text: "Amount to add must be greater than zero." });
            setSaving(false);
            return;
          }
          await addFundsToCompanyBalance(val, compId);
          setFeedback({
            type: "success",
            text: `Added ₹${val.toLocaleString()} to Cash in Hand (${activeCompanyName})${sourceLabel ? ` — Bank used: ${sourceLabel}` : ""}!`,
          });
          logEntry = {
            id: `blog_${Date.now()}`,
            timestamp: logTimestamp,
            scope: "CASH",
            targetId: compId || undefined,
            targetName: activeCompanyName,
            action: "ADD",
            amount: val,
            previousBalance: prevBal,
            newBalance: Math.round((prevBal + val) * 100) / 100,
            note: cleanNote,
            sourceBankId: chosenSourceBank?.id,
            sourceBankLabel: sourceLabel,
          };
        }
        const refreshed = await getCompanyLiveCashBalance(compId);
        setCashStats({
          currentBalance: refreshed.currentBalance,
          totalCashIn: refreshed.totalCashIn,
          totalCashOut: refreshed.totalCashOut,
        });
      } else {
        if (!targetBankId || !activeBank) {
          setFeedback({ type: "error", text: "Please select a bank account first." });
          setSaving(false);
          return;
        }
        const prevBal = bankBreakdown.currentBalance;
        if (mode === "SET_CURRENT") {
          const updated = await setBankAccountDesiredCurrentBalance(targetBankId, val);
          setFeedback({
            type: "success",
            text: `${activeBank.bank_name} balance set to ₹${updated.toLocaleString()}!`,
          });
          logEntry = {
            id: `blog_${Date.now()}`,
            timestamp: logTimestamp,
            scope: "BANK",
            targetId: targetBankId,
            targetName: `${activeBank.bank_name} (${activeBank.account_no})`,
            action: "SET",
            amount: val,
            previousBalance: prevBal,
            newBalance: updated,
            note: cleanNote,
          };
        } else {
          if (val <= 0) {
            setFeedback({ type: "error", text: "Amount to add must be greater than zero." });
            setSaving(false);
            return;
          }
          const updated = await addFundsToBankAccountBalance(targetBankId, val);
          setFeedback({
            type: "success",
            text: `Added ₹${val.toLocaleString()} to ${activeBank.bank_name} (New Bal: ₹${updated.toLocaleString()})!`,
          });
          logEntry = {
            id: `blog_${Date.now()}`,
            timestamp: logTimestamp,
            scope: "BANK",
            targetId: targetBankId,
            targetName: `${activeBank.bank_name} (${activeBank.account_no})`,
            action: "ADD",
            amount: val,
            previousBalance: prevBal,
            newBalance: updated,
            note: cleanNote,
          };
        }
        setBankBreakdown(await getBankAccountBalanceBreakdown(targetBankId));
      }

      if (logEntry) {
        const nextLogs = [logEntry, ...balanceLogs].slice(0, 100);
        setBalanceLogs(nextLogs);
        try {
          await saveErpSetting("balance_adjustment_logs", JSON.stringify(nextLogs));
        } catch (logErr) {
          console.warn("Could not persist balance adjustment log:", logErr);
        }
      }

      triggerRefresh();
      setAmountInput("");
      setNoteInput("");
      setSourceBankId("NONE");
      setTimeout(() => {
        onClose();
      }, 900);
    } catch (err: any) {
      setFeedback({ type: "error", text: err.message || "Failed to update balance." });
    } finally {
      setSaving(false);
    }
  };

  const refreshActiveBalances = async (scope: "CASH" | "BANK", targetId?: string) => {
    if (scope === "CASH") {
      const compId = targetId || targetEntityId || null;
      const refreshed = await getCompanyLiveCashBalance(compId);
      setCashStats({
        currentBalance: refreshed.currentBalance,
        totalCashIn: refreshed.totalCashIn,
        totalCashOut: refreshed.totalCashOut,
      });
    } else if (targetId || targetBankId) {
      setBankBreakdown(await getBankAccountBalanceBreakdown(targetId || targetBankId));
    }
    triggerRefresh();
  };

  const handleStartEditLog = (log: BalanceLogEntry) => {
    setEditingLogId(log.id);
    setEditLogDate(log.timestamp ? log.timestamp.slice(0, 10) : new Date().toISOString().split("T")[0]);
    setEditLogAction(log.action);
    setEditLogAmount(String(log.amount));
    setEditLogNote(log.note || "");
    setEditLogSourceBankId(log.sourceBankId || "NONE");
  };

  const handleSaveEditLog = async (orig: BalanceLogEntry) => {
    const newAmt = parseFloat(editLogAmount);
    if (isNaN(newAmt)) {
      setFeedback({ type: "error", text: "Please enter a valid numeric amount for the log entry." });
      return;
    }
    setLogActionSaving(true);
    setFeedback(null);
    try {
      const resolvedTargetId =
        orig.targetId ||
        (orig.scope === "CASH"
          ? entities.find((e) => e.name === orig.targetName)?.id || targetEntityId || undefined
          : bankAccounts.find((b) => `${b.bank_name} (${b.account_no})` === orig.targetName)?.id || targetBankId || undefined);

      let updatedNewBal = orig.newBalance;
      if (orig.action === "ADD" && editLogAction === "ADD") {
        const delta = Math.round((newAmt - orig.amount) * 100) / 100;
        if (delta !== 0) {
          if (orig.scope === "CASH") {
            await addFundsToCompanyBalance(delta, resolvedTargetId || null);
          } else if (resolvedTargetId) {
            await addFundsToBankAccountBalance(resolvedTargetId, delta);
          }
          updatedNewBal = Math.round((orig.newBalance + delta) * 100) / 100;
        }
      } else if (editLogAction === "SET") {
        if (orig.scope === "CASH") {
          const liveCash = await getCompanyLiveCashBalance(resolvedTargetId || null);
          await setCompanyDesiredCurrentBalance(newAmt, liveCash.transactions, resolvedTargetId || null, liveCash.vouchers, liveCash.salaryRecords);
          updatedNewBal = newAmt;
        } else if (resolvedTargetId) {
          updatedNewBal = await setBankAccountDesiredCurrentBalance(resolvedTargetId, newAmt);
        }
      } else if (orig.action === "SET" && editLogAction === "ADD") {
        if (orig.scope === "CASH") {
          await addFundsToCompanyBalance(newAmt, resolvedTargetId || null);
        } else if (resolvedTargetId) {
          await addFundsToBankAccountBalance(resolvedTargetId, newAmt);
        }
        updatedNewBal = Math.round((orig.previousBalance + newAmt) * 100) / 100;
      }

      const editedSourceBank =
        orig.scope === "CASH" && editLogSourceBankId && editLogSourceBankId !== "NONE"
          ? bankAccounts.find((b) => b.id === editLogSourceBankId) || null
          : null;

      const nextLogs = balanceLogs.map((l) =>
        l.id === orig.id
          ? {
              ...l,
              targetId: resolvedTargetId,
              timestamp: `${editLogDate || orig.timestamp.slice(0, 10)}T${orig.timestamp.slice(11) || "12:00:00.000Z"}`,
              action: editLogAction,
              amount: newAmt,
              newBalance: updatedNewBal,
              note: editLogNote.trim() || undefined,
              sourceBankId: orig.scope === "CASH" ? editedSourceBank?.id : l.sourceBankId,
              sourceBankLabel:
                orig.scope === "CASH"
                  ? editedSourceBank
                    ? formatBankIdentifier(editedSourceBank)
                    : undefined
                  : l.sourceBankLabel,
            }
          : l
      );
      setBalanceLogs(nextLogs);
      await saveErpSetting("balance_adjustment_logs", JSON.stringify(nextLogs));
      setEditingLogId(null);
      await refreshActiveBalances(orig.scope, resolvedTargetId);
      setFeedback({ type: "success", text: "Balance log updated and live balance adjusted!" });
    } catch (err: any) {
      setFeedback({ type: "error", text: err?.message || "Failed to update balance log." });
    } finally {
      setLogActionSaving(false);
    }
  };

  const handleDeleteLog = async (log: BalanceLogEntry) => {
    if (!window.confirm(`Delete this ${log.scope} ${log.action} log (₹${Number(log.amount).toLocaleString("en-IN")})?`)) return;
    setLogActionSaving(true);
    setFeedback(null);
    try {
      const resolvedTargetId =
        log.targetId ||
        (log.scope === "CASH"
          ? entities.find((e) => e.name === log.targetName)?.id || targetEntityId || undefined
          : bankAccounts.find((b) => `${b.bank_name} (${b.account_no})` === log.targetName)?.id || targetBankId || undefined);

      // Reverse ADD adjustment on live balance cleanly
      if (log.action === "ADD" && log.amount !== 0) {
        if (log.scope === "CASH") {
          await addFundsToCompanyBalance(-log.amount, resolvedTargetId || null);
        } else if (resolvedTargetId) {
          await addFundsToBankAccountBalance(resolvedTargetId, -log.amount);
        }
      }

      const nextLogs = balanceLogs.filter((l) => l.id !== log.id);
      setBalanceLogs(nextLogs);
      await saveErpSetting("balance_adjustment_logs", JSON.stringify(nextLogs));
      await refreshActiveBalances(log.scope, resolvedTargetId);
      setFeedback({
        type: "success",
        text: log.action === "ADD"
          ? `Log deleted and ₹${Number(log.amount).toLocaleString("en-IN")} reversed from ${log.scope} balance.`
          : "Balance log entry deleted.",
      });
    } catch (err: any) {
      setFeedback({ type: "error", text: err?.message || "Failed to delete balance log." });
    } finally {
      setLogActionSaving(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-[540px] bg-zinc-900/95 border-zinc-800 text-foreground backdrop-blur-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader className="pb-2">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400">
              {balanceScope === "CASH" ? <Wallet className="h-5 w-5" /> : <Landmark className="h-5 w-5" />}
            </div>
            <div>
              <DialogTitle className="text-lg font-bold text-white">
                {balanceScope === "CASH" ? "Cash in Hand Balance" : "Bank Account Balances"}
              </DialogTitle>
              <p className="text-xs text-zinc-400 mt-0.5">
                Cash in Hand updates from Cash entries; Bank Balances track each bank separately.
              </p>
            </div>
          </div>
        </DialogHeader>

        {/* Top Switcher: Cash in Hand vs Bank Balances */}
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-zinc-950/90 border border-zinc-800">
          <button
            type="button"
            onClick={() => {
              setBalanceScope("CASH");
              setAmountInput("");
              setFeedback(null);
            }}
            className={`py-2 px-3 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-all cursor-pointer ${balanceScope === "CASH"
              ? "bg-emerald-600 text-white shadow-sm font-semibold"
              : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/40"
              }`}
          >
            <Wallet className="h-3.5 w-3.5" />
            Cash in Hand
          </button>
          <button
            type="button"
            onClick={() => {
              setBalanceScope("BANK");
              setAmountInput("");
              setFeedback(null);
            }}
            className={`py-2 px-3 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-all cursor-pointer ${balanceScope === "BANK"
              ? "bg-blue-600 text-white shadow-sm font-semibold"
              : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/40"
              }`}
          >
            <Landmark className="h-3.5 w-3.5" />
            Bank Balances ({bankAccounts.length})
          </button>
        </div>

        {loading ? (
          <div className="py-12 flex flex-col items-center justify-center gap-3">
            <IosSpinner size="md" className="text-emerald-400" />
            <p className="text-xs text-zinc-400 font-medium">Calculating live balances...</p>
          </div>
        ) : balanceScope === "BANK" && bankAccounts.length === 0 ? (
          <div className="py-10 text-center space-y-2 text-xs text-zinc-400">
            <Landmark className="h-8 w-8 mx-auto text-zinc-500" />
            <p className="font-semibold text-zinc-200">No Bank Accounts Added Yet</p>
            <p>Add a commercial bank account in Bank Reconciliation or Masters Setup to manage its balance here.</p>
          </div>
        ) : (
          <form onSubmit={handleSave} className="space-y-4 py-1">
            {balanceScope === "CASH" ? (
              <>
                {/* 1. Operating Company Selection */}
                <div className="space-y-1.5">
                  <Label className="text-xs text-zinc-300 flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                      <Building2 className="h-3.5 w-3.5 text-emerald-400" /> Select Company
                    </span>
                    <span className="text-[11px] text-zinc-500">Excludes bank statement imports</span>
                  </Label>
                  <Select value={targetEntityId} onValueChange={handleEntityChange}>
                    <SelectTrigger className="h-10 bg-zinc-950/60 border-zinc-800 text-xs">
                      <SelectValue placeholder="Choose company" />
                    </SelectTrigger>
                    <SelectContent className="bg-zinc-900 border-zinc-800 text-xs">
                      {entities.map((e) => (
                        <SelectItem key={e.id} value={e.id}>
                          {e.name} {e.entity_type === "branch" ? "(Branch)" : "(Company)"}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {/* 2. Live Cash in Hand Card */}
                <div className="p-4 rounded-2xl bg-gradient-to-br from-zinc-950 via-zinc-950/90 to-emerald-950/20 border border-emerald-500/20 shadow-lg">
                  <div className="flex items-center justify-between text-xs text-zinc-400 mb-1">
                    <span>Cash in Hand (Live Balance)</span>
                    <span className="font-mono text-[11px] text-emerald-400 font-semibold truncate max-w-[200px]">
                      {activeCompanyName}
                    </span>
                  </div>
                  <div
                    className={`text-3xl font-black tracking-tight font-mono ${balanceStats.currentBalance >= 0 ? "text-emerald-400" : "text-rose-400"
                      }`}
                  >
                    ₹{balanceStats.currentBalance.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                  </div>

                  <div className="grid grid-cols-2 gap-2 mt-3 pt-3 border-t border-zinc-800/80 text-[11px]">
                    <div className="flex items-center justify-between text-zinc-400">
                      <span className="flex items-center gap-1 text-emerald-400/90">
                        <ArrowDownLeft className="h-3.5 w-3.5" /> Physical Cash (IN):
                      </span>
                      <span className="font-mono font-medium text-zinc-200">
                        ₹{balanceStats.totalCashIn.toLocaleString()}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-zinc-400">
                      <span className="flex items-center gap-1 text-rose-400/90">
                        <ArrowUpRight className="h-3.5 w-3.5" /> Physical Cash (OUT):
                      </span>
                      <span className="font-mono font-medium text-zinc-200">
                        ₹{balanceStats.totalCashOut.toLocaleString()}
                      </span>
                    </div>
                  </div>
                </div>
              </>
            ) : (
              <>
                {/* 1. Bank Account Selection */}
                <div className="space-y-1.5">
                  <Label className="text-xs text-zinc-300 flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                      <Landmark className="h-3.5 w-3.5 text-blue-400" /> Select Bank Account
                    </span>
                    <span className="text-[11px] text-zinc-500">Tracked per bank independently</span>
                  </Label>
                  <Select
                    value={targetBankId}
                    onValueChange={(v) => {
                      setTargetBankId(v);
                      setAmountInput("");
                      setFeedback(null);
                    }}
                  >
                    <SelectTrigger className="h-10 bg-zinc-950/60 border-zinc-800 text-xs">
                      <SelectValue placeholder="Choose bank account" />
                    </SelectTrigger>
                    <SelectContent className="bg-zinc-900 border-zinc-800 text-xs">
                      {bankAccounts.map((b) => (
                        <SelectItem key={b.id} value={b.id}>
                          {formatBankIdentifier(b)} • Bal: ₹{Number(b.current_balance || 0).toLocaleString("en-IN")}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {/* 2. Live Bank Balance Card */}
                <div className="p-4 rounded-2xl bg-gradient-to-br from-zinc-950 via-zinc-950/90 to-blue-950/20 border border-blue-500/20 shadow-lg">
                  <div className="flex items-center justify-between text-xs text-zinc-400 mb-1">
                    <span>Bank Live Balance</span>
                    <span className="font-mono text-[11px] text-blue-400 font-semibold truncate max-w-[260px]">
                      {formatBankIdentifier(activeBank)}
                    </span>
                  </div>
                  <div
                    className={`text-3xl font-black tracking-tight font-mono ${bankBreakdown.currentBalance >= 0 ? "text-blue-400" : "text-rose-400"
                      }`}
                  >
                    ₹{bankBreakdown.currentBalance.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                  </div>

                  <div className="grid grid-cols-2 gap-2 mt-3 pt-3 border-t border-zinc-800/80 text-[11px]">
                    <div className="flex items-center justify-between text-zinc-400">
                      <span className="flex items-center gap-1 text-emerald-400/90">
                        <ArrowDownLeft className="h-3.5 w-3.5" /> Bank Credits (IN):
                      </span>
                      <span className="font-mono font-medium text-zinc-200">
                        ₹{bankBreakdown.bankInflow.toLocaleString()}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-zinc-400">
                      <span className="flex items-center gap-1 text-rose-400/90">
                        <ArrowUpRight className="h-3.5 w-3.5" /> Bank Debits (OUT):
                      </span>
                      <span className="font-mono font-medium text-zinc-200">
                        ₹{bankBreakdown.bankOutflow.toLocaleString()}
                      </span>
                    </div>
                  </div>
                </div>
              </>
            )}

            {/* 3. Action Mode Tabs */}
            <div className="space-y-1.5">
              <Label className="text-xs text-zinc-300">Choose Action</Label>
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-zinc-950/80 border border-zinc-800">
                <button
                  type="button"
                  onClick={() => {
                    setMode("SET_CURRENT");
                    setFeedback(null);
                  }}
                  className={`py-2 px-3 rounded-lg text-xs font-medium transition-all cursor-pointer ${mode === "SET_CURRENT"
                    ? "bg-emerald-600 text-white shadow-sm font-semibold"
                    : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/40"
                    }`}
                >
                  Set Current Balance
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode("ADD_FUNDS");
                    setFeedback(null);
                  }}
                  className={`py-2 px-3 rounded-lg text-xs font-medium transition-all cursor-pointer ${mode === "ADD_FUNDS"
                    ? "bg-emerald-600 text-white shadow-sm font-semibold"
                    : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/40"
                    }`}
                >
                  Add Balance
                </button>
              </div>
            </div>

            {/* 4. Amount Input */}
            <div className="space-y-1.5">
              <Label className="text-xs text-zinc-300">
                {mode === "SET_CURRENT"
                  ? `Enter Target ${balanceScope === "CASH" ? "Cash" : "Bank"} Balance (₹) *`
                  : `Enter Amount to Add to ${balanceScope === "CASH" ? "Cash" : "Bank"} (₹) *`}
              </Label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-zinc-500 font-mono">
                  ₹
                </span>
                <Input
                  type="number"
                  step="any"
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  placeholder={
                    mode === "SET_CURRENT"
                      ? String(balanceScope === "CASH" ? balanceStats.currentBalance : bankBreakdown.currentBalance)
                      : "10000"
                  }
                  required
                  className="pl-8 h-10 bg-zinc-950/60 border-zinc-800 text-sm font-mono tracking-wide"
                />
              </div>
              <p className="text-[11px] text-zinc-400 leading-relaxed">
                {balanceScope === "CASH"
                  ? mode === "SET_CURRENT"
                    ? "Directly sets physical Cash in Hand to match actual cash available (does not affect Net Profit)."
                    : "Adds physical cash capital directly to Cash in Hand (does not update Net Profit)."
                  : mode === "SET_CURRENT"
                    ? "Directly sets the selected bank account's available balance (supports negative OD balances) without affecting Cash in Hand."
                    : "Adds funds directly to the selected bank account without affecting Cash in Hand."}
              </p>
            </div>

            {/* 5. Source Bank Account (for distinguishing OD accounts when adding Cash) */}
            {balanceScope === "CASH" && bankAccounts.length > 0 && (
              <div className="space-y-1.5 rounded-xl border border-blue-500/25 bg-blue-500/5 p-3">
                <Label className="text-xs text-blue-300 flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <Landmark className="h-3.5 w-3.5 text-blue-400" />
                    Which Bank Account Was Used? (Optional)
                  </span>
                  <span className="text-[10px] text-zinc-400">Label only — no bank deduction</span>
                </Label>
                <Select value={sourceBankId} onValueChange={setSourceBankId}>
                  <SelectTrigger className="h-9 bg-zinc-950/80 border-blue-500/30 text-xs">
                    <SelectValue placeholder="Select bank / OD account" />
                  </SelectTrigger>
                  <SelectContent className="bg-zinc-900 border-zinc-800 text-xs">
                    <SelectItem value="NONE">None / Direct Physical Cash</SelectItem>
                    {bankAccounts.map((b) => (
                      <SelectItem key={b.id} value={b.id}>
                        {formatBankIdentifier(b)} • Bal: ₹{Number(b.current_balance || 0).toLocaleString("en-IN")}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {sourceBankId !== "NONE" && (
                  <p className="text-[10px] text-blue-300/90">
                    Tagged as using: <span className="font-mono font-semibold">{formatBankIdentifier(bankAccounts.find((b) => b.id === sourceBankId))}</span>
                  </p>
                )}
              </div>
            )}

            {/* 6. Date & Note Fields */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs text-zinc-300">Date</Label>
                <Input
                  type="date"
                  value={entryDateInput}
                  onChange={(e) => setEntryDateInput(e.target.value)}
                  className="h-9 bg-zinc-950/60 border-zinc-800 text-xs"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs text-zinc-300">Note / Description (Optional)</Label>
                <Input
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  placeholder="e.g. Opening cash adjustment, owner infusion"
                  className="h-9 bg-zinc-950/60 border-zinc-800 text-xs"
                />
              </div>
            </div>

            {feedback && (
              <div
                className={`p-3 rounded-xl text-xs flex items-center gap-2 ${feedback.type === "success"
                  ? "bg-emerald-500/10 border border-emerald-500/20 text-emerald-400"
                  : "bg-rose-500/10 border border-rose-500/20 text-rose-400"
                  }`}
              >
                {feedback.type === "success" ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                ) : (
                  <AlertCircle className="h-4 w-4 shrink-0" />
                )}
                <span>{feedback.text}</span>
              </div>
            )}

            <DialogFooter className="pt-2 flex items-center justify-between sm:justify-between gap-2">
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={onClose}
                  className="h-10 text-xs border-zinc-700 hover:bg-zinc-800 text-zinc-300"
                >
                  Close
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setShowLogs((v) => !v)}
                  className="h-10 text-xs text-zinc-400 hover:text-zinc-100 gap-1.5 cursor-pointer"
                >
                  <History className="h-3.5 w-3.5" />
                  {showLogs ? "Hide Logs" : `Balance Logs (${balanceLogs.length})`}
                </Button>
              </div>
              <Button
                type="submit"
                disabled={saving || !amountInput}
                className="h-10 text-xs bg-emerald-600 hover:bg-emerald-500 text-white font-medium px-5 cursor-pointer"
              >
                {saving ? (
                  <span className="flex items-center gap-1.5">
                    <IosSpinner size="sm" className="text-white" />
                    Updating...
                  </span>
                ) : mode === "SET_CURRENT" ? (
                  `Update ${balanceScope === "CASH" ? "Cash" : "Bank"} Balance`
                ) : (
                  `Add to ${balanceScope === "CASH" ? "Cash" : "Bank"}`
                )}
              </Button>
            </DialogFooter>

            {showLogs && (
              <div className="mt-2 pt-3 border-t border-zinc-800 space-y-2">
                <div className="flex items-center justify-between text-[11px] text-zinc-400">
                  <span className="font-semibold text-zinc-200 flex items-center gap-1.5">
                    <History className="h-3.5 w-3.5 text-emerald-400" />
                    Cash &amp; Bank Balance Update Logs (Not in Transactions)
                  </span>
                  <span>{balanceLogs.length} entries</span>
                </div>
                {balanceLogs.length === 0 ? (
                  <p className="text-xs text-zinc-500 py-3 text-center">
                    No balance updates logged yet.
                  </p>
                ) : (
                  <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
                    {balanceLogs.map((log) => {
                      const isEditing = editingLogId === log.id;
                      if (isEditing) {
                        return (
                          <div
                            key={log.id}
                            className="rounded-lg border border-primary/40 bg-zinc-950/90 p-2.5 space-y-2 text-[11px]"
                          >
                            <div className="flex items-center justify-between">
                              <span className="font-semibold text-zinc-200">
                                Edit {log.scope} Log — {log.targetName}
                              </span>
                              <button
                                type="button"
                                onClick={() => setEditingLogId(null)}
                                className="text-zinc-400 hover:text-zinc-200"
                              >
                                Cancel
                              </button>
                            </div>
                            <div className="grid grid-cols-3 gap-2">
                              <Input
                                type="date"
                                value={editLogDate}
                                onChange={(e) => setEditLogDate(e.target.value)}
                                className="h-7 text-[11px] bg-zinc-900 border-zinc-700"
                              />
                              <Select value={editLogAction} onValueChange={(v: "SET" | "ADD") => setEditLogAction(v)}>
                                <SelectTrigger className="h-7 text-[11px] bg-zinc-900 border-zinc-700">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent className="bg-zinc-900 border-zinc-800 text-xs">
                                  <SelectItem value="ADD">ADD (+)</SelectItem>
                                  <SelectItem value="SET">SET BAL</SelectItem>
                                </SelectContent>
                              </Select>
                              <Input
                                type="number"
                                step="any"
                                value={editLogAmount}
                                onChange={(e) => setEditLogAmount(e.target.value)}
                                className="h-7 text-[11px] font-mono bg-zinc-900 border-zinc-700"
                              />
                            </div>
                            <div className="flex items-center gap-2">
                              <Input
                                value={editLogNote}
                                onChange={(e) => setEditLogNote(e.target.value)}
                                placeholder="Note / reason..."
                                className="h-7 text-[11px] bg-zinc-900 border-zinc-700 flex-1"
                              />
                              <Button
                                type="button"
                                size="sm"
                                disabled={logActionSaving}
                                onClick={() => handleSaveEditLog(log)}
                                className="h-7 px-3 text-[11px] bg-emerald-600 hover:bg-emerald-500 text-white"
                              >
                                {logActionSaving ? "Saving..." : "Save"}
                              </Button>
                            </div>
                            {log.scope === "CASH" && bankAccounts.length > 0 && (
                              <Select value={editLogSourceBankId} onValueChange={setEditLogSourceBankId}>
                                <SelectTrigger className="h-7 text-[11px] bg-zinc-900 border-blue-500/30">
                                  <SelectValue placeholder="Source bank / OD account" />
                                </SelectTrigger>
                                <SelectContent className="bg-zinc-900 border-zinc-800 text-xs">
                                  <SelectItem value="NONE">None / Direct Physical Cash</SelectItem>
                                  {bankAccounts.map((b) => (
                                    <SelectItem key={b.id} value={b.id}>
                                      {formatBankIdentifier(b)}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            )}
                          </div>
                        );
                      }

                      return (
                        <div
                          key={log.id}
                          className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800/80 bg-zinc-950/60 px-3 py-2 text-[11px]"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 font-medium text-zinc-200">
                              <span
                                className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                                  log.scope === "CASH"
                                    ? "bg-emerald-500/15 text-emerald-400"
                                    : "bg-blue-500/15 text-blue-400"
                                }`}
                              >
                                {log.scope}
                              </span>
                              <span className="px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-300 text-[9px] font-mono">
                                {log.action === "SET" ? "SET BAL" : "+ ADD"}
                              </span>
                              <span className="truncate">{log.targetName}</span>
                            </div>
                            <div className="text-[10px] text-zinc-500 mt-0.5 truncate">
                              {new Date(log.timestamp).toLocaleString()}
                              {log.note ? ` • ${log.note}` : ""}
                            </div>
                            {log.sourceBankLabel && (
                              <div className="mt-1 inline-flex items-center gap-1 rounded bg-blue-500/15 border border-blue-500/30 px-1.5 py-0.5 text-[10px] text-blue-300 font-mono">
                                <Landmark className="h-2.5 w-2.5 shrink-0" />
                                <span className="truncate">Bank used: {log.sourceBankLabel}</span>
                              </div>
                            )}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <div className="text-right font-mono">
                              <div className="font-bold text-emerald-400">
                                {log.action === "ADD" ? "+" : ""}₹{Number(log.amount).toLocaleString("en-IN")}
                              </div>
                              <div className="text-[10px] text-zinc-500">
                                ₹{Number(log.previousBalance).toLocaleString("en-IN")} → ₹{Number(log.newBalance).toLocaleString("en-IN")}
                              </div>
                            </div>
                            <div className="flex items-center gap-0.5">
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                onClick={() => handleStartEditLog(log)}
                                className="h-6 w-6 text-zinc-400 hover:text-primary"
                                title="Edit log entry"
                              >
                                <Pencil className="h-3 w-3" />
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                disabled={logActionSaving}
                                onClick={() => handleDeleteLog(log)}
                                className="h-6 w-6 text-zinc-400 hover:text-rose-400"
                                title="Delete log entry"
                              >
                                <Trash2 className="h-3 w-3" />
                              </Button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
