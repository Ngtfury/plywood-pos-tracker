// =========================================================================
// CUSTOMIZABLE NET PROFIT FORMULA ENGINE
// src/lib/financials.ts
// Persists user-controlled Net Profit formula rules in erp_settings
// (zero schema changes) so bank charges, OD interest, bank statement rows,
// Quick Income/Expense, and manual adjustments can be linked or excluded.
// =========================================================================

import { getSupabase } from './supabase';
import { getErpSettings, saveErpSetting } from './db/inventory';
import type { BankStatementTransaction } from './db/erp';

export const NET_PROFIT_CONFIG_KEY = 'net_profit_formula_config';

export interface ManualProfitAdjustment {
  id: string;
  label: string;
  type: 'ADD' | 'SUBTRACT';
  amount: number;
}

export interface NetProfitFormulaConfig {
  includeSalesVouchers: boolean;
  includePurchaseVouchers: boolean;
  includeExpenseVouchers: boolean;
  includeSalaries: boolean;
  includeBankCharges: boolean; // Auto-detected bank charges / OD interest / fees (debits)
  includeBankInterestIncome: boolean; // Auto-detected bank interest credits
  includeAllBankDebits: boolean; // Include all bank statement debits
  includeAllBankCredits: boolean; // Include all bank statement credits
  includeQuickIncome: boolean; // Non-statement Quick Income transactions
  includeQuickExpense: boolean; // Non-statement Quick Expense transactions
  includedBankStmtIds: string[]; // Explicitly linked bank statement IDs
  excludedBankStmtIds: string[]; // Explicitly unlinked bank statement IDs
  manualAdjustments: ManualProfitAdjustment[];
}

export const DEFAULT_NET_PROFIT_CONFIG: NetProfitFormulaConfig = {
  includeSalesVouchers: true,
  includePurchaseVouchers: true,
  includeExpenseVouchers: true,
  includeSalaries: true,
  includeBankCharges: true,
  includeBankInterestIncome: true,
  includeAllBankDebits: false,
  includeAllBankCredits: false,
  includeQuickIncome: false,
  includeQuickExpense: false,
  includedBankStmtIds: [],
  excludedBankStmtIds: [],
  manualAdjustments: [],
};

export function sanitizeNetProfitConfig(raw?: Partial<NetProfitFormulaConfig> | null): NetProfitFormulaConfig {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_NET_PROFIT_CONFIG };
  return {
    includeSalesVouchers: raw.includeSalesVouchers ?? DEFAULT_NET_PROFIT_CONFIG.includeSalesVouchers,
    includePurchaseVouchers: raw.includePurchaseVouchers ?? DEFAULT_NET_PROFIT_CONFIG.includePurchaseVouchers,
    includeExpenseVouchers: raw.includeExpenseVouchers ?? DEFAULT_NET_PROFIT_CONFIG.includeExpenseVouchers,
    includeSalaries: raw.includeSalaries ?? DEFAULT_NET_PROFIT_CONFIG.includeSalaries,
    includeBankCharges: raw.includeBankCharges ?? DEFAULT_NET_PROFIT_CONFIG.includeBankCharges,
    includeBankInterestIncome: raw.includeBankInterestIncome ?? DEFAULT_NET_PROFIT_CONFIG.includeBankInterestIncome,
    includeAllBankDebits: raw.includeAllBankDebits ?? DEFAULT_NET_PROFIT_CONFIG.includeAllBankDebits,
    includeAllBankCredits: raw.includeAllBankCredits ?? DEFAULT_NET_PROFIT_CONFIG.includeAllBankCredits,
    includeQuickIncome: raw.includeQuickIncome ?? DEFAULT_NET_PROFIT_CONFIG.includeQuickIncome,
    includeQuickExpense: raw.includeQuickExpense ?? DEFAULT_NET_PROFIT_CONFIG.includeQuickExpense,
    includedBankStmtIds: Array.isArray(raw.includedBankStmtIds) ? raw.includedBankStmtIds : [],
    excludedBankStmtIds: Array.isArray(raw.excludedBankStmtIds) ? raw.excludedBankStmtIds : [],
    manualAdjustments: Array.isArray(raw.manualAdjustments)
      ? raw.manualAdjustments
          .filter((a) => a && typeof a.label === 'string')
          .map((a) => ({
            id: String(a.id || `adj_${Date.now()}_${Math.random()}`),
            label: a.label,
            type: a.type === 'ADD' ? 'ADD' : 'SUBTRACT',
            amount: Number(a.amount) || 0,
          }))
      : [],
  };
}

