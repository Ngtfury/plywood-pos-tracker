import { useState, useEffect, useMemo, Fragment } from "react";
import { useStore } from "@/store";
import { BusinessEntitySelector } from "@/components/erp/BusinessEntitySelector";
import { IosLoadingView } from "@/components/ui/IosSpinner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  BookOpen, PlusCircle, Trash2, CheckCircle2, AlertCircle, Ban, ChevronDown, ChevronRight, Pencil, Wallet, CreditCard, Sparkles
} from "lucide-react";
import type { JournalEntry, Account, BankAccount } from "@/lib/db/erp";
import {
  getJournalEntries,
  insertJournalEntry,
  updateJournalEntry,
  cancelJournalEntry,
  deleteJournalEntry,
  getAccounts,
  getBankAccounts,
} from "@/lib/db/accounting";

const PAYFOR_TAG_RE = /\[PAYFOR:([^\]]+)\]/;
const CASH_LINK_TAG_RE = /\[CASH:[0-9.]+\]/g;
const BANK_LINK_TAG_RE = /\[BANK:[0-9.]+:[^\]]+\]/g;
const PAYMODE_TAG_RE = /^Part Payment \[([^\]]+)\]\s*/;

function extractPayForParentId(narration?: string | null): string | null {
  if (!narration) return null;
  const m = narration.match(PAYFOR_TAG_RE);
  return m ? m[1].trim() : null;
}

function stripPayForTag(narration?: string | null): string {
  if (!narration) return "";
  return narration
    .replace(PAYFOR_TAG_RE, "")
    .replace(CASH_LINK_TAG_RE, "")
    .replace(BANK_LINK_TAG_RE, "")
    .replace(/\s+/g, " ")
    .trim();
}

function getJournalSourceBadge(j: JournalEntry, isChildPay: boolean): { label: string; className: string } {
  if (isChildPay) {
    return { label: "PART PAY", className: "border-sky-500/40 text-sky-400 bg-sky-500/10" };
  }
  const ref = (j.reference || "").toLowerCase();
  const narr = (j.narration || "").toLowerCase();
  if (ref.startsWith("vch_") || /sales voucher|purchase voucher|receipt voucher|payment voucher|expense voucher/.test(narr)) {
    return { label: "VOUCHER", className: "border-emerald-500/40 text-emerald-400 bg-emerald-500/10" };
  }
  if (ref.startsWith("sal_") || /salary|remuneration/.test(narr) && (j.lines || []).some((l) => l.account_id === "acc_salary_expense" || l.account_id === "acc_salary_payable" || l.account_id === "acc_partner_remun" || l.account_id === "acc_partner_payable")) {
    return { label: "SALARY", className: "border-purple-500/40 text-purple-400 bg-purple-500/10" };
  }
  return { label: "MANUAL", className: "border-zinc-500/40 text-zinc-400 bg-zinc-500/10" };
}

function parsePaymentModeFromChild(entry: JournalEntry): { mode: string; note: string } {
  const cleaned = stripPayForTag(entry.narration);
  const modeMatch = cleaned.match(PAYMODE_TAG_RE);
  if (modeMatch) {
    return {
      mode: modeMatch[1].trim(),
      note: cleaned.replace(PAYMODE_TAG_RE, "").trim(),
    };
  }
  const creditLine = (entry.lines || []).find((l) => Number(l.credit_amount) > 0);
  const accId = creditLine?.account_id || "";
  const accName = creditLine?.account_name || "";
  const mode =
    accId === "acc_cash" || /cash/i.test(accName)
      ? "Cash in Hand"
      : accId === "acc_bank" || /bank/i.test(accName)
        ? "Bank Transfer"
        : accName || "Payment";
  return { mode, note: cleaned };
}

function isLiabilityAccount(
  accountId: string,
  accountType?: string | null,
  accountName?: string | null
): boolean {
  const typeLower = (accountType || "").toLowerCase();
  if (typeLower === "liability") return true;
  if (typeLower && typeLower !== "liability") return false;
  return (
    accountId === "acc_partner_payable" ||
    accountId === "acc_salary_payable" ||
    accountId === "acc_payable" ||
    /payable/i.test(accountName || "") ||
    /payable/i.test(accountId)
  );
}

interface PayableMeta {
  bookedAmount: number;
  paidAmount: number;
  remainingBalance: number;
  status: "UNPAID" | "PARTIAL" | "PAID";
  primaryLiabilityAccountId: string;
  primaryLiabilityAccountName: string;
  liabilityAccountIds: Set<string>;
  childPayments: Array<{
    entry: JournalEntry;
    amount: number;
    runningBalance: number;
    mode: string;
    note: string;
  }>;
}

interface LiabilityAccountSummary {
  accountId: string;
  accountName: string;
  booked: number;
  paid: number;
  remaining: number;
  openCount: number;
  totalCount: number;
}

interface FormJournalLine {
  id: string;
  account_id: string;
  debit_amount: number;
  credit_amount: number;
  narration: string;
}

function emptyDebitLine(): FormJournalLine {
  return {
    id: `jl_${Date.now()}_1`,
    account_id: "",
    debit_amount: 0,
    credit_amount: 0,
    narration: "",
  };
}

function emptyCreditLine(): FormJournalLine {
  return {
    id: `jl_${Date.now()}_2`,
    account_id: "",
    debit_amount: 0,
    credit_amount: 0,
    narration: "",
  };
}

