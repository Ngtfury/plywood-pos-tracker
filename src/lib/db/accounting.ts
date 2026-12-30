// ============================================================
// ACCOUNTING DATABASE QUERIES
// src/lib/db/accounting.ts
// ============================================================
import { getSupabase } from '../supabase';
import { recordAuditLog } from './audit';
import { getBusinessEntities } from './inventory';
export { getBusinessEntities };
import type {
  Account, Voucher, VoucherLine, JournalEntry,
  SalaryRecord, Employee, Partner, BankAccount, PartyCreditWarning,
} from './erp';
import { parseVoucherReference, computeNextVoucherNumber } from './erp';

// ---- Accounts (Chart of Accounts) ----

export async function getAccounts(type?: string): Promise<Account[]> {
  const supabase = getSupabase();
  let q = supabase.from('accounts').select('*').order('account_type').order('name');
  if (type) q = q.eq('account_type', type);
  const { data, error } = await q;
  if (error) { console.warn('Error fetching accounts:', error.message); return []; }
  return (data || []) as Account[];
}

export async function upsertAccount(data: Partial<Account>, oldData?: Partial<Account>): Promise<string> {
  const supabase = getSupabase();
  const id = data.id || `acc_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
  const row = {
    id,
    name: data.name ? data.name.trim() : 'Unnamed Account',
    account_type: data.account_type!,
    sub_type: data.sub_type || null,
    parent_id: data.parent_id || null,
    is_system: data.is_system != null ? data.is_system : false,
    is_active: data.is_active !== false,
  };
  const { error } = await supabase.from('accounts').upsert([row]);
  if (error) { console.error('Error upserting account:', error); throw error; }

  await recordAuditLog({
    entity_type: 'accounts',
    record_id: id,
    old_values: oldData,
    new_values: row,
    action: data.id ? 'UPDATE' : 'CREATE',
  });

  return id;
}

// ---- Vouchers ----

export async function getVouchers(params: {
  businessEntityId?: string;
  voucherType?: string;
  partyEntityId?: string;
  fromDate?: string;
  toDate?: string;
  paymentStatus?: string;
  limit?: number;
}): Promise<Voucher[]> {
  const supabase = getSupabase();
  let q = supabase
    .from('vouchers')
    .select(`
      *,
      business_entities(name, gstin, address, phone),
      entities(name, type, gstin, address, phone),
      bank_accounts(bank_name, account_no, ifsc, branch_name),
      voucher_lines(id, product_id, variant_id, description, unit, quantity, quantity_sqft, rate, tax_percent, tax_amount, line_total)
    `)
    .eq('status', 'posted')
    .order('voucher_date', { ascending: false });

  if (params.businessEntityId) q = q.eq('business_entity_id', params.businessEntityId);
  if (params.voucherType) q = q.eq('voucher_type', params.voucherType);
  if (params.partyEntityId) q = q.eq('party_entity_id', params.partyEntityId);
  if (params.fromDate) q = q.gte('voucher_date', params.fromDate);
  if (params.toDate) q = q.lte('voucher_date', params.toDate);
  if (params.paymentStatus) q = q.eq('payment_status', params.paymentStatus);
  if (params.limit) q = q.limit(params.limit);

  const { data, error } = await q;
  if (error) { console.warn('Error fetching vouchers:', error.message); return []; }

  return ((data || []) as any[]).map(r => {
    const meta = parseVoucherReference(r.reference);
    return {
      ...r,
      business_entity_name: r.business_entities?.name ?? undefined,
      party_entity_name: r.entities?.name ?? undefined,
      party_entity_type: r.entities?.type ?? undefined,
      bank_name: r.bank_accounts?.bank_name ?? undefined,
      account_no: r.bank_accounts?.account_no ?? undefined,
      bank_ifsc: r.bank_accounts?.ifsc ?? undefined,
      bank_branch: r.bank_accounts?.branch_name ?? undefined,
      transport: meta.transport,
      shipping: meta.shipping,
      round_off: meta.roundOff,
      tax_split: meta.taxSplit,
      lines: Array.isArray(r.voucher_lines) ? r.voucher_lines : undefined,
    };
  });
}

export async function getVoucherWithLines(voucherId: string): Promise<Voucher | null> {
  const supabase = getSupabase();
  let data: any = null;
  let error: any = null;

  // Primary query with full joined metadata (NO duplicate voucher_lines embed!)
  const primary = await supabase
    .from('vouchers')
    .select(`
      *,
      business_entities(name, gstin, address, phone),
      entities(name, type, gstin, address, phone),
      bank_accounts(bank_name, account_no, ifsc, branch_name),
      voucher_lines(
        *,
        products(name, brand, category),
        product_variants(size, thickness, sqft_per_sheet)
      )
    `)
    .eq('id', voucherId)
    .single();

  data = primary.data;
  error = primary.error;

  // Resilient fallback if an optional joined column is absent in an older schema cache
  if (error || !data) {
    console.warn('Primary getVoucherWithLines failed, retrying fallback:', error?.message);
    const [vRes, lRes] = await Promise.all([
      supabase.from('vouchers').select('*').eq('id', voucherId).single(),
      supabase.from('voucher_lines').select('*').eq('voucher_id', voucherId).order('line_no', { ascending: true }),
    ]);
    if (vRes.error || !vRes.data) {
      console.error('Fallback getVoucherWithLines failed:', vRes.error?.message);
      return null;
    }
    const v = vRes.data as any;
    const [beRes, entRes, bankRes] = await Promise.all([
      v.business_entity_id
        ? supabase.from('business_entities').select('name, gstin, address, phone').eq('id', v.business_entity_id).maybeSingle()
        : Promise.resolve({ data: null }),
      v.party_entity_id
        ? supabase.from('entities').select('name, type, gstin, address, phone').eq('id', v.party_entity_id).maybeSingle()
        : Promise.resolve({ data: null }),
      v.bank_account_id
        ? supabase.from('bank_accounts').select('bank_name, account_no, ifsc, branch_name').eq('id', v.bank_account_id).maybeSingle()
        : Promise.resolve({ data: null }),
    ]);
    data = {
      ...v,
      business_entities: beRes.data,
      entities: entRes.data,
      bank_accounts: bankRes.data,
      voucher_lines: lRes.data || [],
    };
  }

  const r = data as any;
  const meta = parseVoucherReference(r.reference);
  return {
    ...r,
    business_entity_name: r.business_entities?.name ?? undefined,
    business_entity_gstin: r.business_entities?.gstin ?? undefined,
    business_entity_address: r.business_entities?.address ?? undefined,
    party_entity_name: r.entities?.name ?? undefined,
    party_entity_gstin: r.entities?.gstin ?? undefined,
    party_entity_address: r.entities?.address ?? undefined,
    party_entity_type: r.entities?.type ?? undefined,
    bank_name: r.bank_accounts?.bank_name ?? undefined,
    account_no: r.bank_accounts?.account_no ?? undefined,
    bank_ifsc: r.bank_accounts?.ifsc ?? undefined,
    bank_branch: r.bank_accounts?.branch_name ?? undefined,
    transport: meta.transport,
    shipping: meta.shipping,
    round_off: meta.roundOff,
    tax_split: meta.taxSplit,
    lines: (r.voucher_lines || []).map((l: any) => ({
      ...l,
      product_name: l.products?.name ?? undefined,
      variant_size: l.product_variants?.size ?? null,
      variant_thickness: l.product_variants?.thickness ?? null,
    })),
  };
}

export async function getNextVoucherNumber(prefix: string, businessEntityId?: string): Promise<string> {
  const supabase = getSupabase();
  const year = new Date().getFullYear();

  const voucherTypeMap: Record<string, string> = {
    SAL: 'sales',
    PUR: 'purchase',
    PAY: 'payment',
    RCP: 'receipt',
    EXP: 'expense',
  };
  const voucherType = voucherTypeMap[prefix.toUpperCase()];

  try {
    let q = supabase
      .from('vouchers')
      .select('voucher_number, created_at')
      .order('created_at', { ascending: false })
      .limit(100);

    if (voucherType) {
      q = q.eq('voucher_type', voucherType);
    }
    if (businessEntityId) {
      q = q.eq('business_entity_id', businessEntityId);
    }

    const { data, error } = await q;
    if (error) {
      console.warn('Error fetching vouchers for next number:', error.message);
      return `${prefix}-${year}-0001`;
    }

    return computeNextVoucherNumber(prefix, data || [], year);
  } catch (err) {
    console.warn('Error computing next voucher number:', err);
    return `${prefix}-${year}-0001`;
  }
}

export async function insertVoucher(voucher: Omit<Voucher, 'id' | 'created_at' | 'lines'> & { lines: Omit<VoucherLine, 'id' | 'voucher_id' | 'created_at'>[] }): Promise<string> {
  const supabase = getSupabase();
  const id = `vch_${Date.now()}_${Math.floor(Math.random() * 1000)}`;

  const voucherRow = {
    id,
    business_entity_id: voucher.business_entity_id,
    voucher_type: voucher.voucher_type,
    voucher_number: voucher.voucher_number,
    voucher_date: voucher.voucher_date,
    party_entity_id: voucher.party_entity_id || null,
    subtotal: voucher.subtotal,
    tax_amount: voucher.tax_amount,
    total_amount: voucher.total_amount,
    paid_amount: voucher.paid_amount,
    balance_due: voucher.balance_due,
    payment_status: voucher.payment_status,
    payment_method: voucher.payment_method || null,
    bank_account_id: voucher.bank_account_id || null,
    reference: voucher.reference || null,
    narration: voucher.narration || null,
    source_transaction_id: voucher.source_transaction_id || null,
    status: 'posted',
  };

  const lineRows = (voucher.lines || []).map((l, i) => ({
    id: `vl_${Date.now()}_${i}_${Math.floor(Math.random() * 1000)}`,
    voucher_id: id,
    line_no: l.line_no || i + 1,
    product_id: l.product_id || null,
    variant_id: l.variant_id || null,
    description: l.description || null,
    unit: l.unit || null,
    quantity: l.quantity,
    quantity_sqft: l.quantity_sqft || null,
    rate: l.rate,
    tax_percent: l.tax_percent || 0,
    tax_amount: l.tax_amount || 0,
    line_total: l.line_total,
    debit_account_id: l.debit_account_id || null,
    credit_account_id: l.credit_account_id || null,
  }));

  // All formal vouchers must be posted by the database transaction.
  let { data: rpcVoucherId, error: rpcErr } = await supabase.rpc('post_voucher_atomic', {
    p_voucher: voucherRow,
    p_lines: lineRows,
  });

  // If a legacy database constraint chk_vouchers_math (<= 0.05) rejects round-off, retry with exact sum
  if (rpcErr && rpcErr.message && rpcErr.message.includes('chk_vouchers_math')) {
    console.warn('Voucher post triggered strict math constraint; retrying with unrounded sum');
    const exactTotal = Math.round((voucher.subtotal + voucher.tax_amount) * 100) / 100;
    const adjustedDue = Math.max(0, Math.round((exactTotal - voucher.paid_amount) * 100) / 100);
    const retryRow = {
      ...voucherRow,
      total_amount: exactTotal,
      balance_due: adjustedDue,
      payment_status: adjustedDue <= 0 ? 'paid' : voucher.paid_amount > 0 ? 'partial' : 'unpaid',
    };
    const retryRes = await supabase.rpc('post_voucher_atomic', {
      p_voucher: retryRow,
      p_lines: lineRows,
    });
    rpcVoucherId = retryRes.data;
    rpcErr = retryRes.error;
  }

  if (!rpcErr && rpcVoucherId) {
    return rpcVoucherId as string;
  }

  if (rpcErr) {
    console.error('Atomic voucher posting failed:', rpcErr);
    throw new Error(rpcErr.message);
  }
  if (!rpcVoucherId) throw new Error('Atomic voucher posting returned no voucher ID.');
  return rpcVoucherId as string;
}

export async function cancelVoucher(id: string): Promise<void> {
  const supabase = getSupabase();
  const { error: rpcErr } = await supabase.rpc('cancel_voucher_atomic', { p_voucher_id: id });
  if (!rpcErr) return;

  throw new Error(rpcErr.message);
}

export async function deleteVoucher(id: string): Promise<void> {
  const supabase = getSupabase();
  const { error: rpcErr } = await supabase.rpc('delete_voucher_atomic', { p_voucher_id: id });
  if (!rpcErr) return;

  throw new Error(rpcErr.message);
}

/**
 * Applies a receipt/payment settlement against an open sales/purchase voucher,
 * updating its paid_amount, balance_due, and payment_status.
 */
export async function applyVoucherSettlement(
  targetVoucherId: string,
  settlementAmount: number
): Promise<void> {
  if (!targetVoucherId || targetVoucherId === 'none' || settlementAmount <= 0) return;
  const supabase = getSupabase();
  const { data: target, error: fetchErr } = await supabase
    .from('vouchers')
    .select('id, total_amount, paid_amount, balance_due')
    .eq('id', targetVoucherId)
    .single();

  if (fetchErr || !target) {
    console.warn('Could not load target voucher for settlement:', fetchErr?.message);
    return;
  }

  const total = Number(target.total_amount) || 0;
  const currentPaid = Number(target.paid_amount) || 0;
  const newPaid = Math.min(total, Math.round((currentPaid + settlementAmount) * 100) / 100);
  const newDue = Math.max(0, Math.round((total - newPaid) * 100) / 100);
  const newStatus = newDue <= 0 ? 'paid' : newPaid > 0 ? 'partial' : 'unpaid';

  const { error: updErr } = await supabase
    .from('vouchers')
    .update({
      paid_amount: newPaid,
      balance_due: newDue,
      payment_status: newStatus,
      updated_at: new Date().toISOString(),
    })
    .eq('id', targetVoucherId);

  if (updErr) {
    console.warn('Failed to update settled voucher balance:', updErr.message);
  }
}

/**
 * Updates an existing voucher atomically by reversing/deleting the old voucher
 * and posting the updated voucher (restoring the snapshot if posting fails).
 */
export async function updateVoucher(
  existingId: string,
  voucher: Omit<Voucher, 'id' | 'created_at' | 'lines'> & { lines: Omit<VoucherLine, 'id' | 'voucher_id' | 'created_at'>[] }
): Promise<string> {
  const oldSnapshot = await getVoucherWithLines(existingId);
  await deleteVoucher(existingId);

  try {
    const newId = await insertVoucher(voucher);
    await recordAuditLog({
      entity_type: 'vouchers',
      record_id: newId,
      old_values: oldSnapshot,
      new_values: voucher,
      action: 'UPDATE',
    });
    return newId;
  } catch (err) {
    // Attempt rollback restore of the previous voucher if re-posting failed
    if (oldSnapshot) {
      try {
        await insertVoucher({
          business_entity_id: oldSnapshot.business_entity_id,
          voucher_type: oldSnapshot.voucher_type,
          voucher_number: oldSnapshot.voucher_number,
          voucher_date: oldSnapshot.voucher_date,
          party_entity_id: oldSnapshot.party_entity_id,
          subtotal: oldSnapshot.subtotal,
          tax_amount: oldSnapshot.tax_amount,
          total_amount: oldSnapshot.total_amount,
          paid_amount: oldSnapshot.paid_amount,
          balance_due: oldSnapshot.balance_due,
          payment_status: oldSnapshot.payment_status,
          payment_method: oldSnapshot.payment_method,
          bank_account_id: oldSnapshot.bank_account_id,
          reference: oldSnapshot.reference,
          narration: oldSnapshot.narration,
          source_transaction_id: oldSnapshot.source_transaction_id,
          status: 'posted',
          lines: (oldSnapshot.lines || []).map((l, idx) => ({
            line_no: l.line_no || idx + 1,
            product_id: l.product_id,
            variant_id: l.variant_id,
            description: l.description,
            unit: l.unit,
            quantity: l.quantity,
            quantity_sqft: l.quantity_sqft,
            rate: l.rate,
            tax_percent: l.tax_percent,
            tax_amount: l.tax_amount,
            line_total: l.line_total,
            debit_account_id: l.debit_account_id,
            credit_account_id: l.credit_account_id,
          })),
        });
      } catch (rollbackErr) {
        console.error('Failed to restore original voucher after update failure:', rollbackErr);
      }
    }
    throw err;
  }
}

// ---- Journal Entries ----

export async function getJournalEntries(params: {
  businessEntityId?: string;
  fromDate?: string;
  toDate?: string;
  status?: string;
  limit?: number;
}): Promise<JournalEntry[]> {
  const supabase = getSupabase();
  let q = supabase
    .from('journal_entries')
    .select(`*, business_entities(name), journal_lines(*, accounts(name, account_type))`)
    .order('entry_date', { ascending: false });

  if (params.status && params.status !== 'all') {
    q = q.eq('status', params.status);
  }
  if (params.businessEntityId) q = q.eq('business_entity_id', params.businessEntityId);
  if (params.fromDate) q = q.gte('entry_date', params.fromDate);
  if (params.toDate) q = q.lte('entry_date', params.toDate);
  if (params.limit) q = q.limit(params.limit);

  const { data, error } = await q;
  if (error) { console.warn('Error fetching journal_entries:', error.message); return []; }

  return ((data || []) as any[]).map(r => ({
    ...r,
    business_entity_name: r.business_entities?.name ?? undefined,
    lines: (r.journal_lines || []).map((l: any) => ({
      ...l,
      account_name: l.accounts?.name ?? undefined,
      account_type: l.accounts?.account_type ?? undefined,
    })),
  }));
}

export async function insertJournalEntry(params: {
  business_entity_id: string;
  entry_date: string;
  reference?: string | null;
  narration: string;
  lines: { account_id: string; debit_amount: number; credit_amount: number; narration?: string }[];
}): Promise<string> {
  const supabase = getSupabase();

  const totalDebit = params.lines.reduce((s, l) => s + (l.debit_amount || 0), 0);
  const totalCredit = params.lines.reduce((s, l) => s + (l.credit_amount || 0), 0);

  if (Math.abs(totalDebit - totalCredit) > 0.001) {
    throw new Error(`Journal entry is unbalanced. Debit: ${totalDebit}, Credit: ${totalCredit}`);
  }

  const { data, error } = await supabase.rpc('post_journal_entry', {
    p_business_entity_id: params.business_entity_id,
    p_entry_date: params.entry_date,
    p_reference: params.reference || null,
    p_narration: params.narration,
    p_lines: params.lines,
  });
  if (error) { console.error('Atomic journal posting failed:', error); throw error; }
  return data as string;
}

export async function updateJournalEntry(params: {
  id: string;
  entry_date: string;
  reference?: string | null;
  narration: string;
  lines: { account_id: string; debit_amount: number; credit_amount: number; narration?: string }[];
}): Promise<void> {
  const supabase = getSupabase();

  const totalDebit = params.lines.reduce((s, l) => s + (l.debit_amount || 0), 0);
  const totalCredit = params.lines.reduce((s, l) => s + (l.credit_amount || 0), 0);

  if (Math.abs(totalDebit - totalCredit) > 0.001) {
    throw new Error(`Journal entry is unbalanced. Debit: ${totalDebit}, Credit: ${totalCredit}`);
  }

  const { error } = await supabase.rpc('update_journal_entry', {
    p_journal_id: params.id,
    p_entry_date: params.entry_date,
    p_reference: params.reference || null,
    p_narration: params.narration,
    p_lines: params.lines,
  });
  if (error) {
    console.error('Update journal entry failed:', error);
    throw error;
  }
}

export async function cancelJournalEntry(id: string): Promise<void> {
  const supabase = getSupabase();
  const { error: rpcErr } = await supabase.rpc('cancel_journal_entry_atomic', { p_journal_id: id });
  if (!rpcErr) return;

  throw new Error(rpcErr.message);
}

export async function deleteJournalEntry(id: string): Promise<void> {
  const supabase = getSupabase();
  const { error: rpcErr } = await supabase.rpc('delete_journal_entry_atomic', { p_journal_id: id });
  if (!rpcErr) return;

  throw new Error(rpcErr.message);
}

export async function deleteAccount(id: string): Promise<void> {
  const supabase = getSupabase();
  const { error } = await supabase.from('accounts').delete().eq('id', id).eq('is_system', false);
  if (error) {
    console.error('Error deleting account:', error);
    throw error;
  }
  await recordAuditLog({
    entity_type: 'accounts',
    record_id: id,
    old_values: null,
    new_values: { deleted: true },
    action: 'DELETE',
  });
}

// ---- Employees ----

export async function getEmployees(): Promise<Employee[]> {
  const supabase = getSupabase();
  const { data, error } = await supabase.from('employees').select('*').order('name');
  if (error) { console.warn('Error fetching employees:', error.message); return []; }
  return (data || []) as Employee[];
}

export async function upsertEmployee(data: Partial<Employee>, oldData?: Partial<Employee>): Promise<string> {
  const supabase = getSupabase();
  const id = data.id || `emp_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
  const row: Record<string, any> = {
    id,
    name: data.name ? data.name.trim() : 'Unnamed Employee',
    designation: data.designation || null,
    phone: data.phone || null,
    bank_account_no: data.bank_account_no || null,
    ifsc: data.ifsc || null,
    monthly_salary: data.monthly_salary != null ? Number(data.monthly_salary) : 0,
    is_active: data.is_active !== false,
  };
  if (data.join_date) row.join_date = data.join_date;

  const { error } = await supabase.from('employees').upsert([row]);
  if (error) throw error;

  await recordAuditLog({
    entity_type: 'employees',
    record_id: id,
    old_values: oldData,
    new_values: row,
    action: data.id ? 'UPDATE' : 'CREATE',
  });

  return id;
}

