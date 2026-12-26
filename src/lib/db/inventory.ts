// ============================================================
// INVENTORY DATABASE QUERIES
// src/lib/db/inventory.ts
// ============================================================
import { getSupabase } from '../supabase';
import { recordAuditLog } from './audit';
import type {
  BusinessEntity, Product, ProductVariant,
  StockBalance, StockMovement, UnitOfMeasurement,
} from './erp';

// ---- Business Entities ----

export async function getBusinessEntities(): Promise<BusinessEntity[]> {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from('business_entities')
    .select('*')
    .order('name', { ascending: true });
  if (error) { console.warn('Error fetching business_entities:', error.message); return []; }
  const rows = (data || []) as BusinessEntity[];
  // Enrich with parent name
  return rows.map(r => ({
    ...r,
    parent_name: rows.find(x => x.id === r.parent_id)?.name ?? undefined,
  }));
}

export async function upsertBusinessEntity(data: Partial<BusinessEntity>, oldData?: Partial<BusinessEntity>): Promise<string> {
  const supabase = getSupabase();
  const id = data.id || `be_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
  const row = {
    id,
    name: data.name ? data.name.trim() : 'Unnamed',
    entity_type: data.entity_type || 'company',
    parent_id: data.parent_id || null,
    address: data.address || null,
    phone: data.phone || null,
    gstin: data.gstin || null,
    location: data.location || null,
    description: data.description || null,
    is_active: data.is_active !== false,
  };
  const { error } = await supabase.from('business_entities').upsert([row]);
  if (error) { console.error('Error upserting business_entity:', error); throw error; }

  await recordAuditLog({
    entity_type: 'business_entities',
    record_id: id,
    old_values: oldData,
    new_values: row,
    action: data.id ? 'UPDATE' : 'CREATE',
  });

  return id;
}

export async function toggleBusinessEntityActive(id: string, is_active: boolean): Promise<void> {
  const supabase = getSupabase();
  const { error } = await supabase.from('business_entities').update({ is_active }).eq('id', id);
  if (error) throw error;
}

export async function deleteBusinessEntity(id: string): Promise<void> {
  const supabase = getSupabase();
  const { error } = await supabase.from('business_entities').delete().eq('id', id);
  if (error) throw error;
  await recordAuditLog({
    entity_type: 'business_entities',
    record_id: id,
    old_values: null,
    new_values: { deleted: true },
    action: 'DELETE',
  });
}

// ---- Products ----

export async function getProducts(category?: string): Promise<Product[]> {
  const supabase = getSupabase();
  let q = supabase.from('products').select('*').order('name');
  if (category) q = q.eq('category', category);
  const { data, error } = await q;
  if (error) { console.warn('Error fetching products:', error.message); return []; }
  return (data || []) as Product[];
}

export async function upsertProduct(data: Partial<Product>, oldData?: Partial<Product>): Promise<string> {
  const supabase = getSupabase();
  const id = data.id || `prod_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
  const row: Record<string, any> = {
    id,
    name: data.name ? data.name.trim() : 'Unnamed Product',
    category: data.category || 'other',
    unit: data.unit || 'sheets',
    sku: data.sku || null,
    brand: data.brand || null,
    grade: data.grade || null,
    purchase_price: data.purchase_price != null ? Number(data.purchase_price) : null,
    selling_price: data.selling_price != null ? Number(data.selling_price) : null,
    wholesale_price: data.wholesale_price != null ? Number(data.wholesale_price) : null,
    min_stock_level: data.min_stock_level != null ? Number(data.min_stock_level) : null,
    description: data.description || null,
    is_active: data.is_active !== false,
  };
  const { error } = await supabase.from('products').upsert([row]);
  if (error) { console.error('Error upserting product:', error); throw error; }

  await recordAuditLog({
    entity_type: 'products',
    record_id: id,
    old_values: oldData,
    new_values: row,
    action: data.id ? 'UPDATE' : 'CREATE',
  });

  return id;
}

export async function deleteProduct(id: string): Promise<void> {
  const supabase = getSupabase();
  const { error } = await supabase.from('products').delete().eq('id', id);
  if (error) throw error;
  await recordAuditLog({
    entity_type: 'products',
    record_id: id,
    old_values: null,
    new_values: { deleted: true },
    action: 'DELETE',
  });
}

// ---- Product Variants ----

