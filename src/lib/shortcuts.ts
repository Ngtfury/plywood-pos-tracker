// =========================================================================
// TALLYPRIME-STYLE KEYBOARD SHORTCUTS REGISTRY & GO-TO DESTINATIONS
// src/lib/shortcuts.ts
// =========================================================================

export interface ShortcutDef {
  keys: string;
  label: string;
  description: string;
  category: 'Vouchers' | 'Navigation' | 'Actions';
}

export interface GoToDestination {
  id: string;
  title: string;
  subtitle: string;
  path?: string;
  action?: 'quick_income' | 'quick_expense' | 'balance_modal';
  shortcut?: string;
  keywords: string;
}

const SHORTCUTS_STORAGE_KEY = 'erp_tally_shortcuts_enabled';

export function isShortcutsEnabled(): boolean {
  try {
    const val = localStorage.getItem(SHORTCUTS_STORAGE_KEY);
    return val === null ? true : val === 'true';
  } catch {
    return true;
  }
}

export function setShortcutsEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(SHORTCUTS_STORAGE_KEY, String(enabled));
  } catch {
    // ignore
  }
}

export const SHORTCUTS_REGISTRY: ShortcutDef[] = [
  // Accounting & Vouchers (TallyPrime Function Keys)
  {
    keys: 'F4',
    label: 'Contra / Banking (BRS)',
    description: 'Open Bank Reconciliation & Bank/Cash Transfers',
    category: 'Vouchers',
  },
  {
    keys: 'F5',
    label: 'Payment Voucher',
    description: 'Record supplier & party payments',
    category: 'Vouchers',
  },
  {
    keys: 'F6',
    label: 'Receipt Voucher',
    description: 'Record customer receipts & collections',
    category: 'Vouchers',
  },
  {
    keys: 'F7',
    label: 'Journal Voucher',
    description: 'Open General Journal for double-entry adjustments',
    category: 'Vouchers',
  },
  {
    keys: 'F8',
    label: 'Sales Voucher',
    description: 'Open Sales Tax Invoice & Voucher register',
    category: 'Vouchers',
  },
  {
    keys: 'F9',
    label: 'Purchase Voucher',
    description: 'Open Purchase Invoice & Inward Stock register',
    category: 'Vouchers',
  },
  {
    keys: 'F10',
    label: 'Expense Voucher',
    description: 'Record operating expense vouchers',
    category: 'Vouchers',
  },

  // Actions & Quick Modals
  {
    keys: 'Alt + G',
    label: 'Go To (Universal Jump)',
    description: 'Search and jump to any screen, report, voucher, or master',
    category: 'Actions',
  },
  {
    keys: 'Alt + C',
    label: 'Create / Add New',
    description: 'Trigger the primary Create / Add button on the current screen',
    category: 'Actions',
  },
  {
    keys: 'Ctrl + A / Ctrl + S',
    label: 'Accept / Save Form',
    description: 'Save or submit the currently open voucher or modal form',
    category: 'Actions',
  },
  {
    keys: 'F2',
    label: 'Change Date',
    description: 'Focus the active Date input field',
    category: 'Actions',
  },
  {
    keys: 'Alt + I',
    label: 'Quick Income',
    description: 'Open Quick Income modal from anywhere',
    category: 'Actions',
  },
  {
    keys: 'Alt + E',
    label: 'Quick Expense',
    description: 'Open Quick Expense modal from anywhere',
    category: 'Actions',
  },
  {
    keys: 'Alt + B',
    label: 'Cash & Bank Balances',
    description: 'Open Cash-in-Hand and Bank Balance manager',
    category: 'Actions',
  },
  {
    keys: 'F1',
    label: 'Shortcuts Help',
    description: 'Open this Keyboard Shortcuts reference overlay',
    category: 'Actions',
  },
  {
    keys: 'Esc',
    label: 'Close / Back',
    description: 'Close active dialog or return to the previous page',
    category: 'Actions',
  },

  // Navigation
  {
    keys: 'Alt + D',
    label: 'Dashboard',
    description: 'Go to Financial Overview Dashboard',
    category: 'Navigation',
  },
  {
    keys: 'Alt + T',
    label: 'Transactions',
    description: 'Go to Transactions Ledger',
    category: 'Navigation',
  },
  {
    keys: 'Alt + P',
    label: 'Products & Variants',
    description: 'Go to Products Master & Units setup',
    category: 'Navigation',
  },
  {
    keys: 'Alt + M',
    label: 'Masters Setup',
    description: 'Go to Employees, Partners, Banks, COA & Units',
    category: 'Navigation',
  },
  {
    keys: 'Alt + R',
    label: 'Reports',
    description: 'Go to Financial & Accounting Reports',
    category: 'Navigation',
  },
  {
    keys: 'Alt + S',
    label: 'Settings',
    description: 'Go to Settings, Schema Sync & Shortcuts',
    category: 'Navigation',
  },
];