export async function loadNetProfitFormulaConfig(): Promise<NetProfitFormulaConfig> {
  try {
    const settings = await getErpSettings();
    if (!settings[NET_PROFIT_CONFIG_KEY]) return { ...DEFAULT_NET_PROFIT_CONFIG };
    const parsed = JSON.parse(settings[NET_PROFIT_CONFIG_KEY]);
    return sanitizeNetProfitConfig(parsed);
  } catch {
    return { ...DEFAULT_NET_PROFIT_CONFIG };
  }
}

export async function saveNetProfitFormulaConfig(config: NetProfitFormulaConfig): Promise<void> {
  await saveErpSetting(NET_PROFIT_CONFIG_KEY, JSON.stringify(sanitizeNetProfitConfig(config)));
}

const BANK_CHARGE_PATTERNS: Array<{ re: RegExp; reason: string }> = [
  { re: /\bod[\s._-]*int|int[\s._-]*(?:coll|dr|deb|chg|on\s*od)|interest\s*(?:debit|charged|coll|paid|on)/i, reason: 'OD / Loan Interest' },
  { re: /\binterest\b/i, reason: 'Interest' },
  { re: /\bbank\s*chg|chg|charges?\b/i, reason: 'Bank Charge' },
  { re: /\bsms\s*(?:chg|alert|fee)?\b/i, reason: 'SMS Charge' },
  { re: /\bamc\b|annual\s*maint/i, reason: 'AMC / Annual Fee' },
  { re: /\bprocessing\s*fee|proc\s*fee|loan\s*fee|folio\b/i, reason: 'Processing / Folio Fee' },
  { re: /\bpenal|penalty|late\s*fee|min\s*bal|mab\s*chg|amb\s*chg|bounce|return\s*chg|chq\s*ret/i, reason: 'Penalty / Return Charge' },
  { re: /\bcommission|comm\.|service\s*(?:fee|chg)|gst\s*on|igst|cgst|sgst|locker|debit\s*card|pos\s*fee|imps\s*chg|neft\s*chg|rtgs\s*chg|fee\b/i, reason: 'Fee / Commission / Tax' },
];

const BANK_INTEREST_CREDIT_RE = /\bint\.?\s*cr|\binterest\s*(?:cr|credit|received|paid)?|\bint\s*paid|\bdividend\b/i;

export function classifyBankStatementRow(stmt: {
  description?: string | null;
  debit_amount?: number | null;
  credit_amount?: number | null;
}): {
  direction: 'DEBIT' | 'CREDIT' | 'NONE';
  amount: number;
  kind: 'BANK_CHARGE_OR_INT_DEBIT' | 'BANK_INTEREST_CREDIT' | 'OTHER_DEBIT' | 'OTHER_CREDIT' | 'NONE';
  matchedReason: string | null;
} {
  const debit = Number(stmt.debit_amount) || 0;
  const credit = Number(stmt.credit_amount) || 0;
  const desc = (stmt.description || '').trim();

  if (debit > 0) {
    for (const p of BANK_CHARGE_PATTERNS) {
      if (p.re.test(desc)) {
        return {
          direction: 'DEBIT',
          amount: debit,
          kind: 'BANK_CHARGE_OR_INT_DEBIT',
          matchedReason: p.reason,
        };
      }
    }
    return { direction: 'DEBIT', amount: debit, kind: 'OTHER_DEBIT', matchedReason: null };
  }

  if (credit > 0) {
    if (BANK_INTEREST_CREDIT_RE.test(desc)) {
      return {
        direction: 'CREDIT',
        amount: credit,
        kind: 'BANK_INTEREST_CREDIT',
        matchedReason: 'Interest / Dividend Credit',
      };
    }
    return { direction: 'CREDIT', amount: credit, kind: 'OTHER_CREDIT', matchedReason: null };
  }

  return { direction: 'NONE', amount: 0, kind: 'NONE', matchedReason: null };
}

