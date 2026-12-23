import { useEffect, useState, useMemo } from "react";
import { Link } from "react-router-dom";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { getTransactions, Transaction } from "@/lib/db/queries";
import { useStore } from "@/store";
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { IosLoadingView } from "@/components/ui/IosSpinner";
import {
  ArrowDownLeft,
  ArrowUpRight,
  HandCoins,
  ArrowRight,
  Calendar,
  TrendingUp,
  Percent,
  Scale,
  ShieldCheck,
  Building2,
  Wallet,
  Landmark,
} from "lucide-react";
import { BusinessEntitySelector } from "@/components/erp/BusinessEntitySelector";
import { getVouchers, getBusinessEntities, getBankAccounts } from "@/lib/db/accounting";
import { fetchFinancialSnapshot } from "@/lib/financials";
import type { BankAccount } from "@/lib/db/erp";
import {
  getCompanyLiveCashBalance,
} from "@/lib/db/queries";

interface ChartData {
  date: string;
  in: number;
  out: number;
}

interface MonthItem {
  key: string;       // "YYYY-MM", e.g. "2026-10"
  label: string;     // "Oct 2026"
  year: number;
  month: number;     // 1-12
  count: number;
}

export function Dashboard() {
  const [allTransactions, setAllTransactions] = useState<Transaction[]>([]);
  const [selectedMonth, setSelectedMonth] = useState<string>("ALL");
  const [loading, setLoading] = useState(true);
  const refreshTrigger = useStore(s => s.refreshTrigger);
  const selectedEntityId = useStore(s => s.selectedBusinessEntityId);
  const setBalanceModalOpen = useStore(s => s.setBalanceModalOpen);

  const [companyCurrentBalance, setCompanyCurrentBalance] = useState<number>(0);
  const [bankAccounts, setBankAccounts] = useState<BankAccount[]>([]);
  const [entityName, setEntityName] = useState<string>("All Companies");

  // Accounting P&L and Balance Sheet Metrics
  const [pnlData, setPnlData] = useState<{
    totalSales: number;
    totalPurchase: number;
    totalExpenses: number;
    grossProfit: number;
    netProfit: number;
  }>({
    totalSales: 0,
    totalPurchase: 0,
    totalExpenses: 0,
    grossProfit: 0,
    netProfit: 0,
  });

  const [outstandingPayable, setOutstandingPayable] = useState<number>(0);
  const [outstandingReceivable, setOutstandingReceivable] = useState<number>(0);

  useEffect(() => {
    setLoading(true);

    // Calculate date range for P&L query if month is selected
    let fromDate: string | undefined = undefined;
    let toDate: string | undefined = undefined;
    if (selectedMonth !== "ALL") {
      const [yearStr, monthStr] = selectedMonth.split("-");
      const y = parseInt(yearStr, 10);
      const m = parseInt(monthStr, 10);
      fromDate = `${y}-${String(m).padStart(2, "0")}-01T00:00:00Z`;
      const lastDay = new Date(y, m, 0).getDate();
      toDate = `${y}-${String(m).padStart(2, "0")}-${lastDay}T23:59:59Z`;
    }

    Promise.all([
      getTransactions(),
      fetchFinancialSnapshot({
        businessEntityId: selectedEntityId || undefined,
        fromDate,
        toDate,
      }),
      getVouchers({
        voucherType: "purchase",
        paymentStatus: "unpaid",
        businessEntityId: selectedEntityId || undefined,
      }),
      getVouchers({
        voucherType: "sales",
        paymentStatus: "unpaid",
        businessEntityId: selectedEntityId || undefined,
      }),
      getCompanyLiveCashBalance(selectedEntityId),
      getBusinessEntities(),
      getBankAccounts(selectedEntityId || undefined),
    ])
      .then(([txns, pnl, unpaidPur, unpaidSal, liveCash, entList, bnkList]) => {
        setAllTransactions(txns);
        setPnlData({
          totalSales: pnl.totalSales,
          totalPurchase: pnl.totalPurchase,
          totalExpenses: pnl.totalExpenses + pnl.bankChargesTotal + pnl.otherBankDebitsTotal + pnl.quickExpenseTotal + pnl.manualSubtractTotal,
          grossProfit: pnl.grossProfit,
          netProfit: pnl.netProfit,
        });
        setBankAccounts(bnkList.filter((b) => b.is_active !== false));

        const payables = unpaidPur.reduce((s: number, v: any) => s + (Number(v.balance_due) || 0), 0);
        const receivables = unpaidSal.reduce((s: number, v: any) => s + (Number(v.balance_due) || 0), 0);
        setOutstandingPayable(payables);
        setOutstandingReceivable(receivables);

        setCompanyCurrentBalance(liveCash.currentBalance);
        if (selectedEntityId) {
          const found = entList.find((e: any) => e.id === selectedEntityId);
          setEntityName(found ? found.name : "Company Balance");
        } else {
          setEntityName(entList[0]?.name || "Company Balance");
        }
      })
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [refreshTrigger, selectedMonth, selectedEntityId]);

  // Extract unique months present in entered transaction data
  const availableMonths = useMemo<MonthItem[]>(() => {
    const monthMap = new Map<string, MonthItem>();

    for (const t of allTransactions) {
      if (!t.date) continue;
      const d = new Date(t.date);
      if (isNaN(d.getTime())) continue;

      const y = d.getFullYear();
      const m = d.getMonth() + 1;
      const key = `${y}-${String(m).padStart(2, '0')}`;
      const label = d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' }); // e.g. "Oct 2026"

      if (!monthMap.has(key)) {
        monthMap.set(key, {
          key,
          label,
          year: y,
          month: m,
          count: 1
        });
      } else {
        monthMap.get(key)!.count += 1;
      }
    }

    // Sort chronologically (earliest to latest)
    return Array.from(monthMap.values()).sort((a, b) => {
      if (a.year !== b.year) return a.year - b.year;
      return a.month - b.month;
    });
  }, [allTransactions]);

  // Filter transactions according to selected month
  const displayedTxns = useMemo<Transaction[]>(() => {
    if (selectedMonth === "ALL") return allTransactions;
    return allTransactions.filter(t => {
      if (!t.date) return false;
      const d = new Date(t.date);
      if (isNaN(d.getTime())) return false;
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      return key === selectedMonth;
    });
  }, [allTransactions, selectedMonth]);

  // Compute financial statistics for the selected timeframe
  const stats = useMemo(() => {
    let totalIn = 0;
    let totalOut = 0;
    let pureCashIn = 0;
    let pureCashOut = 0;
    let creditCollectedIn = 0;
    let creditDisbursedOut = 0;
    let totalReceivable = 0;
    let totalPayable = 0;

    for (const t of displayedTxns) {
      const amt = Number(t.amount) || 0;
      const bal = Number(t.balance_due) || 0;

      if (t.type === 'IN') {
        totalIn += amt;
        if (t.custom_data?.is_credit_settlement) {
          creditCollectedIn += amt;
        } else {
          pureCashIn += amt;
        }
        totalReceivable += bal;
      } else {
        totalOut += amt;
        if (t.custom_data?.is_credit_settlement) {
          creditDisbursedOut += amt;
        } else {
          pureCashOut += amt;
        }
        totalPayable += bal;
      }
    }

    const netProfitExcludingCredits = totalIn - totalOut;
    const pureCashProfit = pureCashIn - pureCashOut;
    const netCredit = totalReceivable - totalPayable;
    const totalProfitWithCredits = netProfitExcludingCredits + netCredit;

    return {
      totalIn,
      totalOut,
      pureCashIn,
      pureCashOut,
      pureCashProfit,
      creditCollectedIn,
      creditDisbursedOut,
      netProfitExcludingCredits,
      totalProfitWithCredits,
      creditStats: {
        totalReceivable,
        totalPayable,
        netCredit
      }
    };
  }, [displayedTxns]);

  // Accounting Ratios (Gross Profit %, Net Profit %, Debt Ratio %)
  const accountingKPIs = useMemo(() => {
    const netSales = pnlData.totalSales;
    const grossProfit = pnlData.grossProfit;
    const netProfit = pnlData.netProfit;

    const grossProfitMargin = netSales > 0 ? (grossProfit / netSales) * 100 : 0;
    const netProfitMargin = netSales > 0 ? (netProfit / netSales) * 100 : 0;

    // Debt Ratio % = Total Liabilities / Total Assets * 100
    // Assets: Receivables + Estimated working liquid cash (min 1000 to avoid / 0)
    // Liabilities: Payables
    const totalAssets = Math.max(1000, outstandingReceivable + stats.totalIn);
    const totalLiabilities = outstandingPayable;
    const debtRatio = (totalLiabilities / totalAssets) * 100;

    return {
      grossProfitMargin: Math.round(grossProfitMargin * 10) / 10,
      netProfitMargin: Math.round(netProfitMargin * 10) / 10,
      debtRatio: Math.min(100, Math.round(debtRatio * 10) / 10),
      netSales,
      grossProfit,
      netProfit,
    };
  }, [pnlData, outstandingPayable, outstandingReceivable, stats]);

  // Compute Chart Data for AreaChart
  const chartData = useMemo<ChartData[]>(() => {
    if (displayedTxns.length === 0) return [];

    if (selectedMonth !== "ALL") {
      // Month-specific daily view
      const [yearStr, monthStr] = selectedMonth.split('-');
      const year = parseInt(yearStr, 10);
      const month = parseInt(monthStr, 10);
      const daysInMonth = new Date(year, month, 0).getDate();

      const dayMap = new Map<number, { in: number; out: number }>();
      for (let day = 1; day <= daysInMonth; day++) {
        dayMap.set(day, { in: 0, out: 0 });
      }

      displayedTxns.forEach(t => {
        const d = new Date(t.date);
        const day = d.getDate();
        if (dayMap.has(day)) {
          const entry = dayMap.get(day)!;
          if (t.type === "IN") entry.in += Number(t.amount) || 0;
          else entry.out += Number(t.amount) || 0;
        }
      });

      const monthName = new Date(year, month - 1, 1).toLocaleDateString('en-US', { month: 'short' });
      return Array.from(dayMap.entries()).map(([day, val]) => ({
        date: `${monthName} ${day}`,
        in: val.in,
        out: val.out
      }));
    } else {
      // All Time view (last 30 days)
      const dataMap = new Map<string, { in: number; out: number }>();
      const now = new Date();
      for (let i = 29; i >= 0; i--) {
        const d = new Date();
        d.setDate(now.getDate() - i);
        dataMap.set(d.toISOString().split('T')[0], { in: 0, out: 0 });
      }

      allTransactions.forEach(t => {
        const dStr = t.date.split('T')[0];
        if (dataMap.has(dStr)) {
          const entry = dataMap.get(dStr)!;
          if (t.type === "IN") entry.in += Number(t.amount) || 0;
          else entry.out += Number(t.amount) || 0;
        }
      });

      return Array.from(dataMap.entries()).map(([date, val]) => ({
        date: new Date(date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
        in: val.in,
        out: val.out
      }));
    }
  }, [displayedTxns, allTransactions, selectedMonth]);

  const recentTxns = useMemo(() => {
    return displayedTxns.slice(0, 5);
  }, [displayedTxns]);

  const activeMonthLabel = useMemo(() => {
    if (selectedMonth === "ALL") return "All Time";
    return availableMonths.find(m => m.key === selectedMonth)?.label || selectedMonth;
  }, [selectedMonth, availableMonths]);

  if (loading) {
    return (
      <div className="space-y-6">
        <div>
          <h2 className="text-3xl font-bold tracking-tight">Dashboard</h2>
          <p className="text-muted-foreground">Overview of your financial position.</p>
        </div>
        <IosLoadingView text="Loading financial overview..." minHeight="360px" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Dashboard Heading, Operating Entity Selector, Current Balance Trigger & Dynamic Month Filter Buttons */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h2 className="text-3xl font-bold tracking-tight">Dashboard</h2>
            <p className="text-muted-foreground mt-1">
              Overview of your financial position, liquid cash flow, and GAAP double-entry metrics.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <BusinessEntitySelector />
            <Button
              onClick={() => setBalanceModalOpen(true)}
              variant="outline"
              className="h-9 px-3 gap-2 border-primary/30 hover:border-primary bg-primary/5 hover:bg-primary/10 cursor-pointer text-xs font-semibold"
              title="Click to view, adjust or add company balance"
            >
              <Wallet className="h-4 w-4 text-primary" />
              <div className="flex items-center gap-1.5">
                <span className="text-muted-foreground hidden sm:inline">{entityName}:</span>
                <span
                  className={`font-mono font-bold ${
                    companyCurrentBalance >= 0 ? "text-emerald-400" : "text-rose-400"
                  }`}
                >
                  ₹{companyCurrentBalance.toLocaleString("en-IN", { maximumFractionDigits: 0 })}
                </span>
              </div>
            </Button>
          </div>
        </div>

        {/* Dynamic Month Selector Buttons - Only for months present in data */}
        {availableMonths.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-1 pb-1">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider mr-1">
              <Calendar className="h-3.5 w-3.5 text-emerald-400" />
              <span>Month:</span>
            </div>

            <Button
              key="all"
              size="sm"
              variant={selectedMonth === "ALL" ? "default" : "outline"}
              onClick={() => setSelectedMonth("ALL")}
              className={`h-8 text-xs font-medium rounded-lg transition-all cursor-pointer ${
                selectedMonth === "ALL"
                  ? "bg-primary text-primary-foreground shadow-sm font-semibold"
                  : "hover:bg-muted text-muted-foreground hover:text-foreground"
              }`}
            >
              All Time
            </Button>

            {availableMonths.map((m) => (
              <Button
                key={m.key}
                size="sm"
                variant={selectedMonth === m.key ? "default" : "outline"}
                onClick={() => setSelectedMonth(m.key)}
                className={`h-8 text-xs font-medium rounded-lg transition-all cursor-pointer ${
                  selectedMonth === m.key
                    ? "bg-primary text-primary-foreground shadow-sm font-semibold"
                    : "hover:bg-muted text-muted-foreground hover:text-foreground"
                }`}
              >
                {m.label}
              </Button>
            ))}
          </div>
        )}
      </div>

      {/* Separate Cash in Hand & Bank Balance Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Card className="border-emerald-500/30 bg-gradient-to-br from-card to-emerald-950/10 shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
            <div>
              <CardTitle className="text-sm font-semibold flex items-center gap-2">
                <Wallet className="h-4 w-4 text-emerald-400" />
                Cash in Hand (Live)
              </CardTitle>
              <span className="text-[11px] text-muted-foreground">{entityName}</span>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setBalanceModalOpen(true)}
              className="h-7 text-[11px] border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/10 cursor-pointer"
            >
              Set / Add Cash
            </Button>
          </CardHeader>
          <CardContent>
            <div
              className={`text-2xl font-bold font-mono ${
                companyCurrentBalance >= 0 ? "text-emerald-400" : "text-rose-400"
              }`}
            >
              ₹{companyCurrentBalance.toLocaleString("en-IN", { maximumFractionDigits: 2 })}
            </div>
            <p className="text-[11px] text-muted-foreground mt-1">
              Physical cash only (excludes bank statement reconciliation)
            </p>
          </CardContent>
        </Card>

        {bankAccounts.map((bank) => (
          <Card key={bank.id} className="border-blue-500/30 bg-gradient-to-br from-card to-blue-950/10 shadow-sm">
            <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
              <div className="min-w-0 pr-2">
                <CardTitle className="text-sm font-semibold flex items-center gap-2 truncate">
                  <Landmark className="h-4 w-4 text-blue-400 shrink-0" />
                  <span className="truncate">{bank.bank_name}</span>
                </CardTitle>
                <span className="text-[11px] font-mono text-muted-foreground">
                  A/c: {bank.account_no}{bank.branch_name ? ` • ${bank.branch_name}` : ""}
                </span>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setBalanceModalOpen(true)}
                className="h-7 text-[11px] border-blue-500/30 text-blue-400 hover:bg-blue-500/10 cursor-pointer shrink-0"
              >
                Adjust Bank
              </Button>
            </CardHeader>
            <CardContent>
              <div
                className={`text-2xl font-bold font-mono ${
                  Number(bank.current_balance || 0) >= 0 ? "text-blue-400" : "text-rose-400"
                }`}
              >
                ₹{Number(bank.current_balance || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}
              </div>
              <p className="text-[11px] text-muted-foreground mt-1">
                Separate bank balance ({bank.business_entity_name || "General"})
              </p>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* 4-Card Executive Financial Summary with Distinguished Credit Box */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {/* CARD 1: Total Cash IN */}
        <Card className="hover:border-emerald-500/30 transition-all shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <div>
              <CardTitle className="text-sm font-medium text-muted-foreground">Total Cash IN</CardTitle>
              <span className="text-[10px] text-muted-foreground font-normal">{activeMonthLabel}</span>
            </div>
            <div className="p-1.5 rounded-full bg-emerald-500/10 text-emerald-500">
              <ArrowDownLeft className="h-4 w-4" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-emerald-500">
              ₹{stats.totalIn.toLocaleString()}
            </div>
            <p className="text-xs text-muted-foreground mt-1 flex items-center justify-between">
              <span>Pure Inflow:</span>
              <span className="font-medium text-foreground">₹{stats.pureCashIn.toLocaleString()}</span>
            </p>
          </CardContent>
        </Card>

        {/* CARD 2: Total Cash OUT */}
        <Card className="hover:border-rose-500/30 transition-all shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <div>
              <CardTitle className="text-sm font-medium text-muted-foreground">Total Cash OUT</CardTitle>
              <span className="text-[10px] text-muted-foreground font-normal">{activeMonthLabel}</span>
            </div>
            <div className="p-1.5 rounded-full bg-rose-500/10 text-rose-500">
              <ArrowUpRight className="h-4 w-4" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-rose-500">
              ₹{stats.totalOut.toLocaleString()}
            </div>
            <p className="text-xs text-muted-foreground mt-1 flex items-center justify-between">
              <span>Pure Outflow:</span>
              <span className="font-medium text-foreground">₹{stats.pureCashOut.toLocaleString()}</span>
            </p>
          </CardContent>
        </Card>

        {/* CARD 3: Net Profit (Excluding Credits) with Distinguished Credit Box Inside */}
        <Card className="hover:border-primary/40 transition-all shadow-sm border-primary/20 relative overflow-hidden">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-1.5">
            <div>
              <CardTitle className="text-sm font-medium">Net Profit</CardTitle>
              <span className="text-[10px] text-muted-foreground font-normal">Excluding open credits</span>
            </div>
            <Badge variant="outline" className="border-primary/40 text-primary bg-primary/10 text-[10px] py-0 px-1.5">
              Cash Liquid
            </Badge>
          </CardHeader>
          <CardContent className="space-y-2">
            <div className={`text-2xl font-bold ${stats.netProfitExcludingCredits >= 0 ? "text-foreground" : "text-rose-500"}`}>
              ₹{stats.netProfitExcludingCredits.toLocaleString()}
            </div>

            {/* Distinguished Credit Box WITHIN Net Profit */}
            <div className="p-2 rounded-md bg-muted/60 border border-border/80 space-y-1 text-xs">
              <div className="flex items-center justify-between text-muted-foreground text-[11px]">
                <span>Credits Net Impact:</span>
                <span className={`font-semibold ${stats.creditStats.netCredit >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
                  {stats.creditStats.netCredit >= 0 ? "+" : ""}₹{stats.creditStats.netCredit.toLocaleString()}
                </span>
              </div>
              <div className="flex items-center justify-between pt-1 border-t text-[11px] font-medium">
                <span className="text-foreground">Total Incl. Credits:</span>
                <span className={`font-bold ${stats.totalProfitWithCredits >= 0 ? "text-primary" : "text-rose-400"}`}>
                  ₹{stats.totalProfitWithCredits.toLocaleString()}
                </span>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* CARD 4: Distinguished Credit Balance Box Card */}
        <Card className="hover:border-amber-500/40 transition-all shadow-sm border-amber-500/30 bg-gradient-to-br from-card via-card to-amber-500/5 relative overflow-hidden">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-1.5">
            <div>
              <CardTitle className="text-sm font-medium">Credit Balance</CardTitle>
              <span className="text-[10px] text-muted-foreground font-normal">Receivables vs Payables</span>
            </div>
            <div className="p-1.5 rounded-full bg-amber-500/10 text-amber-500">
              <HandCoins className="h-4 w-4" />
            </div>
          </CardHeader>
          <CardContent className="space-y-2">
            <div className={`text-2xl font-bold flex items-center justify-between ${
              stats.creditStats.netCredit >= 0 ? "text-emerald-400" : "text-rose-400"
            }`}>
              <span>
                {stats.creditStats.netCredit >= 0 ? "+" : ""}₹{stats.creditStats.netCredit.toLocaleString()}
              </span>
              <Badge variant="outline" className={stats.creditStats.netCredit >= 0 ? "border-emerald-500/40 text-emerald-400 bg-emerald-500/10 text-[10px]" : "border-rose-500/40 text-rose-400 bg-rose-500/10 text-[10px]"}>
                {stats.creditStats.netCredit >= 0 ? "Net To Get" : "Net To Give"}
              </Badge>
            </div>

            {/* Distinguished Breakdown */}
            <div className="grid grid-cols-2 gap-1.5 pt-0.5 text-xs">
              <div className="p-1.5 rounded bg-emerald-500/10 border border-emerald-500/20 text-emerald-400">
                <p className="text-[10px] opacity-80">To Get (Cust)</p>
                <p className="font-bold text-xs truncate">₹{stats.creditStats.totalReceivable.toLocaleString()}</p>
              </div>
              <div className="p-1.5 rounded bg-rose-500/10 border border-rose-500/20 text-rose-400">
                <p className="text-[10px] opacity-80">To Give (Supp)</p>
                <p className="font-bold text-xs truncate">₹{stats.creditStats.totalPayable.toLocaleString()}</p>
              </div>
            </div>

            <div className="pt-0.5">
              <Link 
                to="/credits" 
                className="text-[11px] text-primary hover:underline flex items-center gap-1 font-medium transition-colors"
              >
                <span>Open Credits Dashboard</span>
                <ArrowRight className="h-3 w-3" />
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* NEW MODULE: ENTERPRISE ACCOUNTING FINANCIAL KPIS */}
      <div className="space-y-3 pt-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-400" />
            <h3 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
              Accounting Financial Indicators (Accrual &amp; GAAP)
            </h3>
          </div>
          <Link to="/reports" className="text-xs text-primary hover:underline flex items-center gap-1 font-medium">
            <span>View Full Financials</span>
            <ArrowRight className="h-3 w-3" />
          </Link>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {/* KPI 1: Gross Profit % */}
          <Card className="border-blue-500/30 bg-blue-500/5">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-1.5">
              <div>
                <CardTitle className="text-sm font-medium">Gross Profit %</CardTitle>
                <span className="text-[10px] text-muted-foreground font-normal">Gross Profit / Net Sales</span>
              </div>
              <Percent className="h-4 w-4 text-blue-400" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold text-blue-400">
                {accountingKPIs.grossProfitMargin}%
              </div>
              <p className="text-[11px] text-muted-foreground mt-1 flex justify-between">
                <span>Gross Profit:</span>
                <span className="font-semibold text-foreground">₹{accountingKPIs.grossProfit.toLocaleString()}</span>
              </p>
            </CardContent>
          </Card>

          {/* KPI 2: Net Profit % */}
          <Card className="border-emerald-500/30 bg-emerald-500/5">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-1.5">
              <div>
                <CardTitle className="text-sm font-medium">Net Profit %</CardTitle>
                <span className="text-[10px] text-muted-foreground font-normal">Net Profit / Net Sales</span>
              </div>
              <TrendingUp className="h-4 w-4 text-emerald-400" />
            </CardHeader>
            <CardContent>
              <div className={`text-2xl font-bold ${accountingKPIs.netProfitMargin >= 0 ? "text-emerald-400" : "text-rose-500"}`}>
                {accountingKPIs.netProfitMargin}%
              </div>
              <p className="text-[11px] text-muted-foreground mt-1 flex justify-between">
                <span>Accounting Net:</span>
                <span className={`font-semibold ${accountingKPIs.netProfit >= 0 ? "text-foreground" : "text-rose-400"}`}>
                  ₹{accountingKPIs.netProfit.toLocaleString()}
                </span>
              </p>
            </CardContent>
          </Card>

          {/* KPI 3: Debt Ratio % */}
          <Card className="border-purple-500/30 bg-purple-500/5">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-1.5">
              <div>
                <CardTitle className="text-sm font-medium">Debt Ratio %</CardTitle>
                <span className="text-[10px] text-muted-foreground font-normal">Total Liabilities / Assets</span>
              </div>
              <Scale className="h-4 w-4 text-purple-400" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold text-purple-400">
                {accountingKPIs.debtRatio}%
              </div>
              <p className="text-[11px] text-muted-foreground mt-1 flex justify-between">
                <span>Unsettled Payables:</span>
                <span className="font-semibold text-foreground">₹{outstandingPayable.toLocaleString()}</span>
              </p>
            </CardContent>
          </Card>

          {/* KPI 4: Invoiced Sales Revenue */}
          <Card className="border-border">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-1.5">
              <div>
                <CardTitle className="text-sm font-medium">Invoiced Revenue</CardTitle>
                <span className="text-[10px] text-muted-foreground font-normal">Posted Sales Vouchers</span>
              </div>
              <Building2 className="h-4 w-4 text-primary" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">
                ₹{accountingKPIs.netSales.toLocaleString()}
              </div>
              <p className="text-[11px] text-muted-foreground mt-1 flex justify-between">
                <span>Material Cost:</span>
                <span className="font-semibold text-rose-400">₹{pnlData.totalPurchase.toLocaleString()}</span>
              </p>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Cash Flow Chart & Recent Activity */}
      <div className="grid gap-4 md:grid-cols-3 lg:grid-cols-7">
        <Card className="md:col-span-2 lg:col-span-4">
          <CardHeader>
            <CardTitle>
              Cash Flow ({selectedMonth === "ALL" ? "Last 30 Days" : activeMonthLabel})
            </CardTitle>
          </CardHeader>
          <CardContent className="pl-0">
            <div className="h-[300px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData} margin={{ top: 10, right: 30, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="colorIn" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10b981" stopOpacity={0.3}/>
                      <stop offset="95%" stopColor="#10b981" stopOpacity={0}/>
                    </linearGradient>
                    <linearGradient id="colorOut" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#f43f5e" stopOpacity={0.3}/>
                      <stop offset="95%" stopColor="#f43f5e" stopOpacity={0}/>
                    </linearGradient>
                  </defs>
                  <XAxis dataKey="date" stroke="#888888" fontSize={12} tickLine={false} axisLine={false} />
                  <YAxis 
                    stroke="#888888" 
                    fontSize={12} 
                    tickLine={false} 
                    axisLine={false} 
                    tickFormatter={(value) => `₹${value}`}
                  />
                  <Tooltip 
                    contentStyle={{ backgroundColor: 'hsl(var(--card))', borderColor: 'hsl(var(--border))' }}
                    itemStyle={{ color: 'hsl(var(--foreground))' }}
                  />
                  <Area type="monotone" dataKey="in" stroke="#10b981" fillOpacity={1} fill="url(#colorIn)" />
                  <Area type="monotone" dataKey="out" stroke="#f43f5e" fillOpacity={1} fill="url(#colorOut)" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>

        <Card className="md:col-span-1 lg:col-span-3">
          <CardHeader>
            <CardTitle>Recent Activity ({activeMonthLabel})</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-6">
              {recentTxns.length === 0 ? (
                <p className="text-muted-foreground text-sm">No transactions found for this period.</p>
              ) : (
                recentTxns.map(txn => (
                  <div key={txn.id} className="flex items-center justify-between">
                    <div className="space-y-1">
                      <p className="text-sm font-medium leading-none">
                        {txn.category_name || "Uncategorized"}
                      </p>
                      <p className="text-sm text-muted-foreground">
                        {txn.entity_name ? `With ${txn.entity_name}` : (txn.notes || "No notes")}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className={`font-bold ${txn.type === "IN" ? "text-emerald-500" : "text-rose-500"}`}>
                        {txn.type === "IN" ? "+" : "-"}₹{txn.amount.toLocaleString()}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