export async function deleteEmployee(id: string): Promise<void> {
  const supabase = getSupabase();
  const { error } = await supabase.from('employees').delete().eq('id', id);
  if (error) throw error;
  await recordAuditLog({
    entity_type: 'employees',
    record_id: id,
    old_values: null,
    new_values: { deleted: true },
    action: 'DELETE',
  });
}

// ---- Partners ----

export async function getPartners(): Promise<Partner[]> {
  const supabase = getSupabase();
  const { data, error } = await supabase.from('partners').select('*').order('name');
  if (error) { console.warn('Error fetching partners:', error.message); return []; }
  return (data || []) as Partner[];
}

export async function upsertPartner(data: Partial<Partner>, oldData?: Partial<Partner>): Promise<string> {
  const supabase = getSupabase();
  const id = data.id || `ptr_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
  const row = {
    id,
    name: data.name ? data.name.trim() : 'Unnamed Partner',
    phone: data.phone || null,
    address: data.address || null,
    monthly_remun: data.monthly_remun != null ? Number(data.monthly_remun) : 0,
    profit_share_pct: data.profit_share_pct != null ? Number(data.profit_share_pct) : 0,
    is_active: data.is_active !== false,
  };
  const { error } = await supabase.from('partners').upsert([row]);
  if (error) throw error;

  await recordAuditLog({
    entity_type: 'partners',
    record_id: id,
    old_values: oldData,
    new_values: row,
    action: data.id ? 'UPDATE' : 'CREATE',
  });

  return id;
}

export async function deletePartner(id: string): Promise<void> {
  const supabase = getSupabase();
  const { error } = await supabase.from('partners').delete().eq('id', id);
  if (error) throw error;
  await recordAuditLog({
    entity_type: 'partners',
    record_id: id,
    old_values: null,
    new_values: { deleted: true },
    action: 'DELETE',
  });
}

// ---- Bank Accounts ----

export async function getBankAccounts(businessEntityId?: string): Promise<BankAccount[]> {
  const supabase = getSupabase();

  // 1. Try atomic stored procedure first (refreshes balance dynamically)
  try {
    const { data, error } = await supabase.rpc('get_bank_accounts_with_balances', {
      p_business_entity_id: businessEntityId || null,
    });
    if (!error && Array.isArray(data) && data.length > 0) {
      return data as BankAccount[];
    }
  } catch (rpcErr) {
    console.warn('get_bank_accounts_with_balances RPC error, falling back to direct table select:', rpcErr);
  }

  // 2. Resilient Direct Table Select Fallback: Always returns bank accounts even without RPCs
  try {
    let rawData: any[] | null = null;
    let tableError: any = null;

    // First attempt: Join business_entities to get company name
    try {
      let query = supabase
        .from('bank_accounts')
        .select(`
          id,
          business_entity_id,
          bank_name,
          account_no,
          branch,
          branch_name,
          ifsc,
          opening_balance,
          current_balance,
          is_active,
          business_entities (
            name
          )
        `)
        .order('bank_name');

      if (businessEntityId) {
        // Include accounts explicitly assigned to this company OR available globally (null entity)
        query = query.or(`business_entity_id.eq.${businessEntityId},business_entity_id.is.null`);
      }

      const res = await query;
      rawData = res.data;
      tableError = res.error;
    } catch (e: any) {
      tableError = e;
    }

    // Fallback: If joined or column-specific query failed, select '*' directly
    if (tableError || !rawData) {
      let fallbackQuery = supabase.from('bank_accounts').select('*').order('bank_name');
      if (businessEntityId) {
        fallbackQuery = fallbackQuery.or(`business_entity_id.eq.${businessEntityId},business_entity_id.is.null`);
      }
      const fbRes = await fallbackQuery;
      rawData = fbRes.data;
      tableError = fbRes.error;
    }

    if (!tableError && Array.isArray(rawData)) {
      const bankIds = rawData.map((r: any) => r.id).filter(Boolean);
      const flowByBank: Record<string, number> = {};
      for (const bid of bankIds) flowByBank[bid] = 0;

      if (bankIds.length > 0) {
        try {
          // Paginate transactions to avoid Supabase's 1,000-row default cap
          const allTxns: any[] = [];
          for (let from = 0; ; from += 1000) {
            const { data: page, error: pgErr } = await supabase
              .from('transactions')
              .select('type, custom_data')
              .not('custom_data->bank_account_id', 'is', null)
              .range(from, from + 999);
            if (pgErr || !page || page.length === 0) break;
            allTxns.push(...page);
            if (page.length < 1000) break;
          }

          const [{ data: vchs }, { data: sals }] = await Promise.all([
            supabase
              .from('vouchers')
              .select('bank_account_id, voucher_type, paid_amount, payment_method, status')
              .in('bank_account_id', bankIds)
              .eq('status', 'posted'),
            supabase
              .from('salary_records')
              .select('bank_account_id, paid_amount, payment_method, status')
              .in('bank_account_id', bankIds),
          ]);

          for (const t of allTxns) {
            const bid = t.custom_data?.bank_account_id;
            const bankAmt = Number(t.custom_data?.bank_amount) || 0;
            if (!bid || flowByBank[bid] === undefined || bankAmt <= 0) continue;
            flowByBank[bid] += t.type === 'IN' ? bankAmt : -bankAmt;
          }
          for (const v of vchs || []) {
            if (!v.bank_account_id || flowByBank[v.bank_account_id] === undefined) continue;
            if (!['bank', 'cheque', 'upi'].includes(v.payment_method || '')) continue;
            const amt = Number(v.paid_amount) || 0;
            flowByBank[v.bank_account_id] += (v.voucher_type === 'sales' || v.voucher_type === 'receipt') ? amt : -amt;
          }
          for (const s of sals || []) {
            if (!s.bank_account_id || flowByBank[s.bank_account_id] === undefined) continue;
            if (!['partial', 'paid'].includes(s.status || '')) continue;
            if (!['bank', 'cheque', 'upi'].includes(s.payment_method || '')) continue;
            flowByBank[s.bank_account_id] -= Number(s.paid_amount) || 0;
          }
        } catch {
          // Fallback to stored current_balance if flow query unavailable
        }
      }

      return rawData.map((r: any) => {
        const opBal = Number(r.opening_balance) || 0;
        const computed = Math.round((opBal + (flowByBank[r.id] || 0)) * 100) / 100;
        return {
          id: r.id,
          business_entity_id: r.business_entity_id || undefined,
          bank_name: r.bank_name || 'Unnamed Bank',
          account_no: r.account_no || '',
          branch_name: r.branch_name || r.branch || undefined,
          ifsc: r.ifsc || undefined,
          opening_balance: opBal,
          current_balance: bankIds.length > 0 ? computed : (Number(r.current_balance != null ? r.current_balance : opBal) || 0),
          is_active: r.is_active !== false,
          business_entity_name: r.business_entities?.name || undefined,
        };
      });
    } else if (tableError) {
      console.warn('Direct bank_accounts select failed:', tableError.message);
    }
  } catch (err: any) {
    console.warn('Error fetching bank_accounts:', err?.message || err);
  }

  return [];
}

export async function upsertBankAccount(data: Partial<BankAccount>, oldData?: Partial<BankAccount>): Promise<string> {
  const supabase = getSupabase();
  const id = data.id || `bnk_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
  const branchVal = data.branch_name || (data as any).branch || null;
  const openingBal = data.opening_balance != null ? Number(data.opening_balance) : 0;

  const row: Record<string, any> = {
    id,
    business_entity_id: data.business_entity_id || null,
    bank_name: data.bank_name ? data.bank_name.trim() : 'Unnamed Bank',
    account_no: data.account_no ? data.account_no.trim() : '',
    ifsc: data.ifsc || null,
    branch: branchVal,
    branch_name: branchVal,
    opening_balance: openingBal,
    is_active: data.is_active !== false,
  };

  if (!data.id) {
    row.current_balance = data.current_balance != null ? Number(data.current_balance) : openingBal;
  } else if (data.current_balance != null) {
    row.current_balance = Number(data.current_balance);
  }

  // Attempt 1: Upsert with both branch and branch_name for maximum compatibility
  let { error } = await supabase.from('bank_accounts').upsert([row]);

  // If column error occurs (e.g. branch_name or branch missing in older schema), retry adapting columns
  if (error && (error.code === 'PGRST204' || error.message?.includes('branch'))) {
    if (error.message?.includes('branch_name')) {
      const { branch_name, ...rowWithoutBranchName } = row;
      const res = await supabase.from('bank_accounts').upsert([rowWithoutBranchName]);
      error = res.error;
    } else if (error.message?.includes('branch')) {
      const { branch, ...rowWithoutBranch } = row;
      const res = await supabase.from('bank_accounts').upsert([rowWithoutBranch]);
      error = res.error;
    }
  }

  if (error) {
    console.error('Failed to upsert bank_account:', error);
    throw new Error(error.message || 'Failed to save bank account to database.');
  }

  // Refresh dynamic balance if procedure is available (non-blocking)
  try {
    const { error: balanceError } = await supabase.rpc('refresh_bank_account_balance', {
      p_bank_account_id: id,
    });
    if (balanceError && balanceError.code !== 'PGRST202') {
      console.warn('refresh_bank_account_balance notice:', balanceError.message);
    }
  } catch {
    // Non-blocking fallback
  }

  await recordAuditLog({
    entity_type: 'bank_accounts',
    record_id: id,
    old_values: oldData,
    new_values: row,
    action: data.id ? 'UPDATE' : 'CREATE',
  });

  return id;
}