export interface EvaluatedBankStmtRow {
  stmt: BankStatementTransaction;
  direction: 'DEBIT' | 'CREDIT' | 'NONE';
  amount: number;
  kind: 'BANK_CHARGE_OR_INT_DEBIT' | 'BANK_INTEREST_CREDIT' | 'OTHER_DEBIT' | 'OTHER_CREDIT' | 'NONE';
  matchedReason: string | null;
  included: boolean;
  isManualOverride: boolean;
}

export interface FinancialSnapshot {
  config: NetProfitFormulaConfig;
  totalSales: number;
  totalPurchase: number;
  grossProfit: number;
  grossProfitMargin: number;
  expenseVouchers: number;
  totalSalary: number;
  totalExpenses: number; // expense vouchers + salaries (when enabled)
  bankChargesTotal: number;
  bankInterestIncomeTotal: number;
  otherBankDebitsTotal: number;
  otherBankCreditsTotal: number;
  quickIncomeTotal: number;
  quickExpenseTotal: number;
  manualAddTotal: number;
  manualSubtractTotal: number;
  netProfit: number;
  netProfitMargin: number;
  formulaParts: string[];
  evaluatedBankStatements: EvaluatedBankStmtRow[];
}

export function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

export function computeFinancialSnapshot(params: {
  config: NetProfitFormulaConfig;
  vouchers: Array<{ voucher_type: string; total_amount: number; status?: string | null }>;
  salaryRecords: Array<{ booked_amount: number; status?: string | null }>;
  bankStatements: BankStatementTransaction[];
  transactions: Array<{ type: string; amount: number; custom_data?: any }>;
}): FinancialSnapshot {
  const { config, vouchers, salaryRecords, bankStatements, transactions } = params;
  const includedSet = new Set(config.includedBankStmtIds || []);
  const excludedSet = new Set(config.excludedBankStmtIds || []);

  let rawSales = 0;
  let rawPurchase = 0;
  let rawExpenseVch = 0;
  for (const v of vouchers) {
    if (v.status && v.status !== 'posted') continue;
    const amt = Number(v.total_amount) || 0;
    if (v.voucher_type === 'sales') rawSales += amt;
    else if (v.voucher_type === 'purchase') rawPurchase += amt;
    else if (v.voucher_type === 'expense') rawExpenseVch += amt;
  }

  let rawSalary = 0;
  for (const s of salaryRecords) {
    if (s.status && s.status !== 'paid') continue;
    rawSalary += Number(s.booked_amount) || 0;
  }

  const totalSales = config.includeSalesVouchers ? round2(rawSales) : 0;
  const totalPurchase = config.includePurchaseVouchers ? round2(rawPurchase) : 0;
  const expenseVouchers = config.includeExpenseVouchers ? round2(rawExpenseVch) : 0;
  const totalSalary = config.includeSalaries ? round2(rawSalary) : 0;
  const totalExpenses = round2(expenseVouchers + totalSalary);
  const grossProfit = round2(totalSales - totalPurchase);

  let bankChargesTotal = 0;
  let bankInterestIncomeTotal = 0;
  let otherBankDebitsTotal = 0;
  let otherBankCreditsTotal = 0;

  const evaluatedBankStatements: EvaluatedBankStmtRow[] = bankStatements.map((stmt) => {
    const cls = classifyBankStatementRow(stmt);
    let autoInclude = false;
    if (cls.kind === 'BANK_CHARGE_OR_INT_DEBIT' && config.includeBankCharges) autoInclude = true;
    if (cls.kind === 'BANK_INTEREST_CREDIT' && config.includeBankInterestIncome) autoInclude = true;
    if (cls.kind === 'OTHER_DEBIT' && config.includeAllBankDebits) autoInclude = true;
    if (cls.kind === 'OTHER_CREDIT' && config.includeAllBankCredits) autoInclude = true;

    let included = autoInclude;
    let isManualOverride = false;
    if (includedSet.has(stmt.id)) {
      included = true;
      isManualOverride = !autoInclude;
    } else if (excludedSet.has(stmt.id)) {
      included = false;
      isManualOverride = autoInclude;
    }

    if (included) {
      if (cls.kind === 'BANK_CHARGE_OR_INT_DEBIT') bankChargesTotal += cls.amount;
      else if (cls.kind === 'BANK_INTEREST_CREDIT') bankInterestIncomeTotal += cls.amount;
      else if (cls.kind === 'OTHER_DEBIT') otherBankDebitsTotal += cls.amount;
      else if (cls.kind === 'OTHER_CREDIT') otherBankCreditsTotal += cls.amount;
    }

    return {
      stmt,
      direction: cls.direction,
      amount: round2(cls.amount),
      kind: cls.kind,
      matchedReason: cls.matchedReason,
      included,
      isManualOverride,
    };
  });

  bankChargesTotal = round2(bankChargesTotal);
  bankInterestIncomeTotal = round2(bankInterestIncomeTotal);
  otherBankDebitsTotal = round2(otherBankDebitsTotal);
  otherBankCreditsTotal = round2(otherBankCreditsTotal);

  let rawQuickIn = 0;
  let rawQuickOut = 0;
  for (const t of transactions) {
    if (t.custom_data?.is_statement_imported === true) continue;
    if (t.custom_data?.is_credit_settlement === true) continue;
    const amt = Number(t.amount) || 0;
    if (t.type === 'IN') rawQuickIn += amt;
    else if (t.type === 'OUT') rawQuickOut += amt;
  }

  const quickIncomeTotal = config.includeQuickIncome ? round2(rawQuickIn) : 0;
  const quickExpenseTotal = config.includeQuickExpense ? round2(rawQuickOut) : 0;

  let manualAddTotal = 0;
  let manualSubtractTotal = 0;
  for (const adj of config.manualAdjustments || []) {
    const amt = Math.max(0, Number(adj.amount) || 0);
    if (adj.type === 'ADD') manualAddTotal += amt;
    else manualSubtractTotal += amt;
  }
  manualAddTotal = round2(manualAddTotal);
  manualSubtractTotal = round2(manualSubtractTotal);

  const netProfit = round2(
    grossProfit -
      totalExpenses -
      bankChargesTotal +
      bankInterestIncomeTotal -
      otherBankDebitsTotal +
      otherBankCreditsTotal +
      quickIncomeTotal -
      quickExpenseTotal +
      manualAddTotal -
      manualSubtractTotal
  );

  const grossProfitMargin = totalSales > 0 ? Math.round((grossProfit / totalSales) * 1000) / 10 : 0;
  const netProfitMargin = totalSales > 0 ? Math.round((netProfit / totalSales) * 1000) / 10 : 0;

  const formulaParts: string[] = [];
  if (config.includeSalesVouchers) formulaParts.push('Sales');
  if (config.includePurchaseVouchers) formulaParts.push('- Purchases');
  if (config.includeExpenseVouchers) formulaParts.push('- Expense Vouchers');
  if (config.includeSalaries) formulaParts.push('- Salaries');
  if (config.includeBankCharges) formulaParts.push('- Bank Charges/OD Int');
  if (config.includeBankInterestIncome) formulaParts.push('+ Bank Int Income');
  if (config.includeAllBankDebits) formulaParts.push('- All Bank Debits');
  if (config.includeAllBankCredits) formulaParts.push('+ All Bank Credits');
  if (config.includeQuickIncome) formulaParts.push('+ Quick Income');
  if (config.includeQuickExpense) formulaParts.push('- Quick Expense');
  if (includedSet.size > 0) formulaParts.push(`(${includedSet.size} Linked Bank Row${includedSet.size === 1 ? '' : 's'})`);
  if (manualAddTotal > 0) formulaParts.push(`+ Manual Adj (₹${manualAddTotal.toLocaleString('en-IN')})`);
  if (manualSubtractTotal > 0) formulaParts.push(`- Manual Adj (₹${manualSubtractTotal.toLocaleString('en-IN')})`);

  return {
    config,
    totalSales,
    totalPurchase,
    grossProfit,
    grossProfitMargin,
    expenseVouchers,
    totalSalary,
    totalExpenses,
    bankChargesTotal,
    bankInterestIncomeTotal,
    otherBankDebitsTotal,
    otherBankCreditsTotal,
    quickIncomeTotal,
    quickExpenseTotal,
    manualAddTotal,
    manualSubtractTotal,
    netProfit,
    netProfitMargin,
    formulaParts,
    evaluatedBankStatements,
  };
}

