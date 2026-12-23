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
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  Download, TrendingUp, DollarSign, Package, UserCheck, SlidersHorizontal, FileSpreadsheet, Landmark, PlusCircle, Trash2, RotateCcw, Search,
} from "lucide-react";
import type { StockBalance, ProductionEntry, Voucher, SalaryRecord } from "@/lib/db/erp";
import {
  getStockBalances,
} from "@/lib/db/inventory";
import {
  getProductionEntries,
} from "@/lib/db/production";
import {
  getVouchers,
  getSalaryRecords,
} from "@/lib/db/accounting";
import { getTransactions, type Transaction } from "@/lib/db/queries";
import {
  DEFAULT_NET_PROFIT_CONFIG,
  type NetProfitFormulaConfig,
  type FinancialSnapshot,
  fetchFinancialSnapshot,
  saveNetProfitFormulaConfig,
  loadNetProfitFormulaConfig,
} from "@/lib/financials";
import { exportFullFinancialsToExcel, exportSheetsToExcel } from "@/lib/excelExport";

type ReportCategory = "ACCOUNTING" | "INVENTORY" | "TRANSACTIONS" | "SALARY";

export function Reports() {
  const selectedEntityId = useStore((s) => s.selectedBusinessEntityId);
  const refreshTrigger = useStore((s) => s.refreshTrigger);

  const [loading, setLoading] = useState(true);
  const [activeCategory, setActiveCategory] = useState<ReportCategory>("ACCOUNTING");

  // Date filters
  const [fromDate, setFromDate] = useState(() => {
    const d = new Date();
    d.setDate(1); // 1st of current month
    return d.toISOString().split("T")[0];
  });
  const [toDate, setToDate] = useState(() => new Date().toISOString().split("T")[0]);

  const triggerRefresh = useStore((s) => s.triggerRefresh);
  // Data sets
  const [stockBalances, setStockBalances] = useState<StockBalance[]>([]);
  const [productionRuns, setProductionRuns] = useState<ProductionEntry[]>([]);
  const [vouchers, setVouchers] = useState<Voucher[]>([]);
  const [salaryRecords, setSalaryRecords] = useState<SalaryRecord[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [snapshot, setSnapshot] = useState<FinancialSnapshot | null>(null);

  // Net Profit Formula Control Modal
  const [formulaOpen, setFormulaOpen] = useState(false);
  const [draftConfig, setDraftConfig] = useState<NetProfitFormulaConfig>({ ...DEFAULT_NET_PROFIT_CONFIG });
  const [savingFormula, setSavingFormula] = useState(false);
  const [stmtSearch, setStmtSearch] = useState("");
  const [stmtFilter, setStmtFilter] = useState<"ALL" | "CHARGES" | "LINKED" | "UNLINKED">("ALL");
  const [newAdjLabel, setNewAdjLabel] = useState("");
  const [newAdjType, setNewAdjType] = useState<"ADD" | "SUBTRACT">("SUBTRACT");
  const [newAdjAmount, setNewAdjAmount] = useState("");

  const pnl = useMemo(() => {
    if (!snapshot) {
      return { totalSales: 0, totalPurchase: 0, totalExpenses: 0, grossProfit: 0, netProfit: 0 };
    }
    return {
      totalSales: snapshot.totalSales,
      totalPurchase: snapshot.totalPurchase,
      totalExpenses: snapshot.totalExpenses,
      grossProfit: snapshot.grossProfit,
      netProfit: snapshot.netProfit,
    };
  }, [snapshot]);

  const loadData = () => {
    setLoading(true);
    Promise.all([
      getStockBalances(selectedEntityId || undefined),
      getProductionEntries({
        businessEntityId: selectedEntityId || undefined,
        fromDate: fromDate + "T00:00:00Z",
        toDate: toDate + "T23:59:59Z",
      }),
      getVouchers({
        businessEntityId: selectedEntityId || undefined,
        fromDate: fromDate + "T00:00:00Z",
        toDate: toDate + "T23:59:59Z",
      }),
      getSalaryRecords({
        businessEntityId: selectedEntityId || undefined,
      }),
      getTransactions(),
      fetchFinancialSnapshot({
        businessEntityId: selectedEntityId || undefined,
        fromDate,
        toDate,
      }),
    ])
      .then(([sb, pr, vch, sal, txns, snap]) => {
        setStockBalances(sb);
        setProductionRuns(pr);
        setVouchers(vch);
        setSalaryRecords(sal);
        setTransactions(
          txns.filter((t) => {
            const d = (t.date || "").slice(0, 10);
            if (!d) return false;
            return d >= fromDate && d <= toDate;
          })
        );
        setSnapshot(snap);
      })
      .catch(console.error)
      .finally(() => setLoading(false));
  };

  useEffect(loadData, [selectedEntityId, fromDate, toDate, refreshTrigger]);

  const openFormulaModal = async () => {
    const current = snapshot?.config || (await loadNetProfitFormulaConfig());
    setDraftConfig({
      ...current,
      includedBankStmtIds: [...current.includedBankStmtIds],
      excludedBankStmtIds: [...current.excludedBankStmtIds],
      manualAdjustments: [...current.manualAdjustments],
    });
    setStmtSearch("");
    setStmtFilter("ALL");
    setNewAdjLabel("");
    setNewAdjAmount("");
    setFormulaOpen(true);
  };

  const toggleBankStmtInDraft = (stmtId: string, currentlyIncluded: boolean) => {
    setDraftConfig((prev) => {
      const inc = new Set(prev.includedBankStmtIds);
      const exc = new Set(prev.excludedBankStmtIds);
      if (currentlyIncluded) {
        inc.delete(stmtId);
        exc.add(stmtId);
      } else {
        exc.delete(stmtId);
        inc.add(stmtId);
      }
      return {
        ...prev,
        includedBankStmtIds: Array.from(inc),
        excludedBankStmtIds: Array.from(exc),
      };
    });
  };

  const handleAddAdjustment = () => {
    const amt = parseFloat(newAdjAmount);
    if (!newAdjLabel.trim() || isNaN(amt) || amt <= 0) {
      alert("Please enter a description and positive amount for the adjustment.");
      return;
    }
    setDraftConfig((prev) => ({
      ...prev,
      manualAdjustments: [
        ...prev.manualAdjustments,
        {
          id: `adj_${Date.now()}`,
          label: newAdjLabel.trim(),
          type: newAdjType,
          amount: Math.round(amt * 100) / 100,
        },
      ],
    }));
    setNewAdjLabel("");
    setNewAdjAmount("");
  };

  const handleSaveFormula = async () => {
    setSavingFormula(true);
    try {
      await saveNetProfitFormulaConfig(draftConfig);
      const updated = await fetchFinancialSnapshot({
        businessEntityId: selectedEntityId || undefined,
        fromDate,
        toDate,
        configOverride: draftConfig,
      });
      setSnapshot(updated);
      setFormulaOpen(false);
      triggerRefresh();
    } catch (err: any) {
      alert("Failed to save Net Profit formula: " + (err?.message || err));
    } finally {
      setSavingFormula(false);
    }
  };

  const handleExportFullExcel = () => {
    if (!snapshot) {
      alert("Financial data is still loading.");
      return;
    }
    exportFullFinancialsToExcel({
      fromDate,
      toDate,
      snapshot,
      vouchers,
      salaryRecords,
      stockBalances,
      productionRuns,
      transactions,
    });
  };

  const draftPreviewRows = useMemo(() => {
    const rows = snapshot?.evaluatedBankStatements || [];
    const incSet = new Set(draftConfig.includedBankStmtIds);
    const excSet = new Set(draftConfig.excludedBankStmtIds);
    return rows
      .map((r) => {
        let auto = false;
        if (r.kind === "BANK_CHARGE_OR_INT_DEBIT" && draftConfig.includeBankCharges) auto = true;
        if (r.kind === "BANK_INTEREST_CREDIT" && draftConfig.includeBankInterestIncome) auto = true;
        if (r.kind === "OTHER_DEBIT" && draftConfig.includeAllBankDebits) auto = true;
        if (r.kind === "OTHER_CREDIT" && draftConfig.includeAllBankCredits) auto = true;
        const included = incSet.has(r.stmt.id) ? true : excSet.has(r.stmt.id) ? false : auto;
        return { ...r, included };
      })
      .filter((r) => {
        if (stmtFilter === "CHARGES" && r.kind !== "BANK_CHARGE_OR_INT_DEBIT" && r.kind !== "BANK_INTEREST_CREDIT") return false;
        if (stmtFilter === "LINKED" && !r.included) return false;
        if (stmtFilter === "UNLINKED" && r.included) return false;
        if (stmtSearch.trim()) {
          const q = stmtSearch.toLowerCase();
          return (
            (r.stmt.description || "").toLowerCase().includes(q) ||
            (r.stmt.bank_name || "").toLowerCase().includes(q) ||
            (r.stmt.account_no || "").toLowerCase().includes(q) ||
            (r.matchedReason || "").toLowerCase().includes(q)
          );
        }
        return true;
      });
  }, [snapshot, draftConfig, stmtFilter, stmtSearch]);

  // Export CSV Helper
  const handleExportCsv = (title: string, headers: string[], rows: (string | number)[][]) => {
    const csvContent =
      "data:text/csv;charset=utf-8," +
      [headers.join(","), ...rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","))].join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `${title.toLowerCase().replace(/\s+/g, "_")}_${new Date().toISOString().split("T")[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const grossProfitMargin = snapshot?.grossProfitMargin ?? 0;
  const netProfitMargin = snapshot?.netProfitMargin ?? 0;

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
          <Button
            size="sm"
            variant="outline"
            onClick={openFormulaModal}
            className="h-8 text-xs cursor-pointer border-amber-500/40 text-amber-400 hover:bg-amber-500/10"
          >
            <SlidersHorizontal className="h-3.5 w-3.5 mr-1.5" /> Net Profit Formula
          </Button>
          <Button
            size="sm"
            onClick={handleExportFullExcel}
            className="h-8 text-xs bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 mr-1.5" /> Export Financials (.xlsx)
          </Button>
        </div>
      </div>

      {/* Report Categories Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b pb-2">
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
                <p className="text-xs text-muted-foreground mt-1">Invoiced sales during selected timeframe</p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground">COGS (Raw Materials)</CardTitle>
                <span className="text-xs text-rose-400 font-bold">-Purchases</span>
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold text-rose-400">₹{pnl.totalPurchase.toLocaleString()}</div>
                <p className="text-xs text-muted-foreground mt-1">Timber, veneer &amp; resin purchase invoices</p>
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
                <p className="text-xs text-muted-foreground mt-1">Sales minus raw material purchases</p>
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
            <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <CardTitle>Statement of Profit &amp; Loss</CardTitle>
                <CardDescription className="space-y-1">
                  <span>Period: {fromDate} to {toDate}</span>
                  {snapshot && snapshot.formulaParts.length > 0 && (
                    <span className="block text-[11px] font-mono text-amber-400/90 mt-1">
                      Formula: {snapshot.formulaParts.join(" ")} = Net Profit
                    </span>
                  )}
                </CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={openFormulaModal}
                  className="h-8 text-xs cursor-pointer border-amber-500/40 text-amber-400 hover:bg-amber-500/10"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5 mr-1.5" /> Customize Formula &amp; Link Bank
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleExportFullExcel}
                  className="h-8 text-xs cursor-pointer border-emerald-500/40 text-emerald-400 hover:bg-emerald-500/10"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5 mr-1.5" /> Export Excel (.xlsx)
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    handleExportCsv(
                      "Profit_and_Loss",
                      ["Particulars", "Amount (₹)"],
                      [
                        ["Sales Revenue (A)", pnl.totalSales],
                        ["Cost of Goods Sold / Purchases (B)", pnl.totalPurchase],
                        ["Gross Profit (A - B)", pnl.grossProfit],
                        ["Gross Profit Margin %", `${grossProfitMargin}%`],
                        ["Expense Vouchers", snapshot?.expenseVouchers ?? 0],
                        ["Salaries Paid", snapshot?.totalSalary ?? 0],
                        ["Linked Bank Charges / OD Interest", snapshot?.bankChargesTotal ?? 0],
                        ["Linked Bank Interest Income", snapshot?.bankInterestIncomeTotal ?? 0],
                        ["Other Linked Bank Debits", snapshot?.otherBankDebitsTotal ?? 0],
                        ["Other Linked Bank Credits", snapshot?.otherBankCreditsTotal ?? 0],
                        ["Manual Adjustments (+)", snapshot?.manualAddTotal ?? 0],
                        ["Manual Adjustments (-)", snapshot?.manualSubtractTotal ?? 0],
                        ["Net Profit", pnl.netProfit],
                        ["Net Profit Margin %", `${netProfitMargin}%`],
                      ]
                    )
                  }
                  className="h-8 text-xs cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5 mr-1.5" /> CSV
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              <div className="space-y-2.5 text-xs max-w-3xl font-mono">
                <div className="flex justify-between p-2 rounded bg-muted/40 font-semibold">
                  <span>1. Revenue from Operations (Sales Vouchers)</span>
                  <span className="text-emerald-400">₹{pnl.totalSales.toLocaleString()}</span>
                </div>
                <div className="flex justify-between p-2 rounded bg-muted/40 font-semibold">
                  <span>2. Cost of Materials Consumed (Purchases)</span>
                  <span className="text-rose-400">-₹{pnl.totalPurchase.toLocaleString()}</span>
                </div>
                <div className="flex justify-between p-2 rounded border border-blue-500/40 bg-blue-500/10 font-bold text-blue-400">
                  <span>GROSS PROFIT (1 - 2)</span>
                  <span>₹{pnl.grossProfit.toLocaleString()} ({grossProfitMargin}%)</span>
                </div>
                <div className="flex justify-between p-2 rounded bg-muted/40 font-semibold">
                  <span>3. Operating Expense Vouchers</span>
                  <span className="text-amber-400">-₹{(snapshot?.expenseVouchers ?? 0).toLocaleString()}</span>
                </div>
                <div className="flex justify-between p-2 rounded bg-muted/40 font-semibold">
                  <span>4. Employee &amp; Partner Salaries Paid</span>
                  <span className="text-amber-400">-₹{(snapshot?.totalSalary ?? 0).toLocaleString()}</span>
                </div>
                <div className="flex justify-between p-2 rounded bg-blue-500/5 border border-blue-500/20 font-semibold">
                  <span className="flex items-center gap-1.5">
                    <Landmark className="h-3.5 w-3.5 text-blue-400" />
                    5. Linked Bank Charges / OD Interest (Debits)
                  </span>
                  <span className="text-rose-400">-₹{(snapshot?.bankChargesTotal ?? 0).toLocaleString()}</span>
                </div>
                <div className="flex justify-between p-2 rounded bg-blue-500/5 border border-blue-500/20 font-semibold">
                  <span className="flex items-center gap-1.5">
                    <Landmark className="h-3.5 w-3.5 text-emerald-400" />
                    6. Linked Bank Interest Income (Credits)
                  </span>
                  <span className="text-emerald-400">+₹{(snapshot?.bankInterestIncomeTotal ?? 0).toLocaleString()}</span>
                </div>
                {(snapshot?.otherBankDebitsTotal ?? 0) > 0 && (
                  <div className="flex justify-between p-2 rounded bg-muted/30">
                    <span>7. Other Linked Bank Statement Debits</span>
                    <span className="text-rose-400">-₹{snapshot!.otherBankDebitsTotal.toLocaleString()}</span>
                  </div>
                )}
                {(snapshot?.otherBankCreditsTotal ?? 0) > 0 && (
                  <div className="flex justify-between p-2 rounded bg-muted/30">
                    <span>8. Other Linked Bank Statement Credits</span>
                    <span className="text-emerald-400">+₹{snapshot!.otherBankCreditsTotal.toLocaleString()}</span>
                  </div>
                )}
                {(snapshot?.quickIncomeTotal ?? 0) > 0 && (
                  <div className="flex justify-between p-2 rounded bg-muted/30">
                    <span>Linked Quick Income (Non-Statement)</span>
                    <span className="text-emerald-400">+₹{snapshot!.quickIncomeTotal.toLocaleString()}</span>
                  </div>
                )}
                {(snapshot?.quickExpenseTotal ?? 0) > 0 && (
                  <div className="flex justify-between p-2 rounded bg-muted/30">
                    <span>Linked Quick Expense (Non-Statement)</span>
                    <span className="text-rose-400">-₹{snapshot!.quickExpenseTotal.toLocaleString()}</span>
                  </div>
                )}
                {(snapshot?.config.manualAdjustments || []).map((adj) => (
                  <div key={adj.id} className="flex justify-between p-2 rounded bg-purple-500/5 border border-purple-500/20">
                    <span>Manual Adj: {adj.label}</span>
                    <span className={adj.type === "ADD" ? "text-emerald-400" : "text-rose-400"}>
                      {adj.type === "ADD" ? "+" : "-"}₹{Number(adj.amount).toLocaleString()}
                    </span>
                  </div>
                ))}
                <div className={`flex justify-between p-2.5 rounded border font-bold text-sm ${
                  pnl.netProfit >= 0
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-400"
                    : "border-rose-500/40 bg-rose-500/10 text-rose-400"
                }`}>
                  <span>NET PROFIT</span>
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
                  exportSheetsToExcel(`Stock_Position_${fromDate}_${toDate}.xlsx`, [
                    {
                      name: "Stock Position",
                      headers: ["Product", "Category", "Size", "Thickness", "Sheets", "Sqft", "Pieces", "Entity"],
                      rows: stockBalances.map((s) => [
                        s.product_name || "",
                        s.product_category || "",
                        s.variant_size || "",
                        s.variant_thickness || "",
                        s.qty_sheets || 0,
                        s.qty_sqft || 0,
                        s.qty_pieces || 0,
                        s.business_entity_name || "",
                      ]),
                    },
                  ])
                }
                className="h-8 text-xs cursor-pointer border-emerald-500/40 text-emerald-400"
              >
                <FileSpreadsheet className="h-3.5 w-3.5 mr-1.5" /> Export Excel (.xlsx)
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
                exportSheetsToExcel(`Vouchers_Register_${fromDate}_to_${toDate}.xlsx`, [
                  {
                    name: "Vouchers Register",
                    headers: ["Voucher #", "Type", "Date", "Party", "Subtotal", "Tax", "Total Amount", "Paid Amount", "Balance Due", "Status"],
                    rows: vouchers.map((v) => [
                      v.voucher_number,
                      v.voucher_type,
                      v.voucher_date ? v.voucher_date.slice(0, 10) : "",
                      v.party_entity_name || "",
                      Number(v.subtotal) || 0,
                      Number(v.tax_amount) || 0,
                      Number(v.total_amount) || 0,
                      Number(v.paid_amount) || 0,
                      Number(v.balance_due) || 0,
                      v.payment_status,
                    ]),
                  },
                ])
              }
              className="h-8 text-xs cursor-pointer border-emerald-500/40 text-emerald-400"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 mr-1.5" /> Export Excel (.xlsx)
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
                exportSheetsToExcel(`Salary_Register_${fromDate}_to_${toDate}.xlsx`, [
                  {
                    name: "Salary Register",
                    headers: ["Month", "Frequency", "Payee Name", "Type", "Booked Amount", "Paid Amount", "Pending Balance", "Status"],
                    rows: salaryRecords.map((s) => [
                      s.salary_month,
                      s.salary_frequency || "monthly",
                      s.payee_name,
                      s.payee_type,
                      Number(s.booked_amount) || 0,
                      Number(s.paid_amount) || 0,
                      Number(s.pending_amount) || 0,
                      s.status,
                    ]),
                  },
                ])
              }
              className="h-8 text-xs cursor-pointer border-emerald-500/40 text-emerald-400"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 mr-1.5" /> Export Excel (.xlsx)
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

      {/* NET PROFIT FORMULA CONTROL & BANK RECONCILIATION LINKER MODAL */}
      <Dialog open={formulaOpen} onOpenChange={setFormulaOpen}>
        <DialogContent className="sm:max-w-[820px] max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <SlidersHorizontal className="h-5 w-5 text-amber-400" />
              Net Profit Formula Control &amp; Bank Reconciliation Linker
            </DialogTitle>
            <DialogDescription>
              Choose exactly which components, bank charges/OD interest, bank statement entries, and manual adjustments feed into Net Profit. Applies to both Reports and Dashboard.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-5 py-2 text-xs">
            {/* 1. Core Formula Toggles */}
            <div className="space-y-2">
              <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                1. Formula Components
              </Label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {(
                  [
                    ["includeSalesVouchers", "+ Sales Vouchers (Revenue)"],
                    ["includePurchaseVouchers", "− Purchase Vouchers (COGS)"],
                    ["includeExpenseVouchers", "− Expense Vouchers"],
                    ["includeSalaries", "− Salaries Paid"],
                    ["includeBankCharges", "− Auto-Detected Bank Charges / OD Interest (Debits)"],
                    ["includeBankInterestIncome", "+ Auto-Detected Bank Interest Income (Credits)"],
                    ["includeAllBankDebits", "− ALL Bank Statement Debits"],
                    ["includeAllBankCredits", "+ ALL Bank Statement Credits"],
                    ["includeQuickIncome", "+ Quick Income (Non-Statement)"],
                    ["includeQuickExpense", "− Quick Expense (Non-Statement)"],
                  ] as const
                ).map(([key, label]) => (
                  <label
                    key={key}
                    className="flex items-center gap-2.5 p-2.5 rounded-lg border bg-muted/30 hover:bg-muted/50 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(draftConfig[key])}
                      onChange={(e) =>
                        setDraftConfig((prev) => ({ ...prev, [key]: e.target.checked }))
                      }
                      className="h-4 w-4 accent-emerald-500"
                    />
                    <span className="font-medium">{label}</span>
                  </label>
                ))}
              </div>
            </div>

            {/* 2. Per-Row Bank Statement Linker */}
            <div className="space-y-2 border-t pt-3">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                  <Landmark className="h-3.5 w-3.5 text-blue-400" />
                  2. Link / Unlink Bank Reconciliation Transactions ({fromDate} to {toDate})
                </Label>
                <div className="flex items-center gap-1.5">
                  <div className="relative">
                    <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-2 top-1/2 -translate-y-1/2" />
                    <Input
                      value={stmtSearch}
                      onChange={(e) => setStmtSearch(e.target.value)}
                      placeholder="Search bank row..."
                      className="h-7 pl-7 text-[11px] w-40"
                    />
                  </div>
                  <Select value={stmtFilter} onValueChange={(v) => setStmtFilter(v as any)}>
                    <SelectTrigger className="h-7 text-[11px] w-32">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ALL">All Rows</SelectItem>
                      <SelectItem value="CHARGES">Charges / Int</SelectItem>
                      <SelectItem value="LINKED">Linked Only</SelectItem>
                      <SelectItem value="UNLINKED">Unlinked Only</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="max-h-56 overflow-y-auto rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-10">Link</TableHead>
                      <TableHead>Date</TableHead>
                      <TableHead>Bank / Description</TableHead>
                      <TableHead>Type</TableHead>
                      <TableHead className="text-right">Debit</TableHead>
                      <TableHead className="text-right">Credit</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {draftPreviewRows.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={6} className="text-center py-6 text-muted-foreground">
                          No bank statement entries match for this period/filter.
                        </TableCell>
                      </TableRow>
                    ) : (
                      draftPreviewRows.map((row) => (
                        <TableRow
                          key={row.stmt.id}
                          className="cursor-pointer hover:bg-muted/40"
                          onClick={() => toggleBankStmtInDraft(row.stmt.id, row.included)}
                        >
                          <TableCell onClick={(e) => e.stopPropagation()}>
                            <input
                              type="checkbox"
                              checked={row.included}
                              onChange={() => toggleBankStmtInDraft(row.stmt.id, row.included)}
                              className="h-4 w-4 accent-emerald-500"
                            />
                          </TableCell>
                          <TableCell className="font-mono text-[11px] whitespace-nowrap">
                            {row.stmt.txn_date ? row.stmt.txn_date.slice(0, 10) : ""}
                          </TableCell>
                          <TableCell className="max-w-[260px]">
                            <div className="font-medium truncate">{row.stmt.description}</div>
                            <div className="text-[10px] text-muted-foreground truncate">
                              {row.stmt.bank_name || "Bank"}{row.stmt.account_no ? ` • ${row.stmt.account_no}` : ""}
                            </div>
                          </TableCell>
                          <TableCell>
                            {row.matchedReason ? (
                              <Badge variant="outline" className="text-[9px] border-amber-500/40 text-amber-400">
                                {row.matchedReason}
                              </Badge>
                            ) : (
                              <span className="text-[10px] text-muted-foreground">Bank Txn</span>
                            )}
                          </TableCell>
                          <TableCell className="text-right font-mono text-rose-400">
                            {Number(row.stmt.debit_amount) > 0 ? `₹${Number(row.stmt.debit_amount).toLocaleString()}` : "—"}
                          </TableCell>
                          <TableCell className="text-right font-mono text-emerald-400">
                            {Number(row.stmt.credit_amount) > 0 ? `₹${Number(row.stmt.credit_amount).toLocaleString()}` : "—"}
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </div>

            {/* 3. Custom Manual Adjustments */}
            <div className="space-y-2 border-t pt-3">
              <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                3. Manual Profit / Loss Adjustments (e.g. Unlisted OD Interest, Depreciation, Other Income)
              </Label>
              <div className="grid grid-cols-12 gap-2">
                <Input
                  placeholder="Label (e.g. OD Interest Dec)"
                  value={newAdjLabel}
                  onChange={(e) => setNewAdjLabel(e.target.value)}
                  className="col-span-5 h-8 text-xs"
                />
                <Select value={newAdjType} onValueChange={(v) => setNewAdjType(v as "ADD" | "SUBTRACT")}>
                  <SelectTrigger className="col-span-3 h-8 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="SUBTRACT">− Subtract (Expense)</SelectItem>
                    <SelectItem value="ADD">+ Add (Income)</SelectItem>
                  </SelectContent>
                </Select>
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="Amount (₹)"
                  value={newAdjAmount}
                  onChange={(e) => setNewAdjAmount(e.target.value)}
                  className="col-span-2 h-8 text-xs font-mono"
                />
                <Button
                  type="button"
                  size="sm"
                  onClick={handleAddAdjustment}
                  className="col-span-2 h-8 text-xs cursor-pointer"
                >
                  <PlusCircle className="h-3.5 w-3.5 mr-1" /> Add
                </Button>
              </div>

              {draftConfig.manualAdjustments.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  {draftConfig.manualAdjustments.map((adj) => (
                    <div
                      key={adj.id}
                      className="flex items-center justify-between px-3 py-1.5 rounded-lg border bg-muted/30"
                    >
                      <span className="font-medium">{adj.label}</span>
                      <div className="flex items-center gap-2">
                        <span className={`font-mono font-bold ${adj.type === "ADD" ? "text-emerald-400" : "text-rose-400"}`}>
                          {adj.type === "ADD" ? "+" : "−"}₹{Number(adj.amount).toLocaleString()}
                        </span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={() =>
                            setDraftConfig((prev) => ({
                              ...prev,
                              manualAdjustments: prev.manualAdjustments.filter((a) => a.id !== adj.id),
                            }))
                          }
                          className="h-6 w-6 text-muted-foreground hover:text-rose-400"
                        >
                          <Trash2 className="h-3 w-3" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <DialogFooter className="flex items-center justify-between sm:justify-between gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setDraftConfig({ ...DEFAULT_NET_PROFIT_CONFIG })}
              className="h-8 text-xs text-muted-foreground cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5 mr-1" /> Reset Defaults
            </Button>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => setFormulaOpen(false)} className="h-8 text-xs">
                Cancel
              </Button>
              <Button
                size="sm"
                disabled={savingFormula}
                onClick={handleSaveFormula}
                className="h-8 text-xs bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
              >
                {savingFormula ? "Saving..." : "Save & Recalculate Net Profit"}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