export async function getProductVariants(productId?: string): Promise<ProductVariant[]> {
  const supabase = getSupabase();
  let q = supabase
    .from('product_variants')
    .select('*, products(name, category)')
    .order('thickness', { ascending: true });
  if (productId) q = q.eq('product_id', productId);
  const { data, error } = await q;
  if (error) { console.warn('Error fetching product_variants:', error.message); return []; }
  return ((data || []) as any[]).map(r => ({
    ...r,
    product_name: r.products?.name ?? undefined,
    product_category: r.products?.category ?? undefined,
  }));
}

export async function upsertProductVariant(data: Partial<ProductVariant>, oldData?: Partial<ProductVariant>): Promise<string> {
  const supabase = getSupabase();
  const id = data.id || `pv_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
  const row: Record<string, any> = {
    id,
    product_id: data.product_id,
    size: data.size || null,
    thickness: data.thickness != null ? Number(data.thickness) : null,
    sqft_per_sheet: data.sqft_per_sheet != null ? Number(data.sqft_per_sheet) : null,
    sku: data.sku || null,
    unit: data.unit || null,
    purchase_price: data.purchase_price != null ? Number(data.purchase_price) : null,
    selling_price: data.selling_price != null ? Number(data.selling_price) : null,
    wholesale_price: data.wholesale_price != null ? Number(data.wholesale_price) : null,
    grade: data.grade || null,
    min_stock_level: data.min_stock_level != null ? Number(data.min_stock_level) : null,
    is_active: data.is_active !== false,
  };
  const { error } = await supabase.from('product_variants').upsert([row]);
  if (error) {
    if (error.message && error.message.toLowerCase().includes('thickness') && row.thickness != null) {
      const valid = [25, 18, 16, 12, 9, 6];
      row.thickness = valid.reduce((c, x) => (Math.abs(x - Number(row.thickness)) < Math.abs(c - Number(row.thickness)) ? x : c));
      const { error: retryErr } = await supabase.from('product_variants').upsert([row]);
      if (retryErr) { console.error('Error upserting product_variant:', retryErr); throw retryErr; }
    } else {
      console.error('Error upserting product_variant:', error);
      throw error;
    }
  }

  await recordAuditLog({
    entity_type: 'product_variants',
    record_id: id,
    old_values: oldData,
    new_values: row,
    action: data.id ? 'UPDATE' : 'CREATE',
  });

  return id;
}

export async function deleteProductVariant(id: string): Promise<void> {
  const supabase = getSupabase();
  const { error } = await supabase.from('product_variants').delete().eq('id', id);
  if (error) throw error;
  await recordAuditLog({
    entity_type: 'product_variants',
    record_id: id,
    old_values: null,
    new_values: { deleted: true },
    action: 'DELETE',
  });
}

// ---- Units of Measurement ----

export async function getUnitsOfMeasurement(): Promise<UnitOfMeasurement[]> {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from('units_of_measurement')
    .select('*')
    .order('name', { ascending: true });
  if (error) {
    console.warn('Error fetching units_of_measurement:', error.message);
    // Fallback to default units if table not yet created
    return [
      { id: 'uom_sheets', name: 'Sheets', abbreviation: 'sheets', conversion_factor: 1, base_unit: 'sheets', description: 'Standard plywood sheets', is_active: true },
      { id: 'uom_pieces', name: 'Pieces', abbreviation: 'pcs', conversion_factor: 1, base_unit: 'pieces', description: 'Single unit pieces', is_active: true },
      { id: 'uom_sqft', name: 'Square Feet', abbreviation: 'sqft', conversion_factor: 1, base_unit: 'sqft', description: 'Square feet surface area', is_active: true },
      { id: 'uom_sqm', name: 'Square Meters', abbreviation: 'sqm', conversion_factor: 0.0929, base_unit: 'sqft', description: 'Metric square meters', is_active: true },
      { id: 'uom_kg', name: 'Kilograms', abbreviation: 'kg', conversion_factor: 1, base_unit: 'kg', description: 'Weight in kg', is_active: true },
      { id: 'uom_litre', name: 'Litres', abbreviation: 'ltr', conversion_factor: 1, base_unit: 'litre', description: 'Volume in litres', is_active: true },
    ];
  }
  return (data || []) as UnitOfMeasurement[];
}

export async function upsertUnitOfMeasurement(data: Partial<UnitOfMeasurement>, oldData?: Partial<UnitOfMeasurement>): Promise<string> {
  const supabase = getSupabase();
  const id = data.id || `uom_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
  const row = {
    id,
    name: data.name ? data.name.trim() : 'Unnamed Unit',
    abbreviation: data.abbreviation ? data.abbreviation.trim() : 'unit',
    conversion_factor: data.conversion_factor != null ? Number(data.conversion_factor) : 1.0,
    base_unit: data.base_unit || 'pieces',
    description: data.description || null,
    is_active: data.is_active !== false,
    updated_at: new Date().toISOString(),
  };
  const { error } = await supabase.from('units_of_measurement').upsert([row]);
  if (error) { console.error('Error upserting unit_of_measurement:', error); throw error; }

  await recordAuditLog({
    entity_type: 'units_of_measurement',
    record_id: id,
    old_values: oldData,
    new_values: row,
    action: data.id ? 'UPDATE' : 'CREATE',
  });

  return id;
}