export async function getBankAccountBalanceBreakdown(bankAccountId: string): Promise<{
  openingBalance: number;
  bankInflow: number;
  bankOutflow: number;
  currentBalance: number;
}> {
  const supabase = getSupabase();
  const txns: any[] = [];
  for (let from = 0; ; from += 1000) {
    const { data: page, error: pgErr } = await supabase
      .from('transactions')
      .select('type, amount, paid_amount, custom_data')
      .eq('custom_data->>bank_account_id', bankAccountId)
      .range(from, from + 999);
    if (pgErr || !page || page.length === 0) break;
    txns.push(...page);
    if (page.length < 1000) break;
  }

  const [{ data: acc }, { data: vchs }, { data: sals }] = await Promise.all([
    supabase.from('bank_accounts').select('opening_balance, current_balance').eq('id', bankAccountId).single(),
    supabase
      .from('vouchers')
      .select('voucher_type, paid_amount, payment_method, status')
      .eq('bank_account_id', bankAccountId)
      .eq('status', 'posted'),
    supabase
      .from('salary_records')
      .select('paid_amount, payment_method, status')
      .eq('bank_account_id', bankAccountId),
  ]);

  const openingBalance = Number(acc?.opening_balance) || 0;
  let bankInflow = 0;
  let bankOutflow = 0;

  for (const t of txns || []) {
    const bankAmt = Number(t.custom_data?.bank_amount) || 0;
    if (bankAmt <= 0) continue;
    if (t.type === 'IN') bankInflow += bankAmt;
    else bankOutflow += bankAmt;
  }

  for (const v of vchs || []) {
    if (!['bank', 'cheque', 'upi'].includes(v.payment_method || '')) continue;
    const amt = Number(v.paid_amount) || 0;
    if (v.voucher_type === 'sales' || v.voucher_type === 'receipt') bankInflow += amt;
    else bankOutflow += amt;
  }

  for (const s of sals || []) {
    if (!['partial', 'paid'].includes(s.status || '')) continue;
    if (!['bank', 'cheque', 'upi'].includes(s.payment_method || '')) continue;
    bankOutflow += Number(s.paid_amount) || 0;
  }

  const currentBalance = Math.round((openingBalance + bankInflow - bankOutflow) * 100) / 100;
  return {
    openingBalance: Math.round(openingBalance * 100) / 100,
    bankInflow: Math.round(bankInflow * 100) / 100,
    bankOutflow: Math.round(bankOutflow * 100) / 100,
    currentBalance,
  };
}

