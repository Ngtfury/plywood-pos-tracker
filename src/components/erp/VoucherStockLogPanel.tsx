import { useMemo, useState } from "react";
import type { StockMovement, Voucher } from "@/lib/db/erp";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { Search, ArrowDownRight, ArrowUpRight, Package, Layers } from "lucide-react";

interface VoucherStockLogPanelProps {
  mode: "sale" | "purchase";
  movements: StockMovement[];
  vouchers: Voucher[];
}

function resolveQty(m: StockMovement): { qty: number; unit: string } {
  const cat = (m.product_category || "").toLowerCase();
  if (cat === "face_veneer" || cat === "other_veneer" || Number(m.qty_pieces) > 0) {
    return { qty: Number(m.qty_pieces) || 0, unit: "pcs" };
  }
  if (cat === "wood" || cat === "gum_resin" || cat === "other" || Number(m.qty_other) > 0) {
    return { qty: Number(m.qty_other) || 0, unit: m.product_unit || "units" };
  }
  return { qty: Number(m.qty_sheets) || 0, unit: "sheets" };
}

export function VoucherStockLogPanel({ mode, movements, vouchers }: VoucherStockLogPanelProps) {
  const [search, setSearch] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");

  const isSale = mode === "sale";

  const voucherMap = useMemo(() => {
    const map = new Map<string, Voucher>();
    for (const v of vouchers) map.set(v.id, v);
    return map;
  }, [vouchers]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return movements.filter((m) => {
      const mDate = (m.movement_date || m.created_at || "").slice(0, 10);
      if (fromDate && mDate && mDate < fromDate) return false;
      if (toDate && mDate && mDate > toDate) return false;
      if (!q) return true;
      const vch = m.reference_id ? voucherMap.get(m.reference_id) : undefined;
      const hay = [
        vch?.voucher_number,
        vch?.party_entity_name,
        m.product_name,
        m.product_brand,
        m.variant_size,
        m.variant_thickness ? `${m.variant_thickness}mm` : "",
        m.narration,
        m.business_entity_name,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [movements, voucherMap, search, fromDate, toDate]);

  const stats = useMemo(() => {
    let totalQty = 0;
    let totalSqft = 0;
    const itemKeys = new Set<string>();
    for (const m of filtered) {
      totalQty += resolveQty(m).qty;
      totalSqft += Number(m.qty_sqft) || 0;
      itemKeys.add(`${m.product_id}_${m.variant_id || "none"}`);
    }
    return {
      count: filtered.length,
      totalQty: Math.round(totalQty * 100) / 100,
      totalSqft: Math.round(totalSqft * 100) / 100,
      uniqueItems: itemKeys.size,
    };
  }, [filtered]);

  return (
    <div className="space-y-4">
      {/* Compact Summary Cards */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-1.5">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              {isSale ? "Stock Deduction Entries" : "Stock Inward Entries"}
            </CardTitle>
            {isSale ? (
              <ArrowDownRight className="h-4 w-4 text-rose-400" />
            ) : (
              <ArrowUpRight className="h-4 w-4 text-emerald-400" />
            )}
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{stats.count}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-1.5">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              {isSale ? "Total Qty Reduced" : "Total Qty Added"}
            </CardTitle>
            <Package className="h-4 w-4 text-primary" />
          </CardHeader>
          <CardContent>
            <div className={`text-2xl font-bold font-mono ${isSale ? "text-rose-400" : "text-emerald-400"}`}>
              {isSale ? "−" : "+"}{stats.totalQty.toLocaleString()}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-1.5">
            <CardTitle className="text-xs font-medium text-muted-foreground">Total Plywood Sq.Ft</CardTitle>
            <Layers className="h-4 w-4 text-blue-400" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold font-mono text-blue-400">
              {stats.totalSqft.toLocaleString()} sqft
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-1.5">
            <CardTitle className="text-xs font-medium text-muted-foreground">Stock Items Affected</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{stats.uniqueItems}</div>
          </CardContent>
        </Card>
      </div>

      {/* Filters */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <CardTitle className="text-base">
                {isSale ? "Sales Stock Deduction Audit Log" : "Purchase Stock Inward Audit Log"}
              </CardTitle>
              <CardDescription>
                {isSale
                  ? "Every automatic quantity decrease linked to posted Sales Vouchers (which stock, how much, and when)."
                  : "Every automatic quantity increase linked to posted Purchase Vouchers (which stock, how much, and when)."}
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search invoice, brand, item..."
                  className="h-8 pl-8 text-xs w-52"
                />
              </div>
              <Input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="h-8 text-xs w-32"
              />
              <Input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="h-8 text-xs w-32"
              />
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date &amp; Time</TableHead>
                <TableHead>Voucher #</TableHead>
                <TableHead>Party / Company</TableHead>
                <TableHead>Stock Item (Brand • Size)</TableHead>
                <TableHead className="text-right">Qty Change</TableHead>
                <TableHead className="text-right">Sq.Ft</TableHead>
                <TableHead className="text-right">Rate / Cost</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Notes</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={9} className="text-center py-10 text-muted-foreground text-sm">
                    {isSale
                      ? "No sales stock deductions logged yet. Select a stock item & quantity inside a Sales Voucher to log deductions automatically."
                      : "No purchase stock additions logged yet. Post a Purchase Voucher with products & quantities to log stock inward automatically."}
                  </TableCell>
                </TableRow>
              ) : (
                filtered.map((m) => {
                  const vch = m.reference_id ? voucherMap.get(m.reference_id) : undefined;
                  const { qty, unit } = resolveQty(m);
                  const dateObj = new Date(m.movement_date || m.created_at);
                  const variantLabel = [
                    m.variant_size || "",
                    m.variant_thickness ? `${m.variant_thickness}mm` : "",
                  ]
                    .filter(Boolean)
                    .join(" • ");

                  return (
                    <TableRow key={m.id} className="hover:bg-muted/40">
                      <TableCell className="text-xs font-mono whitespace-nowrap">
                        <div>{isNaN(dateObj.getTime()) ? "—" : dateObj.toLocaleDateString()}</div>
                        <div className="text-[10px] text-muted-foreground">
                          {isNaN(dateObj.getTime()) ? "" : dateObj.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                        </div>
                      </TableCell>
                      <TableCell className="font-mono text-xs font-semibold">
                        {vch?.voucher_number || (m.reference_id ? `#${m.reference_id.slice(-6)}` : "—")}
                      </TableCell>
                      <TableCell className="text-xs">
                        <div className="font-medium">{vch?.party_entity_name || "—"}</div>
                        {m.business_entity_name && (
                          <div className="text-[10px] text-muted-foreground">{m.business_entity_name}</div>
                        )}
                      </TableCell>
                      <TableCell className="text-xs">
                        <div className="font-semibold">
                          {m.product_brand ? (
                            <span className="text-amber-400 mr-1">[{m.product_brand}]</span>
                          ) : null}
                          {m.product_name || m.product_id}
                        </div>
                        {variantLabel && (
                          <div className="text-[10px] font-mono text-muted-foreground">{variantLabel}</div>
                        )}
                      </TableCell>
                      <TableCell className={`text-right font-mono font-bold text-xs whitespace-nowrap ${isSale ? "text-rose-400" : "text-emerald-400"}`}>
                        {isSale ? "−" : "+"}{qty.toLocaleString()} {unit}
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs text-blue-400 whitespace-nowrap">
                        {Number(m.qty_sqft) > 0 ? `${Number(m.qty_sqft).toLocaleString()} sqft` : "—"}
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs">
                        {Number(m.unit_cost) > 0 ? `₹${Number(m.unit_cost).toLocaleString()}` : "—"}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant="outline"
                          className={
                            isSale
                              ? "border-rose-500/40 text-rose-400 bg-rose-500/10 text-[10px]"
                              : "border-emerald-500/40 text-emerald-400 bg-emerald-500/10 text-[10px]"
                          }
                        >
                          {isSale ? "SALE OUT" : "PURCHASE IN"}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground max-w-[180px] truncate" title={m.narration || ""}>
                        {m.narration || "—"}
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
