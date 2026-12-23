// =========================================================================
// EXCEL (.XLSX) WORKBOOK EXPORT UTILITY
// src/lib/excelExport.ts
// Uses SheetJS (xlsx) to generate clean multi-sheet Excel files for all
// financial reports, P&L breakdowns, bank reconciliation rows, and registers.
// =========================================================================

import * as XLSX from 'xlsx';
import type { FinancialSnapshot } from './financials';
import type { StockBalance, ProductionEntry, Voucher, SalaryRecord } from './db/erp';
import type { Transaction } from './db/queries';

export interface ExcelSheetData {
  name: string;
  headers: string[];
  rows: (string | number | boolean | null | undefined)[][];
}

function autoFitColumns(ws: XLSX.WorkSheet, headers: string[], rows: (string | number | boolean | null | undefined)[][]) {
  const widths = headers.map((h, colIdx) => {
    let maxLen = String(h).length;
    for (const r of rows) {
      const len = String(r[colIdx] ?? '').length;
      if (len > maxLen) maxLen = len;
    }
    return { wch: Math.min(48, Math.max(12, maxLen + 3)) };
  });
  ws['!cols'] = widths;
}

function sanitizeSheetName(name: string): string {
  return name.replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31) || 'Sheet';
}

export function exportSheetsToExcel(filename: string, sheets: ExcelSheetData[]): void {
  const wb = XLSX.utils.book_new();
  for (const sheet of sheets) {
    const aoa = [sheet.headers, ...sheet.rows.map((r) => r.map((c) => (c == null ? '' : c)))];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    autoFitColumns(ws, sheet.headers, sheet.rows);
    XLSX.utils.book_append_sheet(wb, ws, sanitizeSheetName(sheet.name));
  }
  const safeName = filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`;
  XLSX.writeFile(wb, safeName);
}

export function exportFullFinancialsToExcel(params: {
  fromDate: string;
  toDate: string;
  snapshot: FinancialSnapshot;
  vouchers: Voucher[];
  salaryRecords: SalaryRecord[];
  stockBalances: StockBalance[];
  productionRuns: ProductionEntry[];
  transactions?: Transaction[];
}): void {
  const { fromDate, toDate, snapshot, vouchers, salaryRecords, stockBalances, productionRuns, transactions } = params;

  const pnlRows: (string | number)[][] = [
    ['Period', `${fromDate} to ${toDate}`],
    ['Active Net Profit Formula', snapshot.formulaParts.join(' ') || 'Custom'],
    ['', ''],
    ['1. Revenue from Operations (Sales Vouchers)', snapshot.totalSales],
    ['2. Cost of Materials / Purchases', -snapshot.totalPurchase],
    ['GROSS PROFIT (1 - 2)', snapshot.grossProfit],
    ['Gross Profit Margin (%)', `${snapshot.grossProfitMargin}%`],
    ['', ''],
    ['3. Expense Vouchers', -snapshot.expenseVouchers],
    ['4. Employee & Partner Salaries', -snapshot.totalSalary],
    ['5. Linked Bank Charges / OD Interest (Debits)', -snapshot.bankChargesTotal],
    ['6. Linked Bank Interest Income (Credits)', snapshot.bankInterestIncomeTotal],
  ];

  if (snapshot.otherBankDebitsTotal > 0) {
    pnlRows.push(['7. Other Linked Bank Debits', -snapshot.otherBankDebitsTotal]);
  }
  if (snapshot.otherBankCreditsTotal > 0) {
    pnlRows.push(['8. Other Linked Bank Credits', snapshot.otherBankCreditsTotal]);
  }
  if (snapshot.quickIncomeTotal > 0) {
    pnlRows.push(['9. Linked Quick Income (Non-Statement)', snapshot.quickIncomeTotal]);
  }
  if (snapshot.quickExpenseTotal > 0) {
    pnlRows.push(['10. Linked Quick Expense (Non-Statement)', -snapshot.quickExpenseTotal]);
  }
  for (const adj of snapshot.config.manualAdjustments || []) {
    pnlRows.push([
      `Manual Adj: ${adj.label} (${adj.type === 'ADD' ? '+' : '-'})`,
      adj.type === 'ADD' ? Number(adj.amount) || 0 : -(Number(adj.amount) || 0),
    ]);
  }
  pnlRows.push(['', '']);
  pnlRows.push(['NET PROFIT', snapshot.netProfit]);
  pnlRows.push(['Net Profit Margin (%)', `${snapshot.netProfitMargin}%`]);

  const sheets: ExcelSheetData[] = [
    {
      name: 'P&L Summary',
      headers: ['Particulars', 'Amount (INR)'],
      rows: pnlRows,
    },
    {
      name: 'Bank Recon & Charges',
      headers: [
        'Date',
        'Bank Account',
        'Description',
        'Reference',
        'Debit (INR)',
        'Credit (INR)',
        'Balance (INR)',
        'Auto Classification',
        'Included in Net Profit',
        'Manual Override',
      ],
      rows: snapshot.evaluatedBankStatements.map((row) => [
        row.stmt.txn_date ? row.stmt.txn_date.slice(0, 10) : '',
        row.stmt.bank_name ? `${row.stmt.bank_name}${row.stmt.account_no ? ` (${row.stmt.account_no})` : ''}` : '',
        row.stmt.description || '',
        row.stmt.reference || '',
        Number(row.stmt.debit_amount) || 0,
        Number(row.stmt.credit_amount) || 0,
        row.stmt.balance != null ? Number(row.stmt.balance) : '',
        row.matchedReason || row.kind.replace(/_/g, ' '),
        row.included ? 'YES' : 'NO',
        row.isManualOverride ? 'YES' : 'NO',
      ]),
    },
    {
      name: 'Vouchers Register',
      headers: [
        'Voucher #',
        'Type',
        'Date',
        'Party',
        'Subtotal (INR)',
        'Tax (INR)',
        'Total (INR)',
        'Paid (INR)',
        'Balance Due (INR)',
        'Payment Method',
        'Payment Status',
        'Status',
      ],
      rows: vouchers.map((v) => [
        v.voucher_number,
        v.voucher_type,
        v.voucher_date ? v.voucher_date.slice(0, 10) : '',
        v.party_entity_name || '',
        Number(v.subtotal) || 0,
        Number(v.tax_amount) || 0,
        Number(v.total_amount) || 0,
        Number(v.paid_amount) || 0,
        Number(v.balance_due) || 0,
        v.payment_method || '',
        v.payment_status,
        v.status,
      ]),
    },
    {
      name: 'Salary Register',
      headers: ['Month', 'Frequency', 'Payee', 'Type', 'Booked (INR)', 'Paid (INR)', 'Pending (INR)', 'Status'],
      rows: salaryRecords.map((s) => [
        s.salary_month,
        s.salary_frequency || 'monthly',
        s.payee_name,
        s.payee_type,
        Number(s.booked_amount) || 0,
        Number(s.paid_amount) || 0,
        Number(s.pending_amount) || 0,
        s.status,
      ]),
    },
    {
      name: 'Stock Position',
      headers: ['Product', 'Category', 'Size', 'Thickness', 'Sheets', 'Sq.Ft', 'Pieces', 'Entity'],
      rows: stockBalances.map((s) => [
        s.product_name || '',
        s.product_category || '',
        s.variant_size || '',
        s.variant_thickness || '',
        Number(s.qty_sheets) || 0,
        Number(s.qty_sqft) || 0,
        Number(s.qty_pieces) || 0,
        s.business_entity_name || '',
      ]),
    },
    {
      name: 'Production Register',
      headers: ['Date', 'Plywood', 'Size', 'Thickness', 'Sheets Output', 'Sq.Ft Output', 'Face Veneer Consumed', 'Status'],
      rows: productionRuns.map((p) => [
        p.production_date ? p.production_date.slice(0, 10) : '',
        p.plywood_product_name || '',
        p.variant_size || '',
        p.variant_thickness || '',
        Number(p.sheets_produced) || 0,
        Number(p.sqft_produced) || 0,
        Number(p.face_veneer_consumed) || 0,
        p.status,
      ]),
    },
  ];

  if (transactions && transactions.length > 0) {
    sheets.push({
      name: 'Transactions',
      headers: ['Date', 'Type', 'Category', 'Entity', 'Amount (INR)', 'Total Bill', 'Balance Due', 'Credit Status', 'Notes'],
      rows: transactions.map((t) => [
        t.date ? t.date.slice(0, 10) : '',
        t.type,
        t.category_name || '',
        t.entity_name || '',
        Number(t.amount) || 0,
        t.total_amount != null ? Number(t.total_amount) : Number(t.amount) || 0,
        Number(t.balance_due) || 0,
        t.credit_status || 'PAID',
        t.notes || '',
      ]),
    });
  }

  exportSheetsToExcel(`Financials_${fromDate}_to_${toDate}.xlsx`, sheets);
}