export async function setBankAccountDesiredCurrentBalance(
  bankAccountId: string,
  targetBalance: number
): Promise<number> {
  const supabase = getSupabase();
  const stats = await getBankAccountBalanceBreakdown(bankAccountId);
  const netFlow = stats.bankInflow - stats.bankOutflow;
  const newOpening = Math.round((targetBalance - netFlow) * 100) / 100;
  const roundedTarget = Math.round(targetBalance * 100) / 100;

  const { error } = await supabase
    .from('bank_accounts')
    .update({ opening_balance: newOpening, current_balance: roundedTarget })
    .eq('id', bankAccountId);
  if (error) throw error;

  try {
    await supabase.rpc('refresh_bank_account_balance', { p_bank_account_id: bankAccountId });
  } catch {}

  await recordAuditLog({
    entity_type: 'bank_accounts',
    record_id: bankAccountId,
    old_values: { opening_balance: stats.openingBalance, current_balance: stats.currentBalance },
    new_values: { opening_balance: newOpening, current_balance: roundedTarget },
    action: 'UPDATE',
  });

  return roundedTarget;
}

export async function addFundsToBankAccountBalance(
  bankAccountId: string,
  amountToAdd: number
): Promise<number> {
  const supabase = getSupabase();
  const stats = await getBankAccountBalanceBreakdown(bankAccountId);
  const newOpening = Math.round((stats.openingBalance + amountToAdd) * 100) / 100;
  const newCurrent = Math.round((stats.currentBalance + amountToAdd) * 100) / 100;

  const { error } = await supabase
    .from('bank_accounts')
    .update({ opening_balance: newOpening, current_balance: newCurrent })
    .eq('id', bankAccountId);
  if (error) throw error;

  try {
    await supabase.rpc('refresh_bank_account_balance', { p_bank_account_id: bankAccountId });
  } catch {}

  await recordAuditLog({
    entity_type: 'bank_accounts',
    record_id: bankAccountId,
    old_values: { opening_balance: stats.openingBalance, current_balance: stats.currentBalance },
    new_values: { opening_balance: newOpening, current_balance: newCurrent, added: amountToAdd },
    action: 'UPDATE',
  });

  return newCurrent;
}

