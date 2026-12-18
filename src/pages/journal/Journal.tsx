import { useState, useEffect, useMemo } from "react";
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
  BookOpen, PlusCircle, Trash2, CheckCircle2, AlertCircle, Ban, ChevronDown, ChevronRight, Pencil
} from "lucide-react";
import type { JournalEntry, Account, Voucher } from "@/lib/db/erp";
import { formatTdsJournalReference, formatTdsJournalTag } from "@/lib/db/erp";
import {
  getJournalEntries,
  insertJournalEntry,
  updateJournalEntry,
  cancelJournalEntry,
  deleteJournalEntry,
  getAccounts,
  getVouchers,
  applyVoucherSettlement,
  ensureTdsAccounts,
} from "@/lib/db/accounting";
import { getEntities, getTransactions, Entity, Transaction } from "@/lib/db/queries";
import { getSupabase } from "@/lib/supabase";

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
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [entities, setEntities] = useState<Entity[]>([]);
  const [vouchersList, setVouchersList] = useState<Voucher[]>([]);
  const [creditTxnsList, setCreditTxnsList] = useState<Transaction[]>([]);
  const [tdsAccounts, setTdsAccounts] = useState<{ tdsPayableId: string; tdsReceivableId: string }>({
    tdsPayableId: "acc_tds_payable",
    tdsReceivableId: "acc_tds_receivable",
  });
  const [expandedEntries, setExpandedEntries] = useState<Record<string, boolean>>({});

  // Modal State
  const [dialogOpen, setDialogOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editingJournal, setEditingJournal] = useState<JournalEntry | null>(null);
  const [journalMode, setJournalMode] = useState<"manual" | "tds">("manual");
  const [tdsKind, setTdsKind] = useState<"purchase" | "sales">("purchase");
  const [tdsPartyId, setTdsPartyId] = useState("");
  const [tdsBillKey, setTdsBillKey] = useState("");
  const [tdsRatePct, setTdsRatePct] = useState("1");
  const [tdsBaseAmount, setTdsBaseAmount] = useState("");
  const [tdsAmount, setTdsAmount] = useState("");
  const [entryDate, setEntryDate] = useState(() => new Date().toISOString().split("T")[0]);
  const [reference, setReference] = useState("");
  const [narration, setNarration] = useState("");
  const [lines, setLines] = useState<FormJournalLine[]>([emptyDebitLine(), emptyCreditLine()]);

  const loadData = () => {
    setLoading(true);
    ensureTdsAccounts()
      .then((tdsAccs) => {
        setTdsAccounts(tdsAccs);
        return Promise.all([
          getJournalEntries({ businessEntityId: selectedEntityId || undefined }),
          getAccounts(),
          getEntities(),
          getVouchers({ businessEntityId: selectedEntityId || undefined }),
          getTransactions(),
        ]);
      })
      .then(([jList, accList, entList, vList, txnList]) => {
        setEntries(jList);
        setAccounts(accList);
        setEntities(entList);
        setVouchersList(vList.filter((v) => v.status === "posted" && (v.voucher_type === "purchase" || v.voucher_type === "sales")));
        setCreditTxnsList(txnList.filter((t) => !t.custom_data?.is_credit_settlement && (t.total_amount || t.amount) > 0));
      })
      .catch(console.error)
      .finally(() => setLoading(false));
  };

  useEffect(loadData, [selectedEntityId, refreshTrigger]);

  const toggleExpand = (id: string) => {
    setExpandedEntries((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const tdsBillOptions = useMemo(() => {
    const targetVType = tdsKind === "purchase" ? "purchase" : "sales";
    const targetTType = tdsKind === "purchase" ? "OUT" : "IN";

    const vOpts = vouchersList
      .filter((v) => v.voucher_type === targetVType && (!tdsPartyId || v.party_entity_id === tdsPartyId))
      .map((v) => ({
        key: `voucher:${v.id}`,
        id: v.id,
        source: "voucher" as const,
        partyId: v.party_entity_id || "",
        partyName: v.party_entity_name || entities.find((e) => e.id === v.party_entity_id)?.name || "Party",
        billNumber: v.voucher_number,
        baseAmount: Number(v.subtotal || v.total_amount || 0),
        balanceDue: Number(v.balance_due || 0),
        date: v.voucher_date,
      }));

    const tOpts = creditTxnsList
      .filter((t) => t.type === targetTType && (!tdsPartyId || t.entity_id === tdsPartyId) && t.entity_id)
      .map((t) => ({
        key: `transaction:${t.id}`,
        id: t.id,
        source: "transaction" as const,
        partyId: t.entity_id || "",
        partyName: t.entity_name || entities.find((e) => e.id === t.entity_id)?.name || "Party",
        billNumber: t.reference || t.custom_data?.bill_number || (t.custom_data?.is_opening_balance ? "OPENING BAL" : `TXN-${t.id.slice(-4)}`),
        baseAmount: Number(t.total_amount || t.amount || 0),
        balanceDue: Number(t.balance_due || 0),
        date: t.date,
      }));

    return [...vOpts, ...tOpts].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [tdsKind, tdsPartyId, vouchersList, creditTxnsList, entities]);

  const applyTdsTemplateLines = (
    kind: "purchase" | "sales",
    partyName: string,
    billNo: string,
    tdsAmtNum: number,
    metaTag: string
  ) => {
    if (tdsAmtNum <= 0) return;
    if (kind === "purchase") {
      setLines([
        {
          id: `jl_${Date.now()}_d`,
          account_id: "acc_payable",
          debit_amount: tdsAmtNum,
          credit_amount: 0,
          narration: `TDS Cut on Purchase Bill ${billNo} (${partyName})`,
        },
        {
          id: `jl_${Date.now()}_c`,
          account_id: tdsAccounts.tdsPayableId,
          debit_amount: 0,
          credit_amount: tdsAmtNum,
          narration: `TDS Payable — ${billNo}`,
        },
      ]);
      setNarration(`TDS deducted against Purchase Bill ${billNo} (${partyName}) ${metaTag}`);
    } else {
      setLines([
        {
          id: `jl_${Date.now()}_d`,
          account_id: tdsAccounts.tdsReceivableId,
          debit_amount: tdsAmtNum,
          credit_amount: 0,
          narration: `TDS Cut by ${partyName} on Sales Bill ${billNo}`,
        },
        {
          id: `jl_${Date.now()}_c`,
          account_id: "acc_receivable",
          debit_amount: 0,
          credit_amount: tdsAmtNum,
          narration: `Sales Receivable TDS Adjustment — ${billNo}`,
        },
      ]);
      setNarration(`TDS Receivable against Sales Bill ${billNo} (${partyName}) ${metaTag}`);
    }
  };

  const handleTdsBillSelect = (billKey: string) => {
    setTdsBillKey(billKey);
    const opt = tdsBillOptions.find((b) => b.key === billKey);
    if (!opt) return;
    if (opt.partyId) setTdsPartyId(opt.partyId);
    setTdsBaseAmount(String(opt.baseAmount));
    const rate = parseFloat(tdsRatePct) || 0;
    const calcTds = Math.round(((opt.baseAmount * rate) / 100) * 100) / 100;
    setTdsAmount(calcTds > 0 ? String(calcTds) : "");
    const refStr = formatTdsJournalReference({
      kind: tdsKind,
      partyId: opt.partyId,
      partyName: opt.partyName,
      billId: opt.id,
      billNumber: opt.billNumber,
      billSource: opt.source,
    });
    setReference(refStr);
    const tag = formatTdsJournalTag({
      kind: tdsKind,
      partyId: opt.partyId,
      partyName: opt.partyName,
      billId: opt.id,
      billNumber: opt.billNumber,
      billSource: opt.source,
    });
    if (calcTds > 0) applyTdsTemplateLines(tdsKind, opt.partyName, opt.billNumber, calcTds, tag);
  };

  const openNewJournal = () => {
    if (!selectedEntityId) {
      alert("Please select an Operating Business Entity from the top header.");
      return;
    }
    setEditingJournal(null);
    setJournalMode("manual");
    setTdsKind("purchase");
    setTdsPartyId("");
    setTdsBillKey("");
    setTdsRatePct("1");
    setTdsBaseAmount("");
    setTdsAmount("");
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

        // If TDS against Purchase/Sales bill, automatically reduce the open bill balance
        if (journalMode === "tds" && tdsBillKey) {
          const pickedOpt = tdsBillOptions.find((b) => b.key === tdsBillKey);
          const settleAmt = totalDebit;
          if (pickedOpt && settleAmt > 0) {
            if (pickedOpt.source === "voucher") {
              await applyVoucherSettlement(pickedOpt.id, settleAmt);
            } else {
              const supabase = getSupabase();
              const { data: txRows } = await supabase.from("transactions").select("*").eq("id", pickedOpt.id).limit(1);
              if (txRows && txRows.length > 0) {
                const txn = txRows[0];
                const total = Number(txn.total_amount ?? txn.amount) || 0;
                const curPaid = Number(txn.paid_amount ?? 0);
                const newPaid = Math.min(total, Math.round((curPaid + settleAmt) * 100) / 100);
                const newBal = Math.max(0, Math.round((total - newPaid) * 100) / 100);
                await supabase.from("transactions").update({
                  paid_amount: newPaid,
                  balance_due: newBal,
                  credit_status: newBal <= 0 ? "PAID" : "PARTIAL",
                }).eq("id", txn.id);
              }
            }
          }
        }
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

      <Card>
        <CardHeader>
          <CardTitle>Journal Entry Register</CardTitle>
          <CardDescription>Click any row to view its line-by-line debit and credit accounts.</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10"></TableHead>
                <TableHead>Date</TableHead>
                <TableHead>Reference</TableHead>
                <TableHead>Narration</TableHead>
                <TableHead className="text-right">Debit Total (₹)</TableHead>
                <TableHead className="text-right">Credit Total (₹)</TableHead>
                <TableHead>Balanced</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {entries.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={9} className="text-center py-8 text-muted-foreground text-sm">
                    No journal entries recorded. Click "New Journal Entry" to log manual accounting adjustments.
                  </TableCell>
                </TableRow>
              ) : (
                entries.map((j) => {
                  const isExpanded = Boolean(expandedEntries[j.id]);
                  return (
                    <>
                      <TableRow
                        key={j.id}
                        className="hover:bg-muted/40 cursor-pointer"
                        onClick={() => toggleExpand(j.id)}
                      >
                        <TableCell>
                          <Button variant="ghost" size="icon" className="h-6 w-6">
                            {isExpanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                          </Button>
                        </TableCell>
                        <TableCell className="text-xs font-mono">{new Date(j.entry_date).toLocaleDateString()}</TableCell>
                        <TableCell className="text-xs font-mono text-muted-foreground">{j.reference || "—"}</TableCell>
                        <TableCell className="text-xs font-semibold max-w-[260px] truncate">{j.narration}</TableCell>
                        <TableCell className="text-right font-bold text-xs">
                          ₹{Number(j.total_debit).toLocaleString()}
                        </TableCell>
                        <TableCell className="text-right font-bold text-xs">
                          ₹{Number(j.total_credit).toLocaleString()}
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
                          <TableCell colSpan={9} className="p-4">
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
                          </TableCell>
                        </TableRow>
                      )}
                    </>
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
                <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-muted border">
                  <button
                    type="button"
                    onClick={() => setJournalMode("manual")}
                    className={`py-1.5 rounded text-xs font-semibold transition-colors cursor-pointer ${
                      journalMode === "manual" ? "bg-background shadow text-foreground" : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    Standard General Journal
                  </button>
                  <button
                    type="button"
                    onClick={() => setJournalMode("tds")}
                    className={`py-1.5 rounded text-xs font-semibold transition-colors cursor-pointer ${
                      journalMode === "tds" ? "bg-amber-600 shadow text-white" : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    TDS Against Purchase / Sales Bill
                  </button>
                </div>
              )}

              {journalMode === "tds" && !editingJournal && (
                <div className="p-3 rounded-lg border border-amber-500/35 bg-amber-500/5 space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <Label className="text-[11px] font-semibold">TDS Direction</Label>
                      <Select
                        value={tdsKind}
                        onValueChange={(v: "purchase" | "sales") => {
                          setTdsKind(v);
                          setTdsBillKey("");
                        }}
                      >
                        <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="purchase">TDS on Purchase Bill (Deducted by Us)</SelectItem>
                          <SelectItem value="sales">TDS on Sales Bill (Cut by Customer)</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[11px] font-semibold">Party (Supplier / Customer)</Label>
                      <Select
                        value={tdsPartyId || "ALL"}
                        onValueChange={(v) => {
                          setTdsPartyId(v === "ALL" ? "" : v);
                          setTdsBillKey("");
                        }}
                      >
                        <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="All Parties" /></SelectTrigger>
                        <SelectContent searchable searchPlaceholder="Search party...">
                          <SelectItem value="ALL">-- All Parties --</SelectItem>
                          {entities.map((ent) => (
                            <SelectItem key={ent.id} value={ent.id}>{ent.name} ({ent.type})</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <Label className="text-[11px] font-semibold">
                      Select {tdsKind === "purchase" ? "Purchase Bill" : "Sales Bill"} *
                    </Label>
                    <Select value={tdsBillKey} onValueChange={handleTdsBillSelect}>
                      <SelectTrigger className="h-8 text-xs bg-background"><SelectValue placeholder="Pick bill to deduct/record TDS against..." /></SelectTrigger>
                      <SelectContent searchable searchPlaceholder="Search bill # or party...">
                        {tdsBillOptions.map((opt) => (
                          <SelectItem key={opt.key} value={opt.key}>
                            {opt.billNumber} • {opt.partyName} • Total ₹{opt.baseAmount.toLocaleString()} (Due ₹{opt.balanceDue.toLocaleString()})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="grid grid-cols-3 gap-2.5">
                    <div className="space-y-1">
                      <Label className="text-[11px]">Bill Base Amt (₹)</Label>
                      <Input
                        type="number"
                        step="0.01"
                        value={tdsBaseAmount}
                        onChange={(e) => {
                          const base = e.target.value;
                          setTdsBaseAmount(base);
                          const calc = Math.round(((parseFloat(base) || 0) * (parseFloat(tdsRatePct) || 0) / 100) * 100) / 100;
                          setTdsAmount(calc > 0 ? String(calc) : "");
                          const opt = tdsBillOptions.find((b) => b.key === tdsBillKey);
                          if (calc > 0 && opt) {
                            const tag = formatTdsJournalTag({ kind: tdsKind, partyId: opt.partyId, partyName: opt.partyName, billId: opt.id, billNumber: opt.billNumber, billSource: opt.source });
                            applyTdsTemplateLines(tdsKind, opt.partyName, opt.billNumber, calc, tag);
                          }
                        }}
                        className="h-8 text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[11px]">TDS Rate %</Label>
                      <Input
                        type="number"
                        step="0.1"
                        value={tdsRatePct}
                        onChange={(e) => {
                          const rate = e.target.value;
                          setTdsRatePct(rate);
                          const calc = Math.round(((parseFloat(tdsBaseAmount) || 0) * (parseFloat(rate) || 0) / 100) * 100) / 100;
                          setTdsAmount(calc > 0 ? String(calc) : "");
                          const opt = tdsBillOptions.find((b) => b.key === tdsBillKey);
                          if (calc > 0 && opt) {
                            const tag = formatTdsJournalTag({ kind: tdsKind, partyId: opt.partyId, partyName: opt.partyName, billId: opt.id, billNumber: opt.billNumber, billSource: opt.source });
                            applyTdsTemplateLines(tdsKind, opt.partyName, opt.billNumber, calc, tag);
                          }
                        }}
                        className="h-8 text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[11px]">TDS Cut Amount (₹)</Label>
                      <Input
                        type="number"
                        step="0.01"
                        value={tdsAmount}
                        onChange={(e) => {
                          const amtStr = e.target.value;
                          setTdsAmount(amtStr);
                          const num = parseFloat(amtStr) || 0;
                          const opt = tdsBillOptions.find((b) => b.key === tdsBillKey);
                          if (num > 0 && opt) {
                            const tag = formatTdsJournalTag({ kind: tdsKind, partyId: opt.partyId, partyName: opt.partyName, billId: opt.id, billNumber: opt.billNumber, billSource: opt.source });
                            applyTdsTemplateLines(tdsKind, opt.partyName, opt.billNumber, num, tag);
                          }
                        }}
                        className="h-8 text-xs font-bold text-amber-300"
                      />
                    </div>
                  </div>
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
    </div>
  );
}