export async function deleteUnitOfMeasurement(id: string): Promise<void> {
  const supabase = getSupabase();
  const { error } = await supabase.from('units_of_measurement').delete().eq('id', id);
  if (error) throw error;
}

// ---- Stock Balances ----

export async function getStockBalances(
  businessEntityId?: string,
  productId?: string
): Promise<StockBalance[]> {
  const supabase = getSupabase();
  let q = supabase
    .from('stock_balances')
    .select(`
      *,
      products(name, category, brand, unit, grade),
      product_variants(size, thickness, sqft_per_sheet),
      business_entities(name)
    `);
  if (businessEntityId) q = q.eq('business_entity_id', businessEntityId);
  if (productId) q = q.eq('product_id', productId);
  const { data, error } = await q;
  if (error) { console.warn('Error fetching stock_balances:', error.message); return []; }
  return ((data || []) as any[]).map(r => ({
    ...r,
    product_name: r.products?.name ?? undefined,
    product_category: r.products?.category ?? undefined,
    product_brand: r.products?.brand ?? null,
    product_unit: r.products?.unit ?? null,
    product_grade: r.products?.grade ?? null,
    variant_size: r.product_variants?.size ?? null,
    variant_thickness: r.product_variants?.thickness ?? null,
    sqft_per_sheet: r.product_variants?.sqft_per_sheet ?? null,
    business_entity_name: r.business_entities?.name ?? undefined,
  }));
}