/**
 * Fetches period financial sources and computes the live customizable FinancialSnapshot.
 */
export async function fetchFinancialSnapshot(params: {
  businessEntityId?: string;
  fromDate?: string; // ISO YYYY-MM-DD or full timestamp
  toDate?: string;
  configOverride?: NetProfitFormulaConfig;
}): Promise<FinancialSnapshot> {
  const supabase = getSupabase();
  const fromDateOnly = params.fromDate ? params.fromDate.slice(0, 10) : undefined;
  const toDateOnly = params.toDate ? params.toDate.slice(0, 10) : undefined;
  const fromTs = fromDateOnly ? `${fromDateOnly}T00:00:00Z` : undefined;
  const toTs = toDateOnly ? `${toDateOnly}T23:59:59Z` : undefined;

  let qVch = supabase
    .from('vouchers')
    .select('voucher_type, total_amount, status, voucher_date')
    .eq('status', 'posted');
  if (params.businessEntityId) qVch = qVch.eq('business_entity_id', params.businessEntityId);
  if (fromTs) qVch = qVch.gte('voucher_date', fromTs);
  if (toTs) qVch = qVch.lte('voucher_date', toTs);

  let qSal = supabase
    .from('salary_records')
    .select('booked_amount, status, voucher_date')
    .eq('status', 'paid');
  if (params.businessEntityId) qSal = qSal.eq('business_entity_id', params.businessEntityId);
  if (fromTs) qSal = qSal.gte('voucher_date', fromTs);
  if (toTs) qSal = qSal.lte('voucher_date', toTs);

  let qBst = supabase
    .from('bank_statement_transactions')
    .select('*, bank_accounts(bank_name, account_no, business_entity_id)')
    .order('txn_date', { ascending: false });
  if (fromDateOnly) qBst = qBst.gte('txn_date', fromDateOnly);
  if (toDateOnly) qBst = qBst.lte('txn_date', toDateOnly);

  let qTxn = supabase
    .from('transactions')
    .select('id, type, amount, date, custom_data');
  if (fromTs) qTxn = qTxn.gte('date', fromTs);
  if (toTs) qTxn = qTxn.lte('date', toTs);

  const [config, vchRes, salRes, bstRes, txnRes] = await Promise.all([
    params.configOverride ? Promise.resolve(params.configOverride) : loadNetProfitFormulaConfig(),
    qVch,
    qSal,
    qBst,
    qTxn,
  ]);

  const bankStatements = ((bstRes.data || []) as any[])
    .filter((r) => {
      if (!params.businessEntityId) return true;
      const bankBiz = r.bank_accounts?.business_entity_id;
      return !bankBiz || bankBiz === params.businessEntityId;
    })
    .map((r) => ({
      ...r,
      bank_name: r.bank_accounts?.bank_name ?? undefined,
      account_no: r.bank_accounts?.account_no ?? undefined,
      reference: r.reference || r.reference_no || null,
      balance: r.balance != null ? r.balance : (r.balance_after != null ? r.balance_after : null),
    })) as BankStatementTransaction[];

  return computeFinancialSnapshot({
    config,
    vouchers: (vchRes.data || []) as any[],
    salaryRecords: (salRes.data || []) as any[],
    bankStatements,
    transactions: (txnRes.data || []) as any[],
  });
}
