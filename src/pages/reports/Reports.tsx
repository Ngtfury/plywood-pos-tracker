import { localDay, dayBoundary } from "@/lib/dates";
import { useState, useEffect, useMemo } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useStore } from "@/store";
import { BusinessEntitySelector } from "@/components/erp/BusinessEntitySelector";
import { IosLoadingView } from "@/components/ui/IosSpinner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  Download, TrendingUp, DollarSign, Package, UserCheck, BookOpen, Users, Printer, ExternalLink
} from "lucide-react";
import type { StockBalance, ProductionEntry, Voucher, SalaryRecord, JournalEntry } from "@/lib/db/erp";
import { parseTdsJournalTag } from "@/lib/db/erp";
import {
  getStockBalances,
} from "@/lib/db/inventory";
import {
  getProductionEntries,
} from "@/lib/db/production";
import {
  getVouchers,
  getSalaryRecords,
  getPnlSummary,
  getJournalEntries,
} from "@/lib/db/accounting";
import {
  getTransactions,
  getEntityCreditLedgers,
  Transaction,
  EntityCreditLedger,
} from "@/lib/db/queries";

type ReportCategory = "DAYBOOK" | "PARTY_ACCOUNT" | "ACCOUNTING" | "INVENTORY" | "TRANSACTIONS" | "SALARY";

interface DaybookRow {
  id: string;
  date: string;
  particulars: string;
  voucherType: string;
  filterKey: string;
  voucherNumber: string;
  modeOrMeta: string;
  debit: number;
  credit: number;
  route: string;
}