export async function updateStockBalance(params: {
  stockBalanceId: string;
  businessEntityId: string;
  productId: string;
  variantId: string | null;
  newQtySheets: number;
  newQtySqft: number;
  newQtyPieces: number;
  newQtyOther: number;
  oldValues?: Partial<StockBalance> | null;
  narration?: string;
}): Promise<void> {
  const supabase = getSupabase();

  if (
    params.newQtySheets < 0 ||
    params.newQtySqft < 0 ||
    params.newQtyPieces < 0 ||
    params.newQtyOther < 0
  ) {
    throw new Error('Stock balance quantities cannot be negative.');
  }

  // Calculate delta from old values to record an audit stock movement
  const oldSheets = Number(params.oldValues?.qty_sheets || 0);
  const oldSqft = Number(params.oldValues?.qty_sqft || 0);
  const oldPieces = Number(params.oldValues?.qty_pieces || 0);
  const oldOther = Number(params.oldValues?.qty_other || 0);

  const deltaSheets = params.newQtySheets - oldSheets;
  const deltaSqft = params.newQtySqft - oldSqft;
  const deltaPieces = params.newQtyPieces - oldPieces;
  const deltaOther = params.newQtyOther - oldOther;

  const hasDelta = deltaSheets !== 0 || deltaSqft !== 0 || deltaPieces !== 0 || deltaOther !== 0;

  // 1. Update the stock balance record directly
  const { error: updateErr } = await supabase
    .from('stock_balances')
    .update({
      qty_sheets: params.newQtySheets,
      qty_sqft: params.newQtySqft,
      qty_pieces: params.newQtyPieces,
      qty_other: params.newQtyOther,
      updated_at: new Date().toISOString(),
    })
    .eq('id', params.stockBalanceId);

  if (updateErr) {
    console.error('Error updating stock balance:', updateErr);
    throw updateErr;
  }

  // 2. If there is a change, record an audit stock movement
  if (hasDelta) {
    const isIncrease = deltaSheets >= 0 && deltaSqft >= 0 && deltaPieces >= 0 && deltaOther >= 0;
    const isDecrease = deltaSheets <= 0 && deltaSqft <= 0 && deltaPieces <= 0 && deltaOther <= 0;
    const movementType = isIncrease ? 'adjustment_in' : (isDecrease ? 'adjustment_out' : 'adjustment_in');
    
    try {
      const moveId = `sm_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
      await supabase.from('stock_movements').insert([{
        id: moveId,
        business_entity_id: params.businessEntityId,
        product_id: params.productId,
        variant_id: params.variantId || null,
        movement_type: movementType,
        qty_sheets: Math.abs(deltaSheets),
        qty_sqft: Math.abs(deltaSqft),
        qty_pieces: Math.abs(deltaPieces),
        qty_other: Math.abs(deltaOther),
        reference_id: params.stockBalanceId,
        reference_type: 'manual_balance_edit',
        narration: params.narration || 'Manual inventory edit / physical count correction',
        movement_date: new Date().toISOString(),
      }]);
    } catch (moveErr) {
      console.warn('Non-blocking: could not insert stock movement record:', moveErr);
    }
  }

  // 3. Record audit log
  await recordAuditLog({
    entity_type: 'stock_balance',
    record_id: params.stockBalanceId,
    old_values: params.oldValues || null,
    new_values: {
      qty_sheets: params.newQtySheets,
      qty_sqft: params.newQtySqft,
      qty_pieces: params.newQtyPieces,
      qty_other: params.newQtyOther,
      narration: params.narration,
    },
    action: 'UPDATE',
  });
}

// ---- Stock Movements ----

export async function getStockMovements(params: {
  businessEntityId?: string;
  productId?: string;
  movementType?: string;
  fromDate?: string;
  toDate?: string;
  limit?: number;
}): Promise<StockMovement[]> {
  const supabase = getSupabase();
  let q = supabase
    .from('stock_movements')
    .select(`
      *,
      products(name, brand, category, unit),
      product_variants(size, thickness),
      business_entities(name)
    `)
    .order('movement_date', { ascending: false });

  if (params.businessEntityId) q = q.eq('business_entity_id', params.businessEntityId);
  if (params.productId) q = q.eq('product_id', params.productId);
  if (params.movementType) q = q.eq('movement_type', params.movementType);
  if (params.fromDate) q = q.gte('movement_date', params.fromDate);
  if (params.toDate) q = q.lte('movement_date', params.toDate);
  if (params.limit) q = q.limit(params.limit);

  const { data, error } = await q;
  if (error) { console.warn('Error fetching stock_movements:', error.message); return []; }
  return ((data || []) as any[]).map(r => ({
    ...r,
    product_name: r.products?.name ?? undefined,
    product_brand: r.products?.brand ?? null,
    product_category: r.products?.category ?? undefined,
    product_unit: r.products?.unit ?? undefined,
    variant_size: r.product_variants?.size ?? null,
    variant_thickness: r.product_variants?.thickness ?? null,
    business_entity_name: r.business_entities?.name ?? undefined,
  }));
}

// ---- Atomic stock movement via RPC ----
export async function postStockMovement(params: {
  business_entity_id: string;
  product_id: string;
  variant_id: string | null;
  movement_type: string;
  qty_sheets?: number;
  qty_sqft?: number;
  qty_pieces?: number;
  qty_other?: number;
  reference_id?: string | null;
  reference_type?: string | null;
  narration?: string | null;
  movement_date?: string;
}): Promise<string> {
  const supabase = getSupabase();
  const { data, error } = await supabase.rpc('post_stock_movement', {
    p_business_entity_id: params.business_entity_id,
    p_product_id: params.product_id,
    p_variant_id: params.variant_id,
    p_movement_type: params.movement_type,
    p_qty_sheets: params.qty_sheets ?? 0,
    p_qty_sqft: params.qty_sqft ?? 0,
    p_qty_pieces: params.qty_pieces ?? 0,
    p_qty_other: params.qty_other ?? 0,
    p_reference_id: params.reference_id ?? null,
    p_reference_type: params.reference_type ?? null,
    p_narration: params.narration ?? null,
    p_movement_date: params.movement_date ?? new Date().toISOString(),
  });
  if (error) { console.error('Error posting stock movement:', error); throw error; }
  return data as string;
}

// ---- ERP Settings ----
export async function getErpSettings(): Promise<Record<string, string>> {
  const supabase = getSupabase();
  const { data, error } = await supabase.from('erp_settings').select('*');
  if (error) { console.warn('Error fetching erp_settings:', error.message); return {}; }
  const map: Record<string, string> = {};
  for (const row of (data || [])) map[row.key] = row.value;
  return map;
}

export async function saveErpSetting(key: string, value: string): Promise<void> {
  const supabase = getSupabase();
  const { error } = await supabase.from('erp_settings').upsert([{ key, value, updated_at: new Date().toISOString() }]);
  if (error) throw error;
}