export async function deleteBankAccount(id: string, force: boolean = false): Promise<void> {
  const supabase = getSupabase();

  // 1. Try atomic delete stored procedure
  const { error: rpcErr } = await supabase.rpc('delete_bank_account', {
    p_bank_account_id: id,
    p_force: force,
  });

  if (!rpcErr) return;

  // Fallback for older 1-arg signature or missing RPC
  if (!force && rpcErr.code === 'PGRST202') {
    const { error: legacyErr } = await supabase.rpc('delete_bank_account', {
      p_bank_account_id: id,
    });
    if (!legacyErr) return;
  }

  if (rpcErr.code === 'PGRST202' || rpcErr.message?.includes('not find')) {
    const [txns, vchs, sals, bsts] = await Promise.all([
      supabase.from('transactions').select('id').eq('custom_data->>bank_account_id', id).limit(1),
      supabase.from('vouchers').select('id').eq('bank_account_id', id).limit(1),
      supabase.from('salary_records').select('id').eq('bank_account_id', id).limit(1),
      supabase.from('bank_statement_transactions').select('id').eq('bank_account_id', id).limit(1),
    ]);

    const hasHistory =
      (txns.data && txns.data.length > 0) ||
      (vchs.data && vchs.data.length > 0) ||
      (sals.data && sals.data.length > 0) ||
      (bsts.data && bsts.data.length > 0);

    if (hasHistory && !force) {
      throw new Error('Bank account has financial history and cannot be deleted. Deactivate or force-delete it instead.');
    }

    if (hasHistory && force) {
      // Collect statement-linked & imported transaction IDs for this bank BEFORE deleting statements
      const [{ data: bankStmts }, { data: bankImportedTxns }] = await Promise.all([
        supabase
          .from('bank_statement_transactions')
          .select('id, transaction_id, review_status')
          .eq('bank_account_id', id),
        supabase
          .from('transactions')
          .select('id, custom_data')
          .eq('custom_data->>bank_account_id', id),
      ]);

      const importedTxnIds = Array.from(
        new Set([
          ...(bankStmts || [])
            .filter((s: any) => s.transaction_id && s.review_status === 'auto_added')
            .map((s: any) => s.transaction_id),
          ...(bankImportedTxns || [])
            .filter((t: any) => t.custom_data?.is_statement_imported === true)
            .map((t: any) => t.id),
        ])
      );

      await supabase.from('bank_statement_transactions').delete().eq('bank_account_id', id);
      if (importedTxnIds.length > 0) {
        await supabase.from('transactions').delete().in('id', importedTxnIds);
      }
      await supabase.from('vouchers').update({ bank_account_id: null }).eq('bank_account_id', id);
      await supabase.from('salary_records').update({ bank_account_id: null }).eq('bank_account_id', id);
    }

    const { error: delErr } = await supabase.from('bank_accounts').delete().eq('id', id);
    if (delErr) throw delErr;
    return;
  }

  throw new Error(rpcErr.message);
}