export function Journal() {
  const selectedEntityId = useStore((s) => s.selectedBusinessEntityId);
  const refreshTrigger = useStore((s) => s.refreshTrigger);
  const triggerRefresh = useStore((s) => s.triggerRefresh);

  const [loading, setLoading] = useState(true);
  const [entries, setEntries] = useState<JournalEntry[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [deletingBulk, setDeletingBulk] = useState(false);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [bankAccounts, setBankAccounts] = useState<BankAccount[]>([]);
  const [expandedEntries, setExpandedEntries] = useState<Record<string, boolean>>({});

  // Modal State (New / Edit Journal)
  const [dialogOpen, setDialogOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editingJournal, setEditingJournal] = useState<JournalEntry | null>(null);
  const [entryDate, setEntryDate] = useState(() => new Date().toISOString().split("T")[0]);
  const [reference, setReference] = useState("");
  const [narration, setNarration] = useState("");
  const [lines, setLines] = useState<FormJournalLine[]>([emptyDebitLine(), emptyCreditLine()]);

  // Part Payment Modal State
  const [partPayTarget, setPartPayTarget] = useState<JournalEntry | null>(null);
  const [partPayDate, setPartPayDate] = useState(() => new Date().toISOString().split("T")[0]);
  const [partPayAmount, setPartPayAmount] = useState("");
  const [partPayCashAmt, setPartPayCashAmt] = useState("");
  const [partPayBankAmt, setPartPayBankAmt] = useState("");
  const [partPayMode, setPartPayMode] = useState<"cash" | "bank" | "upi" | "split">("cash");
  const [partPayBankId, setPartPayBankId] = useState<string>("");
  const [partPayRef, setPartPayRef] = useState("");
  const [partPayNote, setPartPayNote] = useState("");
  const [partPaySaving, setPartPaySaving] = useState(false);

  const loadData = () => {
    setLoading(true);
    Promise.all([
      getJournalEntries({ businessEntityId: selectedEntityId || undefined }),
      getAccounts(),
      getBankAccounts(selectedEntityId || undefined).catch(() => [] as BankAccount[]),
    ])
      .then(([jList, accList, bankList]) => {
        setEntries(jList);
        setAccounts(accList);
        setBankAccounts(bankList);
      })
      .catch(console.error)
      .finally(() => setLoading(false));
  };

  useEffect(loadData, [selectedEntityId, refreshTrigger]);

  const toggleExpand = (id: string) => {
    setExpandedEntries((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const openNewJournal = () => {
    if (!selectedEntityId) {
      alert("Please select an Operating Business Entity from the top header.");
      return;
    }
    setEditingJournal(null);
    setEntryDate(new Date().toISOString().split("T")[0]);
    setReference("");
    setNarration("");
    setLines([emptyDebitLine(), emptyCreditLine()]);
    setDialogOpen(true);
  };

  const openEditJournal = (j: JournalEntry) => {
    setEditingJournal(j);
    setEntryDate(j.entry_date ? j.entry_date.split("T")[0] : new Date().toISOString().split("T")[0]);
    setReference(j.reference || "");
    setNarration(j.narration || "");
    if (j.lines && j.lines.length > 0) {
      setLines(
        j.lines.map((l, idx) => ({
          id: l.id || `jl_${Date.now()}_${idx}`,
          account_id: l.account_id,
          debit_amount: Number(l.debit_amount) || 0,
          credit_amount: Number(l.credit_amount) || 0,
          narration: l.narration || "",
        }))
      );
    } else {
      setLines([emptyDebitLine(), emptyCreditLine()]);
    }
    setDialogOpen(true);
  };

  const updateLine = (id: string, updates: Partial<FormJournalLine>) => {
    setLines((prev) =>
      prev.map((l) => (l.id === id ? { ...l, ...updates } : l))
    );
  };

  const addLine = () => {
    setLines((prev) => [
      ...prev,
      {
        id: `jl_${Date.now()}_${Math.random()}`,
        account_id: "",
        debit_amount: 0,
        credit_amount: 0,
        narration: "",
      },
    ]);
  };

  const removeLine = (id: string) => {
    if (lines.length <= 2) return;
    setLines((prev) => prev.filter((l) => l.id !== id));
  };

  const totalDebit = useMemo(() => {
    return Math.round(lines.reduce((s, l) => s + (Number(l.debit_amount) || 0), 0) * 100) / 100;
  }, [lines]);

  const totalCredit = useMemo(() => {
    return Math.round(lines.reduce((s, l) => s + (Number(l.credit_amount) || 0), 0) * 100) / 100;
  }, [lines]);

  const isBalanced = useMemo(() => {
    return totalDebit > 0 && Math.abs(totalDebit - totalCredit) < 0.01;
  }, [totalDebit, totalCredit]);

  const handleSaveJournal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEntityId && !editingJournal) return;
    if (!isBalanced) {
      alert(`Journal entry is not balanced! Total Debit (₹${totalDebit}) must equal Total Credit (₹${totalCredit}).`);
      return;
    }
    if (!narration.trim()) {
      alert("Mandatory narration is required.");
      return;
    }
    if (lines.some((l) => !l.account_id)) {
      alert("Please select an account for every journal line.");
      return;
    }

    setSaving(true);
    try {
      const payloadLines = lines.map((l) => ({
        account_id: l.account_id,
        debit_amount: Number(l.debit_amount) || 0,
        credit_amount: Number(l.credit_amount) || 0,
        narration: l.narration.trim() || undefined,
      }));

      if (editingJournal) {
        await updateJournalEntry({
          id: editingJournal.id,
          entry_date: entryDate + "T12:00:00Z",
          reference: reference.trim() || null,
          narration: narration.trim(),
          lines: payloadLines,
        });
      } else {
        await insertJournalEntry({
          business_entity_id: selectedEntityId!,
          entry_date: entryDate + "T12:00:00Z",
          reference: reference.trim() || null,
          narration: narration.trim(),
          lines: payloadLines,
        });
      }

      triggerRefresh();
      setDialogOpen(false);
      setEditingJournal(null);
      await loadData();
    } catch (err: any) {
      alert("Failed to save journal entry: " + (err.message || err));
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = async (j: JournalEntry) => {
    if (!window.confirm("Are you sure you want to cancel this journal entry?")) return;
    try {
      // Optimistically mark entry as cancelled so user instantly sees state change
      setEntries((prev) =>
        prev.map((e) => (e.id === j.id ? { ...e, status: "cancelled" } : e))
      );
      await cancelJournalEntry(j.id);
      triggerRefresh();
      await loadData();
    } catch (err: any) {
      alert("Error cancelling journal entry: " + (err.message || err));
      loadData();
    }
  };

  const handleDelete = async (j: JournalEntry) => {
    if (!window.confirm(`Permanently delete journal entry "${j.narration}"?`)) return;
    try {
      setEntries((prev) => prev.filter((e) => e.id !== j.id));
      await deleteJournalEntry(j.id);
      triggerRefresh();
      await loadData();
    } catch (err: any) {
      alert("Error deleting journal entry: " + (err.message || err));
      loadData();
    }
  };

  const totalPostedDebit = useMemo(() => {
    return entries.reduce((s, e) => s + (Number(e.total_debit) || 0), 0);
  }, [entries]);

  const accountMap = useMemo(() => {
    const m = new Map<string, Account>();
    for (const a of accounts) m.set(a.id, a);
    return m;
  }, [accounts]);

  const { payableMap, childParentMap, liabilitySummaries } = useMemo(() => {
    const pMap = new Map<string, PayableMeta>();
    const cMap = new Map<string, string>();
    const childrenByParent = new Map<string, JournalEntry[]>();

    for (const entry of entries) {
      const parentId = extractPayForParentId(entry.narration);
      if (parentId) {
        cMap.set(entry.id, parentId);
        const list = childrenByParent.get(parentId) || [];
        list.push(entry);
        childrenByParent.set(parentId, list);
      }
    }

    const summaryByAcc = new Map<string, LiabilityAccountSummary>();

    for (const entry of entries) {
      if (cMap.has(entry.id)) continue;
      if (!entry.lines || entry.lines.length === 0) continue;

      const liabilityCredits = entry.lines.filter((l) => {
        if (Number(l.credit_amount) <= 0) return false;
        const acc = accountMap.get(l.account_id);
        return isLiabilityAccount(
          l.account_id,
          l.account_type || acc?.account_type,
          l.account_name || acc?.name
        );
      });

      if (liabilityCredits.length === 0) continue;

      const bookedAmount =
        Math.round(
          liabilityCredits.reduce((s, l) => s + (Number(l.credit_amount) || 0), 0) * 100
        ) / 100;
      if (bookedAmount <= 0) continue;

      const primaryLine = [...liabilityCredits].sort(
        (a, b) => Number(b.credit_amount) - Number(a.credit_amount)
      )[0];
      const primaryAcc = accountMap.get(primaryLine.account_id);
      const primaryAccountId = primaryLine.account_id;
      const primaryAccountName =
        primaryLine.account_name || primaryAcc?.name || primaryAccountId;
      const liabilityAccountIds = new Set(liabilityCredits.map((l) => l.account_id));

      const rawChildren = [...(childrenByParent.get(entry.id) || [])].sort((a, b) => {
        const dateCmp = (a.entry_date || "").localeCompare(b.entry_date || "");
        if (dateCmp !== 0) return dateCmp;
        return a.id.localeCompare(b.id);
      });

      let cumulativePaid = 0;
      const childPayments = rawChildren.map((child) => {
        const matchingDebit = (child.lines || [])
          .filter((l) => liabilityAccountIds.has(l.account_id) && Number(l.debit_amount) > 0)
          .reduce((s, l) => s + (Number(l.debit_amount) || 0), 0);
        const amount =
          matchingDebit > 0
            ? Math.round(matchingDebit * 100) / 100
            : Math.round((Number(child.total_debit) || 0) * 100) / 100;

        if (child.status !== "cancelled") {
          cumulativePaid = Math.round((cumulativePaid + amount) * 100) / 100;
        }
        const { mode, note } = parsePaymentModeFromChild(child);
        return {
          entry: child,
          amount,
          runningBalance: Math.max(0, Math.round((bookedAmount - cumulativePaid) * 100) / 100),
          mode,
          note,
        };
      });

      const paidAmount = Math.round(cumulativePaid * 100) / 100;
      const remainingBalance = Math.max(0, Math.round((bookedAmount - paidAmount) * 100) / 100);
      const status: PayableMeta["status"] =
        paidAmount <= 0.005 ? "UNPAID" : remainingBalance <= 0.005 ? "PAID" : "PARTIAL";

      pMap.set(entry.id, {
        bookedAmount,
        paidAmount,
        remainingBalance,
        status,
        primaryLiabilityAccountId: primaryAccountId,
        primaryLiabilityAccountName: primaryAccountName,
        liabilityAccountIds,
        childPayments,
      });

      if (entry.status !== "cancelled") {
        const existing = summaryByAcc.get(primaryAccountId) || {
          accountId: primaryAccountId,
          accountName: primaryAccountName,
          booked: 0,
          paid: 0,
          remaining: 0,
          openCount: 0,
          totalCount: 0,
        };
        existing.booked = Math.round((existing.booked + bookedAmount) * 100) / 100;
        existing.paid = Math.round((existing.paid + paidAmount) * 100) / 100;
        existing.remaining = Math.round((existing.remaining + remainingBalance) * 100) / 100;
        existing.totalCount += 1;
        if (remainingBalance > 0.005) existing.openCount += 1;
        summaryByAcc.set(primaryAccountId, existing);
      }
    }

    const summaries = Array.from(summaryByAcc.values()).sort(
      (a, b) => b.remaining - a.remaining || b.booked - a.booked
    );

    return { payableMap: pMap, childParentMap: cMap, liabilitySummaries: summaries };
  }, [entries, accountMap]);

  const applyPartnerSalaryTemplate = () => {
    const expAcc =
      accounts.find((a) => a.id === "acc_partner_remun") ||
      accounts.find((a) => a.account_type === "expense" && /partner/i.test(a.name)) ||
      accounts.find((a) => a.id === "acc_salary_expense");
    const liabAcc =
      accounts.find((a) => a.id === "acc_partner_payable") ||
      accounts.find((a) => a.account_type === "liability" && /partner/i.test(a.name)) ||
      accounts.find((a) => a.id === "acc_salary_payable");

    setNarration("Partner Salary / Remuneration booked");
    const now = Date.now();
    setLines([
      {
        id: `jl_${now}_1`,
        account_id: expAcc?.id || "",
        debit_amount: 0,
        credit_amount: 0,
        narration: "Partner remuneration expense",
      },
      {
        id: `jl_${now}_2`,
        account_id: liabAcc?.id || "",
        debit_amount: 0,
        credit_amount: 0,
        narration: "Partner remuneration payable",
      },
    ]);
  };

  const openPartPaymentModal = (j: JournalEntry) => {
    const meta = payableMap.get(j.id);
    if (!meta || meta.remainingBalance <= 0.005) return;
    setPartPayTarget(j);
    setPartPayDate(new Date().toISOString().split("T")[0]);
    setPartPayAmount(String(meta.remainingBalance));
    setPartPayCashAmt("0");
    setPartPayBankAmt("0");
    setPartPayMode("cash");
    setPartPayBankId(bankAccounts[0]?.id || "");
    setPartPayRef("");
    setPartPayNote("");
  };

  const partPayTargetMeta = partPayTarget ? payableMap.get(partPayTarget.id) || null : null;
  const partPayCashNumeric =
    partPayMode === "split" ? Math.round(Math.max(0, parseFloat(partPayCashAmt) || 0) * 100) / 100 : 0;
  const partPayBankNumeric =
    partPayMode === "split" ? Math.round(Math.max(0, parseFloat(partPayBankAmt) || 0) * 100) / 100 : 0;
  const partPayNumericAmount =
    partPayMode === "split"
      ? Math.round((partPayCashNumeric + partPayBankNumeric) * 100) / 100
      : Math.round((parseFloat(partPayAmount) || 0) * 100) / 100;
  const partPayBalanceAfter = partPayTargetMeta
    ? Math.max(0, Math.round((partPayTargetMeta.remainingBalance - partPayNumericAmount) * 100) / 100)
    : 0;

  const handleSavePartPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!partPayTarget || !partPayTargetMeta) return;
    const entityId = partPayTarget.business_entity_id || selectedEntityId;
    if (!entityId) {
      alert("Please select an Operating Business Entity first.");
      return;
    }
    if (partPayNumericAmount <= 0) {
      alert("Enter a valid payment amount greater than 0.");
      return;
    }
    if (partPayNumericAmount > partPayTargetMeta.remainingBalance + 0.01) {
      alert(
        `Payment amount (₹${partPayNumericAmount.toLocaleString()}) exceeds remaining balance (₹${partPayTargetMeta.remainingBalance.toLocaleString()}).`
      );
      return;
    }

    const cashPortion = partPayMode === "cash" ? partPayNumericAmount : partPayMode === "split" ? partPayCashNumeric : 0;
    const bankPortion = partPayMode === "cash" ? 0 : partPayMode === "split" ? partPayBankNumeric : partPayNumericAmount;

    if (bankPortion > 0 && bankAccounts.length > 0 && !partPayBankId) {
      alert("Please select which bank / OD account is used for the bank transfer portion.");
      return;
    }

    const selectedBank = bankAccounts.find((b) => b.id === partPayBankId);
    const bankLabel = selectedBank
      ? `${selectedBank.bank_name} • ${selectedBank.account_no}`
      : "Bank";
    const modeLabel =
      partPayMode === "split"
        ? `Split: Cash ₹${cashPortion.toLocaleString()} + ${bankLabel} ₹${bankPortion.toLocaleString()}`
        : partPayMode === "cash"
          ? "Cash in Hand"
          : partPayMode === "upi"
            ? `UPI - ${bankLabel}`
            : `Bank Transfer - ${bankLabel}`;

    const cleanedNote = partPayNote.trim();
    const linkTags = [
      `[PAYFOR:${partPayTarget.id}]`,
      cashPortion > 0 ? `[CASH:${cashPortion}]` : "",
      bankPortion > 0 && selectedBank ? `[BANK:${bankPortion}:${selectedBank.id}]` : "",
    ]
      .filter(Boolean)
      .join(" ");

    const composedNarration = [
      `Part Payment [${modeLabel}]`,
      cleanedNote || `Against: ${stripPayForTag(partPayTarget.narration)}`,
      linkTags,
    ].join(" ");

    const journalLines: { account_id: string; debit_amount: number; credit_amount: number; narration?: string }[] = [
      {
        account_id: partPayTargetMeta.primaryLiabilityAccountId,
        debit_amount: partPayNumericAmount,
        credit_amount: 0,
        narration: `Settlement (${modeLabel})${cleanedNote ? ` - ${cleanedNote}` : ""}`,
      },
    ];
    if (cashPortion > 0) {
      journalLines.push({
        account_id: "acc_cash",
        debit_amount: 0,
        credit_amount: cashPortion,
        narration: `Paid via Cash in Hand${partPayRef.trim() ? ` (Ref: ${partPayRef.trim()})` : ""}`,
      });
    }
    if (bankPortion > 0) {
      journalLines.push({
        account_id: "acc_bank",
        debit_amount: 0,
        credit_amount: bankPortion,
        narration: `Paid via ${bankLabel}${partPayRef.trim() ? ` (Ref: ${partPayRef.trim()})` : ""}`,
      });
    }

    setPartPaySaving(true);
    try {
      await insertJournalEntry({
        business_entity_id: entityId,
        entry_date: partPayDate + "T12:00:00Z",
        reference: partPayRef.trim() || partPayTarget.reference || null,
        narration: composedNarration,
        lines: journalLines,
      });

      const parentId = partPayTarget.id;
      setPartPayTarget(null);
      setExpandedEntries((prev) => ({ ...prev, [parentId]: true }));
      triggerRefresh();
      await loadData();
    } catch (err: any) {
      alert("Failed to record part payment: " + (err?.message || err));
    } finally {
      setPartPaySaving(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <div>
          <h2 className="text-3xl font-bold tracking-tight">General Journal</h2>
        </div>
        <IosLoadingView text="Loading general journal entries..." minHeight="360px" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-3xl font-bold tracking-tight">General Journal</h2>
          <p className="text-muted-foreground mt-1">
            Raw material adjustments, transfers, year-end provisions, and double-entry adjustments.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <BusinessEntitySelector />
          {selectedIds.size > 0 && (
            <Button
              variant="destructive"
              size="sm"
              disabled={deletingBulk}
              onClick={async () => {
                if (!window.confirm(`Permanently delete ${selectedIds.size} selected journal entry(s)?`)) return;
                setDeletingBulk(true);
                try {
                  for (const id of Array.from(selectedIds)) {
                    await deleteJournalEntry(id);
                  }
                  setSelectedIds(new Set());
                  triggerRefresh();
                  await loadData();
                } catch (err: any) {
                  alert("Failed to delete some journal entries: " + (err?.message || err));
                } finally {
                  setDeletingBulk(false);
                }
              }}
              className="cursor-pointer"
            >
              <Trash2 className="h-4 w-4 mr-1.5" />
              {deletingBulk ? "Deleting..." : `Delete Selected (${selectedIds.size})`}
            </Button>
          )}
          <Button onClick={openNewJournal} className="bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer">
            <PlusCircle className="h-4 w-4 mr-2" /> New Journal Entry
          </Button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Total Journal Entries</CardTitle>
            <BookOpen className="h-4 w-4 text-primary" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{entries.length}</div>
            <p className="text-xs text-muted-foreground mt-1">Posted double-entry adjustments</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Total Turnover Debited</CardTitle>
            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-emerald-400">₹{totalPostedDebit.toLocaleString()}</div>
            <p className="text-xs text-muted-foreground mt-1">Balanced with credit entries</p>
          </CardContent>
        </Card>

        <Card className="bg-muted/20">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Balance Enforcement</CardTitle>
            <Badge variant="outline" className="border-emerald-500/40 text-emerald-400">Strict = 0</Badge>
          </CardHeader>
          <CardContent>
            <div className="text-sm font-semibold">Zero-Sum Ledger Rule</div>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              Entries cannot be saved unless Debits match Credits exactly.
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Liability / Payable Balance Summary Cards */}
      {liabilitySummaries.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <Wallet className="h-3.5 w-3.5 text-amber-400" />
              Payable / Liability Balance Tracker (Part-by-Part)
            </h3>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {liabilitySummaries.map((sum) => {
              const pct = sum.booked > 0 ? Math.min(100, Math.round((sum.paid / sum.booked) * 100)) : 0;
              return (
                <Card key={sum.accountId} className="border-amber-500/20 bg-amber-500/5">
                  <CardContent className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold leading-tight">{sum.accountName}</p>
                        <p className="text-[11px] text-muted-foreground mt-0.5">
                          {sum.openCount > 0
                            ? `${sum.openCount} open of ${sum.totalCount} entr${sum.totalCount === 1 ? "y" : "ies"}`
                            : `All ${sum.totalCount} settled`}
                        </p>
                      </div>
                      <Badge
                        variant="outline"
                        className={
                          sum.remaining <= 0.005
                            ? "border-emerald-500/40 text-emerald-400 bg-emerald-500/10 text-[10px]"
                            : "border-amber-500/40 text-amber-400 bg-amber-500/10 text-[10px]"
                        }
                      >
                        {sum.remaining <= 0.005 ? "SETTLED" : `${pct}% PAID`}
                      </Badge>
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-xs pt-1">
                      <div>
                        <p className="text-[10px] text-muted-foreground">Booked</p>
                        <p className="font-mono font-semibold">₹{sum.booked.toLocaleString()}</p>
                      </div>
                      <div>
                        <p className="text-[10px] text-muted-foreground">Paid</p>
                        <p className="font-mono font-semibold text-emerald-400">₹{sum.paid.toLocaleString()}</p>
                      </div>
                      <div>
                        <p className="text-[10px] text-muted-foreground">Balance</p>
                        <p
                          className={`font-mono font-bold ${
                            sum.remaining <= 0.005 ? "text-emerald-400" : "text-amber-400"
                          }`}
                        >
                          ₹{sum.remaining.toLocaleString()}
                        </p>
                      </div>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
                      <div
                        className={`h-full transition-all duration-300 ${
                          sum.remaining <= 0.005 ? "bg-emerald-500" : "bg-amber-400"
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Journal Entry Register</CardTitle>
          <CardDescription>Click any row to view its line-by-line debit/credit breakdown and part payment history.</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10">
                  <input
                    type="checkbox"
                    checked={entries.length > 0 && entries.every((j) => selectedIds.has(j.id))}
                    onChange={(e) => {
                      if (e.target.checked) setSelectedIds(new Set(entries.map((j) => j.id)));
                      else setSelectedIds(new Set());
                    }}
                  />
                </TableHead>
                <TableHead className="w-10"></TableHead>
                <TableHead>Date</TableHead>
                <TableHead>Reference</TableHead>
                <TableHead>Narration</TableHead>
                <TableHead className="text-right">Debit Total (₹)</TableHead>
                <TableHead className="text-right">Credit Total (₹)</TableHead>
                <TableHead className="text-right">Paid / Balance</TableHead>
                <TableHead>Balanced</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {entries.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={11} className="text-center py-8 text-muted-foreground text-sm">
                    No journal entries recorded. Click "New Journal Entry" to log manual accounting adjustments.
                  </TableCell>
                </TableRow>
              ) : (
                entries.map((j) => {
                  const isExpanded = Boolean(expandedEntries[j.id]);
                  const payMeta = payableMap.get(j.id);
                  const isChildPay = childParentMap.has(j.id);
                  const displayNarration = stripPayForTag(j.narration);
                  return (
                    <Fragment key={j.id}>
                      <TableRow
                        className="hover:bg-muted/40 cursor-pointer"
                        onClick={() => toggleExpand(j.id)}
                      >
                        <TableCell onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={selectedIds.has(j.id)}
                            onChange={() => {
                              setSelectedIds((prev) => {
                                const next = new Set(prev);
                                if (next.has(j.id)) next.delete(j.id);
                                else next.add(j.id);
                                return next;
                              });
                            }}
                          />
                        </TableCell>
                        <TableCell>
                          <Button variant="ghost" size="icon" className="h-6 w-6">
                            {isExpanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                          </Button>
                        </TableCell>
                        <TableCell className="text-xs font-mono">{new Date(j.entry_date).toLocaleDateString()}</TableCell>
                        <TableCell className="text-xs font-mono text-muted-foreground">{j.reference || "—"}</TableCell>
                        <TableCell className="text-xs font-semibold max-w-[260px]">
                          <div className="flex items-center gap-1.5 min-w-0">
                            {(() => {
                              const src = getJournalSourceBadge(j, isChildPay);
                              return (
                                <Badge
                                  variant="outline"
                                  className={`shrink-0 text-[9px] px-1.5 py-0 ${src.className}`}
                                >
                                  {src.label}
                                </Badge>
                              );
                            })()}
                            <span className="truncate">{displayNarration}</span>
                          </div>
                        </TableCell>
                        <TableCell className="text-right font-bold text-xs">
                          ₹{Number(j.total_debit).toLocaleString()}
                        </TableCell>
                        <TableCell className="text-right font-bold text-xs">
                          ₹{Number(j.total_credit).toLocaleString()}
                        </TableCell>
                        <TableCell className="text-right text-xs">
                          {payMeta ? (
                            <div className="flex flex-col items-end gap-0.5 leading-tight">
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono text-[11px] text-emerald-400">
                                  ₹{payMeta.paidAmount.toLocaleString()}
                                </span>
                                <span className="text-[10px] text-muted-foreground">/</span>
                                <span className="font-mono text-[11px] text-muted-foreground">
                                  ₹{payMeta.bookedAmount.toLocaleString()}
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5">
                                <span
                                  className={`font-mono text-[10px] font-semibold ${
                                    payMeta.remainingBalance <= 0.005
                                      ? "text-emerald-400"
                                      : "text-amber-400"
                                  }`}
                                >
                                  Bal: ₹{payMeta.remainingBalance.toLocaleString()}
                                </span>
                                <Badge
                                  variant="outline"
                                  className={
                                    payMeta.status === "PAID"
                                      ? "border-emerald-500/40 text-emerald-400 bg-emerald-500/10 text-[9px] px-1 py-0"
                                      : payMeta.status === "PARTIAL"
                                        ? "border-amber-500/40 text-amber-400 bg-amber-500/10 text-[9px] px-1 py-0"
                                        : "border-rose-500/40 text-rose-400 bg-rose-500/10 text-[9px] px-1 py-0"
                                  }
                                >
                                  {payMeta.status}
                                </Badge>
                              </div>
                            </div>
                          ) : isChildPay ? (
                            <span className="text-[10px] text-sky-400">Applied</span>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline" className="border-emerald-500/40 text-emerald-400 bg-emerald-500/10 text-[10px]">
                            BALANCED
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant="outline"
                            className={
                              j.status === "posted"
                                ? "border-emerald-500/40 text-emerald-400 bg-emerald-500/10 text-[10px]"
                                : "border-zinc-500 text-zinc-400 bg-zinc-800/40 text-[10px]"
                            }
                          >
                            {j.status.toUpperCase()}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center justify-end gap-1">
                            {j.status === "posted" ? (
                              <>
                                {payMeta && payMeta.remainingBalance > 0.005 && (
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => openPartPaymentModal(j)}
                                    className="h-7 text-xs border-emerald-500/40 text-emerald-400 hover:bg-emerald-500/10 cursor-pointer"
                                    title="Record Part Payment"
                                  >
                                    <CreditCard className="h-3.5 w-3.5 mr-1" /> Pay Part
                                  </Button>
                                )}
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => openEditJournal(j)}
                                  className="h-7 text-xs text-muted-foreground hover:text-primary"
                                  title="Edit Journal Entry"
                                >
                                  <Pencil className="h-3.5 w-3.5 mr-1" /> Edit
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => handleCancel(j)}
                                  className="h-7 text-xs text-muted-foreground hover:text-amber-400"
                                  title="Cancel Journal Entry"
                                >
                                  <Ban className="h-3.5 w-3.5 mr-1" /> Cancel
                                </Button>
                              </>
                            ) : (
                              <span className="text-[11px] text-muted-foreground italic mr-1">Cancelled</span>
                            )}
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => handleDelete(j)}
                              className="h-7 w-7 text-muted-foreground hover:text-rose-400 cursor-pointer"
                              title="Delete Journal Entry"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>

                      {/* Expanded Sub-table */}
                      {isExpanded && j.lines && (
                        <TableRow className="bg-muted/20">
                          <TableCell colSpan={11} className="p-4 space-y-3">
                            <div className="rounded-lg border border-border/80 bg-background/60 p-3 space-y-2">
                              <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                                Journal Breakdown Lines
                              </h4>
                              <Table>
                                <TableHeader>
                                  <TableRow>
                                    <TableHead>Account Name</TableHead>
                                    <TableHead>Type</TableHead>
                                    <TableHead className="text-right">Debit (Dr)</TableHead>
                                    <TableHead className="text-right">Credit (Cr)</TableHead>
                                    <TableHead>Line Note</TableHead>
                                  </TableRow>
                                </TableHeader>
                                <TableBody>
                                  {j.lines.map((l) => (
                                    <TableRow key={l.id}>
                                      <TableCell className="font-semibold text-xs">{l.account_name || l.account_id}</TableCell>
                                      <TableCell className="text-xs text-muted-foreground capitalize">{l.account_type}</TableCell>
                                      <TableCell className="text-right text-xs font-mono font-bold text-blue-400">
                                        {Number(l.debit_amount) > 0 ? `₹${Number(l.debit_amount).toLocaleString()}` : "—"}
                                      </TableCell>
                                      <TableCell className="text-right text-xs font-mono font-bold text-purple-400">
                                        {Number(l.credit_amount) > 0 ? `₹${Number(l.credit_amount).toLocaleString()}` : "—"}
                                      </TableCell>
                                      <TableCell className="text-xs text-muted-foreground">{l.narration || "—"}</TableCell>
                                    </TableRow>
                                  ))}
                                </TableBody>
                              </Table>
                            </div>

                            {/* Part Payment History Sub-Table */}
                            {payMeta && (
                              <div className="rounded-lg border border-emerald-500/20 bg-background/60 p-3 space-y-2.5">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex flex-wrap items-center gap-3">
                                    <h4 className="text-xs font-semibold uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
                                      <Wallet className="h-3.5 w-3.5" /> Part Payment History ({payMeta.primaryLiabilityAccountName})
                                    </h4>
                                    <div className="flex items-center gap-2 text-[11px] font-mono">
                                      <span className="text-muted-foreground">
                                        Booked: <strong className="text-foreground">₹{payMeta.bookedAmount.toLocaleString()}</strong>
                                      </span>
                                      <span className="text-muted-foreground">
                                        Paid: <strong className="text-emerald-400">₹{payMeta.paidAmount.toLocaleString()}</strong>
                                      </span>
                                      <span className="text-muted-foreground">
                                        Remaining:{" "}
                                        <strong
                                          className={
                                            payMeta.remainingBalance <= 0.005 ? "text-emerald-400" : "text-amber-400"
                                          }
                                        >
                                          ₹{payMeta.remainingBalance.toLocaleString()}
                                        </strong>
                                      </span>
                                    </div>
                                  </div>
                                  {j.status === "posted" && payMeta.remainingBalance > 0.005 && (
                                    <Button
                                      type="button"
                                      size="sm"
                                      onClick={() => openPartPaymentModal(j)}
                                      className="h-7 text-xs bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
                                    >
                                      <PlusCircle className="h-3.5 w-3.5 mr-1" /> Record Part Payment
                                    </Button>
                                  )}
                                </div>

                                {payMeta.childPayments.length === 0 ? (
                                  <p className="text-xs text-muted-foreground py-2">
                                    No part payments recorded yet. Click "Pay Part" to settle this payable in installments.
                                  </p>
                                ) : (
                                  <Table>
                                    <TableHeader>
                                      <TableRow>
                                        <TableHead>Date</TableHead>
                                        <TableHead>Mode / Bank</TableHead>
                                        <TableHead>Note</TableHead>
                                        <TableHead className="text-right">Paid (₹)</TableHead>
                                        <TableHead className="text-right">Running Balance (₹)</TableHead>
                                        <TableHead className="text-right">Actions</TableHead>
                                      </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                      {payMeta.childPayments.map((cp) => (
                                        <TableRow key={cp.entry.id}>
                                          <TableCell className="text-xs font-mono">
                                            {new Date(cp.entry.entry_date).toLocaleDateString()}
                                          </TableCell>
                                          <TableCell className="text-xs">
                                            <Badge variant="outline" className="text-[10px]">
                                              {cp.mode}
                                            </Badge>
                                          </TableCell>
                                          <TableCell className="text-xs text-muted-foreground max-w-[220px] truncate">
                                            {cp.note || "—"}
                                          </TableCell>
                                          <TableCell className="text-right text-xs font-mono font-bold text-emerald-400">
                                            {cp.entry.status === "cancelled" ? (
                                              <span className="line-through text-muted-foreground">
                                                ₹{cp.amount.toLocaleString()}
                                              </span>
                                            ) : (
                                              `₹${cp.amount.toLocaleString()}`
                                            )}
                                          </TableCell>
                                          <TableCell className="text-right text-xs font-mono font-semibold text-amber-400">
                                            ₹{cp.runningBalance.toLocaleString()}
                                          </TableCell>
                                          <TableCell className="text-right">
                                            <div className="flex items-center justify-end gap-1">
                                              <Button
                                                variant="ghost"
                                                size="sm"
                                                onClick={() => openEditJournal(cp.entry)}
                                                className="h-6 text-[11px] text-muted-foreground hover:text-primary"
                                                title="Edit Part Payment"
                                              >
                                                <Pencil className="h-3 w-3 mr-1" /> Edit
                                              </Button>
                                              <Button
                                                variant="ghost"
                                                size="icon"
                                                onClick={() => handleDelete(cp.entry)}
                                                className="h-6 w-6 text-muted-foreground hover:text-rose-400 cursor-pointer"
                                                title="Delete Part Payment"
                                              >
                                                <Trash2 className="h-3 w-3" />
                                              </Button>
                                            </div>
                                          </TableCell>
                                        </TableRow>
                                      ))}
                                    </TableBody>
                                  </Table>
                                )}
                              </div>
                            )}
                          </TableCell>
                        </TableRow>
                      )}
                    </Fragment>
                  );
                })
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Journal Entry Modal (New & Edit) */}
      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => {
          setDialogOpen(open);
          if (!open) setEditingJournal(null);
        }}
      >
        <DialogContent className="sm:max-w-[700px] max-h-[90vh] overflow-y-auto">
          <form onSubmit={handleSaveJournal}>
            <DialogHeader>
              <DialogTitle>
                {editingJournal ? "Edit General Journal Entry" : "Post General Journal Entry"}
              </DialogTitle>
            </DialogHeader>

            <div className="space-y-4 py-3 text-xs">
              {!editingJournal && (
                <div className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed border-amber-500/30 bg-amber-500/5 px-3 py-2">
                  <span className="text-[11px] font-medium text-muted-foreground flex items-center gap-1">
                    <Sparkles className="h-3.5 w-3.5 text-amber-400" /> Quick Template:
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={applyPartnerSalaryTemplate}
                    className="h-6 text-[11px] border-amber-500/40 text-amber-300 hover:bg-amber-500/10 cursor-pointer"
                  >
                    Partner Salary Template
                  </Button>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">Entry Date *</Label>
                  <Input
                    type="date"
                    value={entryDate}
                    onChange={(e) => setEntryDate(e.target.value)}
                    required
                    className="h-8 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Reference # (Optional)</Label>
                  <Input
                    placeholder="e.g. ADJ-001, JV/2026/04"
                    value={reference}
                    onChange={(e) => setReference(e.target.value)}
                    className="h-8 text-xs font-mono"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <Label className="text-xs">Mandatory Narration *</Label>
                <Input
                  placeholder="e.g. Raw material transfer from timber to veneer clearing account"
                  value={narration}
                  onChange={(e) => setNarration(e.target.value)}
                  required
                  className="h-8 text-xs"
                />
              </div>

              {/* Journal Lines */}
              <div className="space-y-2 border-t pt-3">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-xs uppercase tracking-wider text-muted-foreground">
                    Debit &amp; Credit Ledger Lines
                  </span>
                  <Button type="button" size="sm" variant="outline" onClick={addLine} className="h-7 text-xs">
                    <PlusCircle className="h-3.5 w-3.5 mr-1" /> Add Line
                  </Button>
                </div>

                <div className="space-y-2">
                  {lines.map((l) => (
                    <div
                      key={l.id}
                      className="p-2.5 rounded-lg border border-border/80 bg-muted/30 grid grid-cols-12 gap-2 items-center"
                    >
                      <div className="col-span-5 space-y-1">
                        <Label className="text-[10px]">Account *</Label>
                        <Select
                          value={l.account_id}
                          onValueChange={(val) => updateLine(l.id, { account_id: val })}
                        >
                          <SelectTrigger className="h-8 text-xs">
                            <SelectValue placeholder="Select Account" />
                          </SelectTrigger>
                          <SelectContent>
                            {accounts.map((acc) => (
                              <SelectItem key={acc.id} value={acc.id}>
                                {acc.name} ({acc.account_type})
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="col-span-3 space-y-1">
                        <Label className="text-[10px]">Debit (₹)</Label>
                        <Input
                          type="number"
                          placeholder="0.00"
                          value={l.debit_amount || ""}
                          onChange={(e) =>
                            updateLine(l.id, {
                              debit_amount: parseFloat(e.target.value) || 0,
                              credit_amount: 0,
                            })
                          }
                          min="0"
                          step="0.01"
                          className="h-8 text-xs font-bold text-blue-400"
                        />
                      </div>

                      <div className="col-span-3 space-y-1">
                        <Label className="text-[10px]">Credit (₹)</Label>
                        <Input
                          type="number"
                          placeholder="0.00"
                          value={l.credit_amount || ""}
                          onChange={(e) =>
                            updateLine(l.id, {
                              credit_amount: parseFloat(e.target.value) || 0,
                              debit_amount: 0,
                            })
                          }
                          min="0"
                          step="0.01"
                          className="h-8 text-xs font-bold text-purple-400"
                        />
                      </div>

                      <div className="col-span-1 flex justify-end">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={() => removeLine(l.id)}
                          disabled={lines.length <= 2}
                          className="h-8 w-8 text-destructive"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Running Balance Banner */}
              <div className="p-3 rounded-lg border bg-background flex items-center justify-between text-xs">
                <div>
                  <span className="text-muted-foreground">Total Debit: </span>
                  <span className="font-bold text-blue-400">₹{totalDebit.toLocaleString()}</span>
                  <span className="mx-2 text-muted-foreground">•</span>
                  <span className="text-muted-foreground">Total Credit: </span>
                  <span className="font-bold text-purple-400">₹{totalCredit.toLocaleString()}</span>
                </div>
                <div>
                  {isBalanced ? (
                    <Badge variant="outline" className="border-emerald-500 text-emerald-400 bg-emerald-500/10">
                      <CheckCircle2 className="h-3 w-3 mr-1" /> BALANCED
                    </Badge>
                  ) : (
                    <Badge variant="outline" className="border-rose-500 text-rose-400 bg-rose-500/10">
                      <AlertCircle className="h-3 w-3 mr-1" /> UNBALANCED (Diff: ₹{Math.abs(totalDebit - totalCredit).toLocaleString()})
                    </Badge>
                  )}
                </div>
              </div>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setDialogOpen(false);
                  setEditingJournal(null);
                }}
                className="h-8 text-xs"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={saving || !isBalanced || !narration.trim()}
                className="bg-emerald-600 hover:bg-emerald-500 text-white h-8 text-xs cursor-pointer"
              >
                {saving
                  ? (editingJournal ? "Updating..." : "Posting...")
                  : (editingJournal ? "Save Changes" : "Confirm & Post Journal")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Record Part Payment Modal */}
      <Dialog
        open={Boolean(partPayTarget && partPayTargetMeta)}
        onOpenChange={(open) => {
          if (!open) setPartPayTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-[520px] max-h-[90vh] overflow-y-auto">
          {partPayTarget && partPayTargetMeta && (
            <form onSubmit={handleSavePartPayment}>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <CreditCard className="h-5 w-5 text-emerald-400" />
                  Record Part Payment
                </DialogTitle>
              </DialogHeader>

              <div className="space-y-4 py-3 text-xs">
                <div className="rounded-lg border bg-muted/30 p-3 space-y-2">
                  <div>
                    <p className="font-semibold text-sm">{stripPayForTag(partPayTarget.narration)}</p>
                    <p className="text-[11px] text-muted-foreground">
                      Liability Account: <span className="font-medium text-foreground">{partPayTargetMeta.primaryLiabilityAccountName}</span>
                    </p>
                  </div>
                  <div className="grid grid-cols-3 gap-2 pt-1 border-t">
                    <div>
                      <p className="text-[10px] text-muted-foreground">Booked Total</p>
                      <p className="font-mono font-bold text-sm">₹{partPayTargetMeta.bookedAmount.toLocaleString()}</p>
                    </div>
                    <div>
                      <p className="text-[10px] text-muted-foreground">Already Paid</p>
                      <p className="font-mono font-bold text-sm text-emerald-400">
                        ₹{partPayTargetMeta.paidAmount.toLocaleString()}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] text-muted-foreground">Remaining Balance</p>
                      <p className="font-mono font-bold text-sm text-amber-400">
                        ₹{partPayTargetMeta.remainingBalance.toLocaleString()}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label className="text-xs">Payment Date *</Label>
                    <Input
                      type="date"
                      value={partPayDate}
                      onChange={(e) => setPartPayDate(e.target.value)}
                      required
                      className="h-8 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Payment Mode *</Label>
                    <Select
                      value={partPayMode}
                      onValueChange={(val) => {
                        const m = val as "cash" | "bank" | "upi" | "split";
                        setPartPayMode(m);
                        if (m === "split") {
                          const total = Math.min(partPayTargetMeta.remainingBalance, parseFloat(partPayAmount) || partPayTargetMeta.remainingBalance);
                          const half = Math.round((total / 2) * 100) / 100;
                          setPartPayCashAmt(String(half));
                          setPartPayBankAmt(String(Math.round((total - half) * 100) / 100));
                        }
                      }}
                    >
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="cash">Cash in Hand</SelectItem>
                        <SelectItem value="bank">Bank Transfer</SelectItem>
                        <SelectItem value="upi">UPI</SelectItem>
                        <SelectItem value="split">Split (Part Cash + Part Bank Transfer)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                {partPayMode === "split" ? (
                  <div className="grid grid-cols-2 gap-3 p-3 rounded-lg border border-amber-500/25 bg-amber-500/5">
                    <div className="space-y-1">
                      <Label className="text-xs font-semibold text-emerald-400">Cash Portion (₹)</Label>
                      <Input
                        type="number"
                        min="0"
                        step="0.01"
                        value={partPayCashAmt}
                        onChange={(e) => setPartPayCashAmt(e.target.value)}
                        className="h-9 text-sm font-mono font-bold text-emerald-400"
                        placeholder="0"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs font-semibold text-blue-400">Bank Transfer Portion (₹)</Label>
                      <Input
                        type="number"
                        min="0"
                        step="0.01"
                        value={partPayBankAmt}
                        onChange={(e) => setPartPayBankAmt(e.target.value)}
                        className="h-9 text-sm font-mono font-bold text-blue-400"
                        placeholder="0"
                      />
                    </div>
                    <div className="col-span-2 flex items-center justify-between text-[11px] pt-1 border-t border-border/50">
                      <span className="text-muted-foreground">Total This Payment:</span>
                      <span className="font-mono font-bold text-foreground">
                        ₹{partPayNumericAmount.toLocaleString()}
                      </span>
                    </div>
                    {partPayNumericAmount > partPayTargetMeta.remainingBalance + 0.01 && (
                      <p className="col-span-2 text-[11px] text-rose-400">
                        Combined Cash + Bank (₹{partPayNumericAmount.toLocaleString()}) exceeds remaining balance of ₹{partPayTargetMeta.remainingBalance.toLocaleString()}.
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <Label className="text-xs">Amount to Pay (₹) *</Label>
                      <div className="flex items-center gap-1">
                        {[
                          { label: "25%", val: Math.round(partPayTargetMeta.remainingBalance * 0.25 * 100) / 100 },
                          { label: "50%", val: Math.round(partPayTargetMeta.remainingBalance * 0.5 * 100) / 100 },
                          { label: "Full", val: partPayTargetMeta.remainingBalance },
                        ].map((q) => (
                          <Button
                            key={q.label}
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => setPartPayAmount(String(q.val))}
                            className="h-6 px-2 text-[10px] cursor-pointer"
                          >
                            {q.label}
                          </Button>
                        ))}
                      </div>
                    </div>
                    <Input
                      type="number"
                      min="0.01"
                      max={partPayTargetMeta.remainingBalance}
                      step="0.01"
                      value={partPayAmount}
                      onChange={(e) => setPartPayAmount(e.target.value)}
                      required
                      className="h-9 text-sm font-mono font-bold text-emerald-400"
                      placeholder="e.g. 20000"
                    />
                    {partPayNumericAmount > partPayTargetMeta.remainingBalance + 0.01 && (
                      <p className="text-[11px] text-rose-400">
                        Amount cannot exceed remaining balance of ₹{partPayTargetMeta.remainingBalance.toLocaleString()}.
                      </p>
                    )}
                  </div>
                )}

                {(partPayMode === "bank" || partPayMode === "upi" || (partPayMode === "split" && partPayBankNumeric > 0)) && (
                  <div className="space-y-2 rounded-lg border border-sky-500/20 bg-sky-500/5 p-2.5">
                    {bankAccounts.length > 0 && (
                      <div className="space-y-1">
                        <Label className="text-[11px]">Bank / OD Account *</Label>
                        <Select value={partPayBankId} onValueChange={setPartPayBankId}>
                          <SelectTrigger className="h-8 text-xs">
                            <SelectValue placeholder="Select Bank Account" />
                          </SelectTrigger>
                          <SelectContent>
                            {bankAccounts.map((b) => (
                              <SelectItem key={b.id} value={b.id}>
                                {b.bank_name} • A/c: {b.account_no}{b.branch_name ? ` (${b.branch_name})` : ""} — ₹{Number(b.current_balance || 0).toLocaleString("en-IN")}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    )}
                    <p className="text-[10px] text-emerald-300/90 leading-snug">
                      Linked live: Cash portion automatically deducts <strong>Cash in Hand</strong>, and Bank portion automatically deducts the selected <strong>Bank / OD Account</strong> balance.
                    </p>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label className="text-xs">Ref / UTR / Cheque #</Label>
                    <Input
                      placeholder="Optional"
                      value={partPayRef}
                      onChange={(e) => setPartPayRef(e.target.value)}
                      className="h-8 text-xs font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Note / Description</Label>
                    <Input
                      placeholder="e.g. 1st installment"
                      value={partPayNote}
                      onChange={(e) => setPartPayNote(e.target.value)}
                      className="h-8 text-xs"
                    />
                  </div>
                </div>

                {/* Live Balance After Payment Preview */}
                <div className="p-3 rounded-lg border bg-background flex items-center justify-between">
                  <span className="text-muted-foreground">Balance After Payment:</span>
                  <div className="flex items-center gap-2">
                    <span
                      className={`font-mono font-bold text-sm ${
                        partPayBalanceAfter <= 0.005 ? "text-emerald-400" : "text-amber-400"
                      }`}
                    >
                      ₹{partPayBalanceAfter.toLocaleString()}
                    </span>
                    {partPayNumericAmount > 0 &&
                      partPayNumericAmount <= partPayTargetMeta.remainingBalance + 0.01 &&
                      partPayBalanceAfter <= 0.005 && (
                        <Badge variant="outline" className="border-emerald-500 text-emerald-400 bg-emerald-500/10 text-[10px]">
                          FULLY PAID
                        </Badge>
                      )}
                  </div>
                </div>
              </div>

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setPartPayTarget(null)}
                  className="h-8 text-xs"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={
                    partPaySaving ||
                    partPayNumericAmount <= 0 ||
                    partPayNumericAmount > partPayTargetMeta.remainingBalance + 0.01
                  }
                  className="bg-emerald-600 hover:bg-emerald-500 text-white h-8 text-xs cursor-pointer"
                >
                  {partPaySaving ? "Posting..." : "Confirm Part Payment"}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