export const GO_TO_DESTINATIONS: GoToDestination[] = [
  { id: 'vch_sales', title: 'Sales Voucher', subtitle: 'Accounting • GST Sales Invoices', path: '/vouchers/sales', shortcut: 'F8', keywords: 'sales invoice billing f8' },
  { id: 'vch_purchase', title: 'Purchase Voucher', subtitle: 'Accounting • Supplier Purchases', path: '/vouchers/purchase', shortcut: 'F9', keywords: 'purchase supplier inward f9' },
  { id: 'vch_receipt', title: 'Receipt Voucher', subtitle: 'Accounting • Customer Collections', path: '/vouchers/receipt', shortcut: 'F6', keywords: 'receipt collection cash bank f6' },
  { id: 'vch_payment', title: 'Payment Voucher', subtitle: 'Accounting • Supplier Payments', path: '/vouchers/payment', shortcut: 'F5', keywords: 'payment disbursement supplier f5' },
  { id: 'vch_journal', title: 'Journal Voucher', subtitle: 'Accounting • General Double-Entry Journal', path: '/journal', shortcut: 'F7', keywords: 'journal adjustment debit credit f7' },
  { id: 'vch_expense', title: 'Expense Voucher', subtitle: 'Accounting • Operating Expenses', path: '/vouchers/expense', shortcut: 'F10', keywords: 'expense opex f10' },
  { id: 'banking', title: 'Bank Reconciliation (BRS)', subtitle: 'Banking • Statements & Per-Bank Balances', path: '/banking', shortcut: 'F4', keywords: 'bank contra reconciliation csv f4' },
  { id: 'act_inc', title: 'Quick Income', subtitle: 'Quick Entry • Record Cash/Bank Income', action: 'quick_income', shortcut: 'Alt+I', keywords: 'quick income cash in' },
  { id: 'act_exp', title: 'Quick Expense', subtitle: 'Quick Entry • Record Cash/Bank Expense', action: 'quick_expense', shortcut: 'Alt+E', keywords: 'quick expense cash out' },
  { id: 'act_bal', title: 'Cash & Bank Balances', subtitle: 'Balance Manager • Set or Add Cash/Bank Funds', action: 'balance_modal', shortcut: 'Alt+B', keywords: 'balance cash bank adjust' },
  { id: 'dash', title: 'Dashboard', subtitle: 'Overview • Live Cash, Bank & P&L', path: '/', shortcut: 'Alt+D', keywords: 'dashboard home overview' },
  { id: 'txns', title: 'Transactions Ledger', subtitle: 'Sales & Credits • Cashflow Register', path: '/transactions', shortcut: 'Alt+T', keywords: 'transactions ledger' },
  { id: 'credits', title: 'Credits & Receivables', subtitle: 'Sales & Credits • Customer & Supplier Dues', path: '/credits', keywords: 'credits dues receivable payable' },
  { id: 'stock', title: 'Stock Overview', subtitle: 'Inventory • Live Stock Balances & Movements', path: '/inventory', keywords: 'inventory stock sheets sqft' },
  { id: 'products', title: 'Products & Variants', subtitle: 'Inventory • Plywood, Veneer, Units & Pricing', path: '/inventory/products', shortcut: 'Alt+P', keywords: 'products variants units plywood' },
  { id: 'production', title: 'Production Management', subtitle: 'Inventory • Plywood Pressing & Veneer Ratio', path: '/production', keywords: 'production manufacturing factory' },
  { id: 'salary', title: 'Salary & Payroll Journal', subtitle: 'Accounting • Employee & Partner Payroll', path: '/salary', keywords: 'salary payroll wages' },
  { id: 'reports', title: 'Financial Reports', subtitle: 'Reports • Trial Balance, P&L & Ledgers', path: '/reports', shortcut: 'Alt+R', keywords: 'reports trial balance pnl balance sheet' },
  { id: 'biz', title: 'Business Entities & Warehouses', subtitle: 'Masters • Companies, Branches & Depots', path: '/business-entities', keywords: 'business entities company branch warehouse' },
  { id: 'contacts', title: 'Contacts (Entities Master)', subtitle: 'Masters • Customers, Suppliers & Contractors', path: '/entities', keywords: 'contacts entities customers suppliers' },
  { id: 'categories', title: 'Categories', subtitle: 'Masters • Income & Expense Categories', path: '/categories', keywords: 'categories tags' },
  { id: 'masters', title: 'Enterprise Masters Setup', subtitle: 'Masters • Employees, Partners, Banks, COA & Units', path: '/masters', shortcut: 'Alt+M', keywords: 'masters units measurement bank coa employee partner' },
  { id: 'analytics', title: 'Analytics', subtitle: 'Overview • Charts & Cashflow Trends', path: '/analytics', keywords: 'analytics charts' },
  { id: 'settings', title: 'Settings & Shortcuts', subtitle: 'System • Business Profile, Schema Sync, Shortcuts & Wipe', path: '/settings', shortcut: 'Alt+S', keywords: 'settings shortcuts schema wipe' },
];