// ---- Salary Records ----

export async function getSalaryRecords(params: {
  businessEntityId?: string;
  salaryMonth?: string;
  status?: string;
  employeeId?: string;
  partnerId?: string;
  limit?: number;
}): Promise<SalaryRecord[]> {
  const supabase = getSupabase();
  let q = supabase
    .from('salary_records')
    .select('*, business_entities(name)')
    .order('voucher_date', { ascending: false });

  if (params.businessEntityId) q = q.eq('business_entity_id', params.businessEntityId);
  if (params.salaryMonth) q = q.eq('salary_month', params.salaryMonth);
  if (params.status) q = q.eq('status', params.status);
  if (params.employeeId) q = q.eq('employee_id', params.employeeId);
  if (params.partnerId) q = q.eq('partner_id', params.partnerId);
  if (params.limit) q = q.limit(params.limit);

  const { data, error } = await q;
  if (error) { console.warn('Error fetching salary_records:', error.message); return []; }
  return ((data || []) as any[]).map(r => ({
    ...r, business_entity_name: r.business_entities?.name ?? undefined,
  }));
}

export async function bookSalary(params: {
  business_entity_id: string;
  voucher_date: string;
  salary_month: string;
  salary_frequency: 'monthly' | 'weekly';
  payee_type: 'employee' | 'partner';
  employee_id?: string | null;
  partner_id?: string | null;
  payee_name: string;
  booked_amount: number;
  expense_account_id: string;
  payable_account_id: string;
  narration?: string | null;
}): Promise<string> {
  const supabase = getSupabase();
  const { data, error } = await supabase.rpc('post_salary_booking', {
    p_record: {
      business_entity_id: params.business_entity_id,
      voucher_date: params.voucher_date,
      salary_month: params.salary_month,
      salary_frequency: params.salary_frequency,
      payee_type: params.payee_type,
      employee_id: params.employee_id || null,
      partner_id: params.partner_id || null,
      payee_name: params.payee_name,
      booked_amount: params.booked_amount,
      expense_account_id: params.expense_account_id,
      payable_account_id: params.payable_account_id,
      narration: params.narration || null,
    },
  });
  if (error) throw error;
  return data as string;
}