export function Reports() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const selectedEntityId = useStore((s) => s.selectedBusinessEntityId);
  const refreshTrigger = useStore((s) => s.refreshTrigger);

  const [loading, setLoading] = useState(true);
  const [activeCategory, setActiveCategory] = useState<ReportCategory>(() => {
    const tab = (searchParams.get("tab") || "").toLowerCase();
    if (tab === "party" || tab === "account") return "PARTY_ACCOUNT";
    return "DAYBOOK";
  });

  useEffect(() => {
    const tab = (searchParams.get("tab") || "").toLowerCase();
    if (tab === "daybook") setActiveCategory("DAYBOOK");
    else if (tab === "party" || tab === "account") setActiveCategory("PARTY_ACCOUNT");
  }, [searchParams]);

  // Date filters
  const [fromDate, setFromDate] = useState(() => {
    const d = new Date();
    d.setDate(1); // 1st of current month
    return localDay(d);
  });
  const [toDate, setToDate] = useState(() => localDay());

  // Daybook & Party Account filters
  const [daybookTypeFilter, setDaybookTypeFilter] = useState<string>("ALL");
  const [daybookSearch, setDaybookSearch] = useState<string>("");
  const [selectedPartyLedgerId, setSelectedPartyLedgerId] = useState<string>("");

  // Data sets
  const [stockBalances, setStockBalances] = useState<StockBalance[]>([]);
  const [productionRuns, setProductionRuns] = useState<ProductionEntry[]>([]);
  const [vouchers, setVouchers] = useState<Voucher[]>([]);
  const [journals, setJournals] = useState<JournalEntry[]>([]);
  const [quickTxns, setQuickTxns] = useState<Transaction[]>([]);
  const [partyLedgers, setPartyLedgers] = useState<EntityCreditLedger[]>([]);
  const [salaryRecords, setSalaryRecords] = useState<SalaryRecord[]>([]);
  const [pnl, setPnl] = useState<{ totalSales: number; totalPurchase: number; totalExpenses: number; grossProfit: number; netProfit: number }>({
    totalSales: 0,
    totalPurchase: 0,
    totalExpenses: 0,
    grossProfit: 0,
    netProfit: 0,
  });

  const loadData = () => {
    setLoading(true);
    Promise.all([
      getStockBalances(selectedEntityId || undefined),
      getProductionEntries({
        businessEntityId: selectedEntityId || undefined,
        fromDate: dayBoundary(fromDate),
        toDate: dayBoundary(toDate,true),
      }),
      getVouchers({
        businessEntityId: selectedEntityId || undefined,
        fromDate: dayBoundary(fromDate),
        toDate: dayBoundary(toDate,true),
      }),
      getSalaryRecords({
        businessEntityId: selectedEntityId || undefined,
      }),
      getPnlSummary({
        businessEntityId: selectedEntityId || undefined,
        fromDate: dayBoundary(fromDate),
        toDate: dayBoundary(toDate,true),
      }),
      getJournalEntries({
        businessEntityId: selectedEntityId || undefined,
        fromDate: dayBoundary(fromDate),
        toDate: dayBoundary(toDate,true),
        status: "posted",
      }),
      getTransactions(),
      getEntityCreditLedgers("ALL",selectedEntityId),
    ])
      .then(([sb, pr, vch, sal, pnlRes, jrns, txns, pLedgers]) => {
        setStockBalances(sb);
        setProductionRuns(pr);
        setVouchers(vch);
        setSalaryRecords(sal.filter(s=>(!fromDate || localDay(s.voucher_date)>=fromDate) && (!toDate || localDay(s.voucher_date)<=toDate)));
        setPnl(pnlRes);
        const generated = new Set([...vch.map(v=>v.journal_entry_id), ...sal.map(s=>s.booking_journal_id)]);
        setJournals(jrns.filter(j=>!generated.has(j.id) && !sal.some(s=>s.id===j.reference)));
        setQuickTxns(
          txns.filter((t) => {
            const d = localDay(t.date);
            if (fromDate && d < fromDate) return false;
            if (toDate && d > toDate) return false;
            if (selectedEntityId && t.business_entity_id && t.business_entity_id !== selectedEntityId) return false;
            return true;
          })
        );
        setPartyLedgers(pLedgers);
        if (!selectedPartyLedgerId && pLedgers.length > 0) {
          setSelectedPartyLedgerId(pLedgers[0].entity.id);
        }
      })
      .catch(err=>alert("Could not load reports. Figures may be out of date. "+err.message))
      .finally(() => setLoading(false));
  };

  useEffect(loadData, [selectedEntityId, fromDate, toDate, refreshTrigger]);

  // Export CSV Helper
  const handleExportCsv = (title: string, headers: string[], rows: (string | number)[][]) => {
    const csvContent =
      "\uFEFF" +
      [headers.join(","), ...rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","))].join("\n");
    const encodedUri = URL.createObjectURL(new Blob([csvContent],{type:"text/csv;charset=utf-8"}));
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `${title.toLowerCase().replace(/\s+/g, "_")}_${localDay()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(()=>URL.revokeObjectURL(encodedUri),1000);
  };

  const grossProfitMargin = useMemo(() => {
    if (pnl.totalSales <= 0) return 0;
    return Math.round((pnl.grossProfit / pnl.totalSales) * 1000) / 10;
  }, [pnl]);

  const netProfitMargin = useMemo(() => {
    if (pnl.totalSales <= 0) return 0;
    return Math.round((pnl.netProfit / pnl.totalSales) * 1000) / 10;
  }, [pnl]);

  // Unified TallyPrime-style Daybook across all vouchers, TDS journals, quick txns, production, and salary
  const daybookRows = useMemo<DaybookRow[]>(() => {
    const rows: DaybookRow[] = [];

    for (const v of vouchers) {
      const amt = Number(v.total_amount) || 0;
      const isInflow = v.voucher_type === "sales" || v.voucher_type === "receipt";
      const routeMap: Record<string, string> = {
        sales: "/vouchers/sales",
        purchase: "/vouchers/purchase",
        receipt: "/vouchers/receipt",
        payment: "/vouchers/payment",
        expense: "/vouchers/expense",
      };
      rows.push({
        id: `db_v_${v.id}`,
        date: v.voucher_date,
        particulars: `${v.party_entity_name || v.narration || v.voucher_type.toUpperCase()}`,
        voucherType: v.voucher_type.charAt(0).toUpperCase() + v.voucher_type.slice(1),
        filterKey: v.voucher_type,
        voucherNumber: v.voucher_number,
        modeOrMeta: `${(v.payment_method || "cash").toUpperCase()}${v.balance_due > 0 ? ` • Due ₹${Number(v.balance_due).toLocaleString()}` : ""}`,
        debit: isInflow ? amt : 0,
        credit: !isInflow ? amt : 0,
        route: routeMap[v.voucher_type] || "/reports",
      });
    }

    for (const j of journals) {
      const tdsMeta = parseTdsJournalTag(j.narration);
      const amt = Number(j.total_debit) || 0;
      rows.push({
        id: `db_j_${j.id}`,
        date: j.entry_date,
        particulars: tdsMeta
          ? `TDS (${tdsMeta.kind.toUpperCase()}) — ${tdsMeta.partyName}`
          : (j.narration || "General Journal Entry").replace(/\[TDS\|[^\]]*\]/g, "").trim(),
        voucherType: tdsMeta ? "TDS Journal" : "Journal",
        filterKey: "journal",
        voucherNumber: j.reference || tdsMeta?.billNumber || `JV-${j.id.slice(-5)}`,
        modeOrMeta: (j.lines || []).map((l) => l.account_name || l.account_id).slice(0, 2).join(" / "),
        debit: amt,
        credit: amt,
        route: "/journal",
      });
    }

    for (const t of quickTxns) {
      const amt = Number(t.total_amount || t.amount) || 0;
      const itemLabel = t.custom_data?.product_name
        ? ` • ${t.custom_data?.brand ? `[${t.custom_data.brand}] ` : ""}${t.custom_data.product_name}${t.quantity ? ` (${t.quantity})` : ""}`
        : "";
      rows.push({
        id: `db_t_${t.id}`,
        date: t.date,
        particulars: `${t.entity_name || t.category_name || "Cashflow"}${itemLabel}`,
        voucherType: t.type === "IN" ? "Quick Income" : "Quick Expense",
        filterKey: t.type === "IN" ? "quick_in" : "quick_out",
        voucherNumber: t.reference || t.custom_data?.bill_number || `TXN-${t.id.slice(-5)}`,
        modeOrMeta: `${(t.custom_data?.payment_method || "cash_only").replace(/_/g, " ")}${t.notes ? ` • ${t.notes}` : ""}`,
        debit: t.type === "IN" ? amt : 0,
        credit: t.type === "OUT" ? amt : 0,
        route: "/transactions",
      });
    }

    for (const p of productionRuns) {
      rows.push({
        id: `db_p_${p.id}`,
        date: p.production_date,
        particulars: `Production: ${p.plywood_product_name || "Plywood"} (${p.sheets_produced} pcs / ${p.sqft_produced} sqft)`,
        voucherType: "Production",
        filterKey: "production",
        voucherNumber: `PRD-${p.id.slice(-5)}`,
        modeOrMeta: p.notes || "Batch Production",
        debit: 0,
        credit: 0,
        route: "/production",
      });
    }

    for (const s of salaryRecords) {
      const sDate = localDay(s.voucher_date);
      if ((fromDate && sDate < fromDate) || (toDate && sDate > toDate)) continue;
      rows.push({
        id: `db_s_${s.id}`,
        date: s.voucher_date,
        particulars: `Salary: ${s.payee_name} (${s.salary_month})`,
        voucherType: "Salary",
        filterKey: "salary",
        voucherNumber: s.salary_month,
        modeOrMeta: `${(s.salary_frequency || "monthly").toUpperCase()} • ${s.status.toUpperCase()}`,
        debit: 0,
        credit: Number(s.paid_amount || s.booked_amount) || 0,
        route: "/salary",
      });
    }

    return rows
      .filter((r) => {
        if (daybookTypeFilter !== "ALL" && r.filterKey !== daybookTypeFilter) return false;
        if (daybookSearch.trim()) {
          const q = daybookSearch.toLowerCase();
          return (
            r.particulars.toLowerCase().includes(q) ||
            r.voucherNumber.toLowerCase().includes(q) ||
            r.voucherType.toLowerCase().includes(q) ||
            r.modeOrMeta.toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [vouchers, journals, quickTxns, productionRuns, salaryRecords, daybookTypeFilter, daybookSearch, fromDate, toDate]);

  const activePartyLedger = useMemo(
    () => partyLedgers.find((l) => l.entity.id === selectedPartyLedgerId) || partyLedgers[0] || null,
    [partyLedgers, selectedPartyLedgerId]
  );

  if (loading) {
    return (
      <div className="space-y-6">
        <div>
          <h2 className="text-3xl font-bold tracking-tight">Business Reports &amp; Financial Statements</h2>
        </div>
        <IosLoadingView text="Compiling financial &amp; inventory reports..." minHeight="360px" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header & Global Filters */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-3xl font-bold tracking-tight">Business Reports &amp; Financials</h2>
          <p className="text-muted-foreground mt-1">
            Consolidated P&amp;L, Trial Balance, Stock Ledger, Sales/Purchase Registers, and Salary Registers.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <BusinessEntitySelector />
          <div className="flex items-center gap-1.5 bg-card border rounded-lg p-1 text-xs">
            <span className="text-muted-foreground px-1">Period:</span>
            <Input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="h-7 text-xs w-32 border-none bg-muted/40"
            />
            <span className="text-muted-foreground">to</span>
            <Input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="h-7 text-xs w-32 border-none bg-muted/40"
            />
          </div>
        </div>
      </div>

      {/* Report Categories Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b pb-2">
        <Button
          size="sm"
          variant={activeCategory === "DAYBOOK" ? "default" : "outline"}
          onClick={() => setActiveCategory("DAYBOOK")}
          className="h-8 text-xs cursor-pointer font-medium"
        >
          <BookOpen className="h-3.5 w-3.5 mr-1.5" /> Daybook (All)
        </Button>
        <Button
          size="sm"
          variant={activeCategory === "PARTY_ACCOUNT" ? "default" : "outline"}
          onClick={() => setActiveCategory("PARTY_ACCOUNT")}
          className="h-8 text-xs cursor-pointer font-medium"
        >
          <Users className="h-3.5 w-3.5 mr-1.5" /> Unified Party Account (Bills, Receipts &amp; TDS)
        </Button>
        <Button
          size="sm"
          variant={activeCategory === "ACCOUNTING" ? "default" : "outline"}
          onClick={() => setActiveCategory("ACCOUNTING")}
          className="h-8 text-xs cursor-pointer font-medium"
        >
          <TrendingUp className="h-3.5 w-3.5 mr-1.5" /> Profit &amp; Loss &amp; Financials
        </Button>
        <Button
          size="sm"
          variant={activeCategory === "INVENTORY" ? "default" : "outline"}
          onClick={() => setActiveCategory("INVENTORY")}
          className="h-8 text-xs cursor-pointer font-medium"
        >
          <Package className="h-3.5 w-3.5 mr-1.5" /> Inventory &amp; Production
        </Button>
        <Button
          size="sm"
          variant={activeCategory === "TRANSACTIONS" ? "default" : "outline"}
          onClick={() => setActiveCategory("TRANSACTIONS")}
          className="h-8 text-xs cursor-pointer font-medium"
        >
          <DollarSign className="h-3.5 w-3.5 mr-1.5" /> Sales &amp; Purchase Registers
        </Button>
        <Button
          size="sm"
          variant={activeCategory === "SALARY" ? "default" : "outline"}
          onClick={() => setActiveCategory("SALARY")}
          className="h-8 text-xs cursor-pointer font-medium"
        >
          <UserCheck className="h-3.5 w-3.5 mr-1.5" /> Salary &amp; Payroll Register
        </Button>
      </div>

      {/* SECTION 0: TALLY-STYLE DAYBOOK (ALL VOUCHERS & ENTRIES) */}
      {activeCategory === "DAYBOOK" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-card p-3 rounded-lg border">
            <div className="flex flex-wrap items-center gap-2 flex-1">
              <Input
                placeholder="Search party, voucher #, bill #, mode..."
                value={daybookSearch}
                onChange={(e) => setDaybookSearch(e.target.value)}
                className="h-8 text-xs w-60"
              />
              <Select value={daybookTypeFilter} onValueChange={setDaybookTypeFilter}>
                <SelectTrigger className="h-8 text-xs w-44">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All Voucher Types</SelectItem>
                  <SelectItem value="sales">Sales Vouchers</SelectItem>
                  <SelectItem value="purchase">Purchase Vouchers</SelectItem>
                  <SelectItem value="receipt">Receipt Vouchers</SelectItem>
                  <SelectItem value="payment">Payment Vouchers</SelectItem>
                  <SelectItem value="expense">Expense Vouchers</SelectItem>
                  <SelectItem value="journal">Journal &amp; TDS Cuts</SelectItem>
                  <SelectItem value="quick_in">Quick Income</SelectItem>
                  <SelectItem value="quick_out">Quick Expense</SelectItem>
                  <SelectItem value="production">Production Batches</SelectItem>
                  <SelectItem value="salary">Salary &amp; Payroll</SelectItem>
                </SelectContent>
              </Select>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  const today = localDay();
                  setFromDate(today);
                  setToDate(today);
                }}
                className="h-8 text-xs"
              >
                Today Only (F2)
              </Button>
            </div>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => window.print()}
                className="h-8 text-xs cursor-pointer"
              >
                <Printer className="h-3.5 w-3.5 mr-1.5" /> Print Daybook
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  handleExportCsv(
                    "Daybook_All",
                    ["Date", "Particulars", "Voucher Type", "Voucher / Bill #", "Details", "Debit / Inflow", "Credit / Outflow"],
                    daybookRows.map((r) => [
                      new Date(r.date).toLocaleDateString(),
                      r.particulars,
                      r.voucherType,
                      r.voucherNumber,
                      r.modeOrMeta,
                      r.debit,
                      r.credit,
                    ])
                  )
                }
                className="h-8 text-xs cursor-pointer"
              >
                <Download className="h-3.5 w-3.5 mr-1.5" /> Export Daybook (CSV)
              </Button>
            </div>
          </div>

          <Card className="print-report">
            <CardHeader className="py-3 px-4 border-b flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-base">Daybook — All Vouchers &amp; Transactions ({fromDate} to {toDate})</CardTitle>
                <CardDescription className="text-xs">
                  Consolidated chronological register of Sales, Purchase, Receipt, Payment, TDS Journals, Quick Entries, Production &amp; Salary.
                </CardDescription>
              </div>
              <Badge variant="outline" className="font-mono text-xs">{daybookRows.length} entries</Badge>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Particulars</TableHead>
                    <TableHead>Vch Type</TableHead>
                    <TableHead>Vch / Bill #</TableHead>
                    <TableHead>Mode / Narration</TableHead>
                    <TableHead className="text-right">Debit / Inflow (₹)</TableHead>
                    <TableHead className="text-right">Credit / Outflow (₹)</TableHead>
                    <TableHead className="text-right w-20">Open</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {daybookRows.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={8} className="text-center py-8 text-muted-foreground text-xs">
                        No vouchers or entries found in this date range.
                      </TableCell>
                    </TableRow>
                  ) : (
                    daybookRows.map((row) => (
                      <TableRow key={row.id} className="text-xs hover:bg-muted/40">
                        <TableCell>{new Date(row.date).toLocaleDateString()}</TableCell>
                        <TableCell className="font-medium max-w-[220px] truncate" title={row.particulars}>
                          {row.particulars}
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline" className="text-[10px]">
                            {row.voucherType}
                          </Badge>
                        </TableCell>
                        <TableCell className="font-mono font-semibold text-blue-300">{row.voucherNumber}</TableCell>
                        <TableCell className="text-muted-foreground max-w-[220px] truncate" title={row.modeOrMeta}>
                          {row.modeOrMeta}
                        </TableCell>
                        <TableCell className="text-right font-mono font-semibold text-emerald-400">
                          {row.debit > 0 ? `₹${row.debit.toLocaleString()}` : "—"}
                        </TableCell>
                        <TableCell className="text-right font-mono font-semibold text-rose-400">
                          {row.credit > 0 ? `₹${row.credit.toLocaleString()}` : "—"}
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => navigate(row.route)}
                            className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
                            title="Open module to alter/inspect"
                          >
                            <ExternalLink className="h-3 w-3" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>
      )}

      {/* SECTION 0B: UNIFIED PARTY ACCOUNT (ALL IN ONE ACCOUNT: RECEIPTS, CASH PAYMENTS, TDS CUTS, OPENING BAL) */}
      {activeCategory === "PARTY_ACCOUNT" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-card p-3 rounded-lg border">
            <div className="flex items-center gap-3 flex-1 min-w-[260px]">
              <span className="text-xs font-semibold">Select Party Account:</span>
              <Select value={activePartyLedger?.entity.id || ""} onValueChange={setSelectedPartyLedgerId}>
                <SelectTrigger className="h-8 text-xs max-w-sm">
                  <SelectValue placeholder="Choose customer or supplier..." />
                </SelectTrigger>
                <SelectContent searchable searchPlaceholder="Search party name...">
                  {partyLedgers.map((l) => (
                    <SelectItem key={l.entity.id} value={l.entity.id}>
                      {l.entity.name} ({l.entity.type}) — Dr ₹{l.totalReceivable.toLocaleString()} / Cr ₹{l.totalPayable.toLocaleString()}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {activePartyLedger && (
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  handleExportCsv(
                    `Party_Account_${activePartyLedger.entity.name}`,
                    ["Date", "Voucher / Type", "Bill #", "Particulars", "Debit (Dr)", "Credit (Cr)"],
                    (activePartyLedger.unifiedEntries || []).map((e) => [
                      new Date(e.date).toLocaleDateString(),
                      e.sourceLabel,
                      e.billNumber || "",
                      e.narration,
                      e.debit,
                      e.credit,
                    ])
                  )
                }
                className="h-8 text-xs cursor-pointer"
              >
                <Download className="h-3.5 w-3.5 mr-1.5" /> Export Account (CSV)
              </Button>
            )}
          </div>

          {activePartyLedger ? (
            <Card>
              <CardHeader className="py-3 px-4 border-b flex flex-row items-center justify-between">
                <div>
                  <CardTitle className="text-base">{activePartyLedger.entity.name} — Unified Account Ledger</CardTitle>
                  <CardDescription className="text-xs">
                    Single combined account containing Opening Balance, Sales/Purchase Vouchers, Receipt Vouchers, Cash/Bank Payments &amp; TDS Cuts.
                  </CardDescription>
                </div>
                <div className="flex items-center gap-3 text-xs font-mono">
                  <span className="text-emerald-400 font-semibold">Receivable: ₹{activePartyLedger.totalReceivable.toLocaleString()}</span>
                  <span className="text-rose-400 font-semibold">Payable: ₹{activePartyLedger.totalPayable.toLocaleString()}</span>
                </div>
              </CardHeader>
              <CardContent className="p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead>Entry Type</TableHead>
                      <TableHead>Bill #</TableHead>
                      <TableHead>Particulars / TDS Details</TableHead>
                      <TableHead className="text-right">Debit (Dr ₹)</TableHead>
                      <TableHead className="text-right">Credit (Cr ₹)</TableHead>
                      <TableHead className="text-right">Balance</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(activePartyLedger.unifiedEntries || []).length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={7} className="text-center py-8 text-muted-foreground text-xs">
                          No entries found for this party account.
                        </TableCell>
                      </TableRow>
                    ) : (() => {
                      let runBal = 0;
                      return (activePartyLedger.unifiedEntries || []).map((entry) => {
                        runBal = Math.round((runBal + entry.debit - entry.credit) * 100) / 100;
                        return (
                          <TableRow key={entry.id} className="text-xs">
                            <TableCell>{new Date(entry.date).toLocaleDateString()}</TableCell>
                            <TableCell>
                              <Badge variant="outline" className="text-[10px]">
                                {entry.sourceLabel}
                              </Badge>
                            </TableCell>
                            <TableCell className="font-mono text-blue-300">{entry.billNumber || "—"}</TableCell>
                            <TableCell className="text-muted-foreground">{entry.narration}</TableCell>
                            <TableCell className="text-right font-mono text-emerald-400">
                              {entry.debit > 0 ? `₹${entry.debit.toLocaleString()}` : "—"}
                            </TableCell>
                            <TableCell className="text-right font-mono text-rose-400">
                              {entry.credit > 0 ? `₹${entry.credit.toLocaleString()}` : "—"}
                            </TableCell>
                            <TableCell className="text-right font-mono font-semibold">
                              ₹{Math.abs(runBal).toLocaleString()} {runBal >= 0 ? "Dr" : "Cr"}
                            </TableCell>
                          </TableRow>
                        );
                      });
                    })()}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          ) : (
            <Card>
              <CardContent className="py-8 text-center text-xs text-muted-foreground">
                No party accounts with transactions or vouchers found yet.
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {/* SECTION 1: ACCOUNTING & P&L */}
      {activeCategory === "ACCOUNTING" && (
        <div className="space-y-6">
          {/* Executive P&L Cards */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground">Sales Revenue (Gross)</CardTitle>
                <TrendingUp className="h-4 w-4 text-emerald-400" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold text-emerald-400">₹{pnl.totalSales.toLocaleString()}</div>
                <p className="text-xs text-muted-foreground mt-1">Sales before tax and other recorded income</p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground">Cost of Goods Sold</CardTitle>
                <span className="text-xs text-rose-400 font-bold">-Cost</span>
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold text-rose-400">₹{pnl.totalPurchase.toLocaleString()}</div>
                <p className="text-xs text-muted-foreground mt-1">Recorded cost of sold stock and direct purchases</p>
              </CardContent>
            </Card>

            <Card className="border-blue-500/30">
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground">Gross Profit &amp; Margin %</CardTitle>
                <Badge variant="outline" className="border-blue-500/40 text-blue-400 font-bold">
                  {grossProfitMargin}%
                </Badge>
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold text-blue-400">₹{pnl.grossProfit.toLocaleString()}</div>
                <p className="text-xs text-muted-foreground mt-1">Income less cost of goods sold</p>
              </CardContent>
            </Card>

            <Card className="border-emerald-500/40 bg-emerald-500/5">
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground">Net Profit &amp; Margin %</CardTitle>
                <Badge variant="outline" className={pnl.netProfit >= 0 ? "border-emerald-500 text-emerald-400" : "border-rose-500 text-rose-400"}>
                  {netProfitMargin}%
                </Badge>
              </CardHeader>
              <CardContent>
                <div className={`text-2xl font-bold ${pnl.netProfit >= 0 ? "text-emerald-400" : "text-rose-500"}`}>
                  ₹{pnl.netProfit.toLocaleString()}
                </div>
                <p className="text-xs text-muted-foreground mt-1">Gross profit minus OPEX &amp; salary accruals</p>
              </CardContent>
            </Card>
          </div>

          {/* Detailed Statement of Profit & Loss */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle>Statement of Profit &amp; Loss</CardTitle>
                <CardDescription>Period: {fromDate} to {toDate}</CardDescription>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  handleExportCsv(
                    "Profit_and_Loss",
                    ["Particulars", "Amount (₹)"],
                    [
                      ["Sales Revenue (A)", pnl.totalSales],
                      ["Cost of Goods Sold (B)", pnl.totalPurchase],
                      ["Gross Profit (A - B)", pnl.grossProfit],
                      ["Gross Profit Margin %", `${grossProfitMargin}%`],
                      ["Operating Overheads & Salaries (C)", pnl.totalExpenses],
                      ["Net Profit (A - B - C)", pnl.netProfit],
                      ["Net Profit Margin %", `${netProfitMargin}%`],
                    ]
                  )
                }
                className="h-8 text-xs cursor-pointer"
              >
                <Download className="h-3.5 w-3.5 mr-1.5" /> Export P&amp;L (CSV)
              </Button>
            </CardHeader>
            <CardContent>
              <div className="space-y-3 text-xs max-w-2xl font-mono">
                <div className="flex justify-between p-2 rounded bg-muted/40 font-semibold">
                  <span>1. Revenue from Operations (Sales Invoices)</span>
                  <span className="text-emerald-400">₹{pnl.totalSales.toLocaleString()}</span>
                </div>
                <div className="flex justify-between p-2 rounded bg-muted/40 font-semibold">
                  <span>2. Cost of Materials Consumed (Purchases)</span>
                  <span className="text-rose-400">₹{pnl.totalPurchase.toLocaleString()}</span>
                </div>
                <div className="flex justify-between p-2 rounded border border-blue-500/40 bg-blue-500/10 font-bold text-blue-400">
                  <span>GROSS PROFIT (1 - 2)</span>
                  <span>₹{pnl.grossProfit.toLocaleString()} ({grossProfitMargin}%)</span>
                </div>
                <div className="flex justify-between p-2 rounded bg-muted/40 font-semibold">
                  <span>3. Operating Overheads &amp; Employee Salaries</span>
                  <span className="text-amber-400">₹{pnl.totalExpenses.toLocaleString()}</span>
                </div>
                <div className="flex justify-between p-2.5 rounded border border-emerald-500/40 bg-emerald-500/10 font-bold text-sm text-emerald-400">
                  <span>NET PROFIT BEFORE TAX (1 - 2 - 3)</span>
                  <span>₹{pnl.netProfit.toLocaleString()} ({netProfitMargin}%)</span>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* SECTION 2: INVENTORY & PRODUCTION */}
      {activeCategory === "INVENTORY" && (
        <div className="space-y-6">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle>Current Stock Position by Variant</CardTitle>
                <CardDescription>Real-time physical inventory balances</CardDescription>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  handleExportCsv(
                    "Stock_Position",
                    ["Product", "Category", "Size", "Thickness", "Sheets", "Sqft", "Pieces", "Entity"],
                    stockBalances.map((s) => [
                      s.product_name || "",
                      s.product_category || "",
                      s.variant_size || "",
                      s.variant_thickness || "",
                      s.qty_sheets || 0,
                      s.qty_sqft || 0,
                      s.qty_pieces || 0,
                      s.business_entity_name || "",
                    ])
                  )
                }
                className="h-8 text-xs cursor-pointer"
              >
                <Download className="h-3.5 w-3.5 mr-1.5" /> Export Stock (CSV)
              </Button>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Product</TableHead>
                    <TableHead>Category</TableHead>
                    <TableHead>Size (ft)</TableHead>
                    <TableHead>Thickness</TableHead>
                    <TableHead className="text-right">Sheets</TableHead>
                    <TableHead className="text-right">Total Sq.Ft</TableHead>
                    <TableHead className="text-right">Pieces (Veneer)</TableHead>
                    <TableHead>Entity</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {stockBalances.map((s) => (
                    <TableRow key={s.id}>
                      <TableCell className="font-semibold text-xs">{s.product_name}</TableCell>
                      <TableCell className="text-xs capitalize">{s.product_category?.replace("_", " ")}</TableCell>
                      <TableCell className="text-xs font-mono">{s.variant_size || "—"}</TableCell>
                      <TableCell className="text-xs font-mono">{s.variant_thickness ? `${s.variant_thickness} mm` : "—"}</TableCell>
                      <TableCell className="text-right text-xs font-bold text-blue-400">
                        {Number(s.qty_sheets).toLocaleString()}
                      </TableCell>
                      <TableCell className="text-right text-xs font-bold text-emerald-400">
                        {Number(s.qty_sqft).toLocaleString()} sqft
                      </TableCell>
                      <TableCell className="text-right text-xs font-bold">
                        {Number(s.qty_pieces).toLocaleString()}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">{s.business_entity_name || "General"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          {/* Production Register */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle>Production &amp; Face Veneer Consumption Register</CardTitle>
                <CardDescription>Period: {fromDate} to {toDate}</CardDescription>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  handleExportCsv(
                    "Production_Register",
                    ["Date", "Plywood", "Size", "Thickness", "Sheets Produced", "Sqft Produced", "Face Veneer Consumed (pcs)"],
                    productionRuns.map((p) => [
                      p.production_date,
                      p.plywood_product_name || "",
                      p.variant_size || "",
                      p.variant_thickness || "",
                      p.sheets_produced,
                      p.sqft_produced,
                      p.face_veneer_consumed,
                    ])
                  )
                }
                className="h-8 text-xs cursor-pointer"
              >
                <Download className="h-3.5 w-3.5 mr-1.5" /> Export Production (CSV)
              </Button>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Plywood Product</TableHead>
                    <TableHead>Dimension</TableHead>
                    <TableHead className="text-right">Sheets Output</TableHead>
                    <TableHead className="text-right">Sq.Ft Output</TableHead>
                    <TableHead className="text-right">Face Veneer Consumed</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {productionRuns.map((p) => (
                    <TableRow key={p.id}>
                      <TableCell className="text-xs font-mono">{new Date(p.production_date).toLocaleDateString()}</TableCell>
                      <TableCell className="font-semibold text-xs">{p.plywood_product_name}</TableCell>
                      <TableCell className="text-xs font-mono">{p.variant_size} • {p.variant_thickness}mm</TableCell>
                      <TableCell className="text-right text-xs font-bold text-blue-400">
                        {Number(p.sheets_produced).toLocaleString()}
                      </TableCell>
                      <TableCell className="text-right text-xs font-medium">
                        {Number(p.sqft_produced).toLocaleString()} sqft
                      </TableCell>
                      <TableCell className="text-right text-xs font-bold text-emerald-400">
                        {Number(p.face_veneer_consumed).toLocaleString()} pcs
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className="text-[10px]">
                          {p.status.toUpperCase()}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>
      )}

      {/* SECTION 3: TRANSACTIONS & SALES/PURCHASE REGISTERS */}
      {activeCategory === "TRANSACTIONS" && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Voucher Transaction Register</CardTitle>
              <CardDescription>Sales, Purchases, Receipts, and Payments within chosen timeframe.</CardDescription>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                handleExportCsv(
                  "Transactions_Register",
                  ["Voucher #", "Type", "Date", "Party", "Total Amount", "Paid Amount", "Balance Due", "Status"],
                  vouchers.map((v) => [
                    v.voucher_number,
                    v.voucher_type,
                    v.voucher_date,
                    v.party_entity_name || "",
                    v.total_amount,
                    v.paid_amount,
                    v.balance_due,
                    v.payment_status,
                  ])
                )
              }
              className="h-8 text-xs cursor-pointer"
            >
              <Download className="h-3.5 w-3.5 mr-1.5" /> Export Register (CSV)
            </Button>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Voucher #</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Party / Contact</TableHead>
                  <TableHead className="text-right">Total (₹)</TableHead>
                  <TableHead className="text-right">Paid (₹)</TableHead>
                  <TableHead className="text-right">Balance Due (₹)</TableHead>
                  <TableHead>Payment Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {vouchers.map((v) => (
                  <TableRow key={v.id}>
                    <TableCell className="font-mono text-xs font-bold">{v.voucher_number}</TableCell>
                    <TableCell>
                      <Badge variant="outline" className="text-[10px] uppercase font-semibold">
                        {v.voucher_type}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs">{new Date(v.voucher_date).toLocaleDateString()}</TableCell>
                    <TableCell className="text-xs font-medium">{v.party_entity_name || "—"}</TableCell>
                    <TableCell className="text-right text-xs font-bold">
                      ₹{Number(v.total_amount).toLocaleString()}
                    </TableCell>
                    <TableCell className="text-right text-xs text-emerald-400">
                      ₹{Number(v.paid_amount).toLocaleString()}
                    </TableCell>
                    <TableCell className="text-right text-xs text-amber-400">
                      ₹{Number(v.balance_due).toLocaleString()}
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className="text-[10px]">
                        {v.payment_status.toUpperCase()}
                      </Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* SECTION 4: SALARY & PAYROLL */}
      {activeCategory === "SALARY" && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Monthly Salary &amp; Partner Remuneration Register</CardTitle>
              <CardDescription>Accrued liabilities and disbursement audit history</CardDescription>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                handleExportCsv(
                  "Salary_Register",
                  ["Month", "Frequency", "Payee Name", "Type", "Booked Amount", "Paid Amount", "Pending Balance", "Status"],
                  salaryRecords.map((s) => [
                    s.salary_month,
                    s.salary_frequency || "monthly",
                    s.payee_name,
                    s.payee_type,
                    s.booked_amount,
                    s.paid_amount,
                    s.pending_amount,
                    s.status,
                  ])
                )
              }
              className="h-8 text-xs cursor-pointer"
            >
              <Download className="h-3.5 w-3.5 mr-1.5" /> Export Payroll (CSV)
            </Button>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Salary Month</TableHead>
                  <TableHead>Frequency</TableHead>
                  <TableHead>Payee Name</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead className="text-right">Booked (₹)</TableHead>
                  <TableHead className="text-right">Paid (₹)</TableHead>
                  <TableHead className="text-right">Pending (₹)</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {salaryRecords.map((s) => (
                  <TableRow key={s.id}>
                    <TableCell className="font-mono text-xs font-semibold">{s.salary_month}</TableCell>
                    <TableCell>
                      <Badge variant="outline" className="text-[10px] uppercase">
                        {s.salary_frequency || "monthly"}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs font-semibold">{s.payee_name}</TableCell>
                    <TableCell>
                      <Badge variant="outline" className="text-[10px] uppercase">
                        {s.payee_type}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right text-xs">₹{Number(s.booked_amount).toLocaleString()}</TableCell>
                    <TableCell className="text-right text-xs text-emerald-400 font-bold">
                      ₹{Number(s.paid_amount).toLocaleString()}
                    </TableCell>
                    <TableCell className="text-right text-xs text-amber-400 font-bold">
                      ₹{Number(s.pending_amount).toLocaleString()}
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className="text-[10px]">
                        {s.status.toUpperCase()}
                      </Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