export async function paySalary(params: {
  salary_record_id: string;
  pay_amount: number;
  payment_method: 'cash' | 'bank' | 'upi';
  bank_account_id?: string | null;
  payment_reference?: string | null;
  payment_date: string;
  cash_account_id: string;
}): Promise<void> {
  const supabase = getSupabase();

  const { error } = await supabase.rpc('post_salary_payment', {
    p_record_id: params.salary_record_id,
    p_amount: params.pay_amount,
    p_method: params.payment_method,
    p_bank_id: params.bank_account_id || null,
    p_reference: params.payment_reference || null,
    p_date: params.payment_date,
    p_cash_account: params.cash_account_id,
  });
  if (error) throw error;
}

export async function updateSalaryBooking(params: {
  id: string;
  voucher_date: string;
  salary_month: string;
  salary_frequency: 'monthly' | 'weekly';
  payee_type: 'employee' | 'partner';
  employee_id?: string | null;
  partner_id?: string | null;
  payee_name: string;
  booked_amount: number;
  narration?: string | null;
}): Promise<void> {
  const supabase = getSupabase();
  const { error } = await supabase.rpc('update_salary_booking', {
    p_record_id: params.id,
    p_voucher_date: params.voucher_date,
    p_salary_month: params.salary_month,
    p_salary_frequency: params.salary_frequency,
    p_payee_type: params.payee_type,
    p_employee_id: params.employee_id || null,
    p_partner_id: params.partner_id || null,
    p_payee_name: params.payee_name,
    p_booked_amount: params.booked_amount,
    p_narration: params.narration || null,
  });
  if (error) {
    console.error('Update salary booking failed:', error);
    throw error;
  }
}

export async function cancelSalaryBooking(id: string): Promise<void> {
  const supabase = getSupabase();
  const { error } = await supabase.rpc('cancel_salary_booking', {
    p_record_id: id,
  });
  if (error) {
    console.error('Cancel salary booking failed:', error);
    throw error;
  }
}

export async function deleteSalaryBooking(id: string): Promise<void> {
  const supabase = getSupabase();
  const { error } = await supabase.rpc('delete_salary_booking', {
    p_record_id: id,
  });
  if (error) {
    console.error('Delete salary booking failed:', error);
    throw error;
  }
}

// ---- P&L Summary from vouchers ----
export async function getPnlSummary(params: {
  businessEntityId?: string;
  fromDate?: string;
  toDate?: string;
}): Promise<{ totalSales: number; totalPurchase: number; totalExpenses: number; grossProfit: number; netProfit: number }> {
  const supabase = getSupabase();

  let q = supabase
    .from('vouchers')
    .select('voucher_type, total_amount')
    .eq('status', 'posted');
  if (params.businessEntityId) q = q.eq('business_entity_id', params.businessEntityId);
  if (params.fromDate) q = q.gte('voucher_date', params.fromDate);
  if (params.toDate) q = q.lte('voucher_date', params.toDate);

  const { data } = await q;
  const rows = (data || []) as any[];

  let totalSales = 0;
  let totalPurchase = 0;
  let totalExpenses = 0;

  for (const r of rows) {
    const amt = Number(r.total_amount) || 0;
    if (r.voucher_type === 'sales') totalSales += amt;
    else if (r.voucher_type === 'purchase') totalPurchase += amt;
    else if (r.voucher_type === 'expense') totalExpenses += amt;
  }

  // Salary from salary_records
  let q2 = supabase.from('salary_records').select('booked_amount').eq('status', 'paid');
  if (params.businessEntityId) q2 = q2.eq('business_entity_id', params.businessEntityId);
  if (params.fromDate) q2 = q2.gte('voucher_date', params.fromDate);
  if (params.toDate) q2 = q2.lte('voucher_date', params.toDate);
  const { data: salData } = await q2;
  const totalSalary = ((salData || []) as any[]).reduce((s, r) => s + Number(r.booked_amount), 0);

  const grossProfit = totalSales - totalPurchase;
  const netProfit = grossProfit - totalExpenses - totalSalary;

  return { totalSales, totalPurchase, totalExpenses: totalExpenses + totalSalary, grossProfit, netProfit };
}

export async function ensureTdsAccounts(): Promise<{ tdsPayableId: string; tdsReceivableId: string }> {
  const existing = await getAccounts();
  let payable = existing.find((a) => a.id === 'acc_tds_payable' || /tds payable/i.test(a.name));
  let receivable = existing.find((a) => a.id === 'acc_tds_receivable' || /tds receivable/i.test(a.name));

  if (!payable) {
    const id = await upsertAccount({
      id: 'acc_tds_payable',
      name: 'TDS Payable',
      account_type: 'liability',
      sub_type: 'tax',
      is_system: true,
      is_active: true,
    });
    payable = { id, name: 'TDS Payable', account_type: 'liability', sub_type: 'tax', parent_id: null, is_system: true, is_active: true };
  }
  if (!receivable) {
    const id = await upsertAccount({
      id: 'acc_tds_receivable',
      name: 'TDS Receivable (194Q/194C)',
      account_type: 'asset',
      sub_type: 'tax',
      is_system: true,
      is_active: true,
    });
    receivable = { id, name: 'TDS Receivable (194Q/194C)', account_type: 'asset', sub_type: 'tax', parent_id: null, is_system: true, is_active: true };
  }

  return { tdsPayableId: payable.id, tdsReceivableId: receivable.id };
}

/**
 * Computes 30-day (or configured credit_period) overdue bills + credit limit warning
 * across both posted Vouchers and Quick Credit Transactions for a party.
 */
export async function getPartyCreditWarning(
  partyEntityId: string,
  newBillDue: number = 0,
  excludeVoucherId?: string | null
): Promise<PartyCreditWarning | null> {
  if (!partyEntityId || partyEntityId === 'none') return null;
  const supabase = getSupabase();

  const [entRes, vchRes, txnRes] = await Promise.all([
    supabase.from('entities').select('*').eq('id', partyEntityId).single(),
    supabase
      .from('vouchers')
      .select('id, voucher_type, voucher_date, balance_due, status')
      .eq('party_entity_id', partyEntityId)
      .eq('status', 'posted')
      .gt('balance_due', 0),
    supabase
      .from('transactions')
      .select('id, date, due_date, balance_due, total_amount, paid_amount, amount, custom_data')
      .eq('entity_id', partyEntityId)
      .gt('balance_due', 0),
  ]);

  if (entRes.error || !entRes.data) return null;
  const entity = entRes.data as any;
  const creditLimit = entity.credit_limit != null ? Number(entity.credit_limit) : null;
  const creditPeriodDays = Number(entity.credit_period) > 0 ? Number(entity.credit_period) : 30;
  const now = Date.now();
  const msPerDay = 86400000;

  let openCreditBalance = 0;
  let overdueCount = 0;
  let maxOverdueDays = 0;
  let oldestMs = Infinity;

  const inspectBill = (dueAmount: number, billDateStr?: string | null, dueDateStr?: string | null) => {
    if (dueAmount <= 0) return;
    openCreditBalance += dueAmount;

    const billMs = billDateStr ? new Date(billDateStr).getTime() : NaN;
    if (!Number.isNaN(billMs) && billMs < oldestMs) oldestMs = billMs;

    const ageDays = !Number.isNaN(billMs) ? Math.floor((now - billMs) / msPerDay) : 0;
    const dueMs = dueDateStr ? new Date(dueDateStr).getTime() : NaN;
    const pastDueDate = !Number.isNaN(dueMs) && dueMs < now;

    if (ageDays >= creditPeriodDays || pastDueDate) {
      overdueCount++;
      const daysOver = Math.max(ageDays, !Number.isNaN(dueMs) ? Math.floor((now - dueMs) / msPerDay) : 0);
      if (daysOver > maxOverdueDays) maxOverdueDays = daysOver;
    }
  };

  for (const v of (vchRes.data || []) as any[]) {
    if (excludeVoucherId && v.id === excludeVoucherId) continue;
    if (v.voucher_type !== 'sales' && v.voucher_type !== 'purchase') continue;
    inspectBill(Number(v.balance_due) || 0, v.voucher_date, null);
  }

  for (const t of (txnRes.data || []) as any[]) {
    if (t.custom_data?.is_credit_settlement) continue;
    inspectBill(Number(t.balance_due) || 0, t.date, t.due_date);
  }

  openCreditBalance = Math.round(openCreditBalance * 100) / 100;
  const exceedsCreditLimit = creditLimit != null && creditLimit > 0 && (openCreditBalance + Math.max(0, newBillDue)) > creditLimit;

  return {
    partyId: entity.id,
    partyName: entity.name,
    creditLimit,
    creditPeriodDays,
    openCreditBalance,
    overdueCount,
    maxOverdueDays,
    oldestUnpaidDate: oldestMs < Infinity ? new Date(oldestMs).toISOString() : null,
    hasOverdueWarning: overdueCount > 0,
    exceedsCreditLimit,
  };
}
