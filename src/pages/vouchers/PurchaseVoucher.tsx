import { useState, useEffect, useCallback } from "react";
import { useStore } from "@/store";
import { BusinessEntitySelector } from "@/components/erp/BusinessEntitySelector";
import { IosLoadingView } from "@/components/ui/IosSpinner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
  PlusCircle, Trash2, ShoppingCart, Clock, XCircle, Pencil,
} from "lucide-react";
import type { Voucher } from "@/lib/db/erp";
import {
  getVouchers, getVoucherWithLines, insertVoucher, updateVoucher, getNextVoucherNumber, cancelVoucher, deleteVoucher,
} from "@/lib/db/accounting";
import { getEntities, Entity } from "@/lib/db/queries";

export function PurchaseVoucher() {
  const selectedEntityId = useStore((s) => s.selectedBusinessEntityId);
  const refreshTrigger = useStore((s) => s.refreshTrigger);
  const triggerRefresh = useStore((s) => s.triggerRefresh);

  const [vouchers, setVouchers] = useState<Voucher[]>([]);
  const [suppliers, setSuppliers] = useState<Entity[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [deletingBulk, setDeletingBulk] = useState(false);

  // Dialog State
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingVoucherId, setEditingVoucherId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [voucherNumber, setVoucherNumber] = useState("");
  const [voucherDate, setVoucherDate] = useState(() => new Date().toISOString().split("T")[0]);
  const [supplierId, setSupplierId] = useState("");
  const [baseAmount, setBaseAmount] = useState("");
  const [taxAmountInput, setTaxAmountInput] = useState("0");
  const [billDescription, setBillDescription] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("credit");
  const [paidNow, setPaidNow] = useState("0");
  const [narration, setNarration] = useState("");
  const [reference, setReference] = useState("");

  const loadData = useCallback(() => {
    setLoading(true);
    setSelectedIds(new Set());
    Promise.all([
      getVouchers({
        voucherType: "purchase",
        businessEntityId: selectedEntityId || undefined,
      }),
      getEntities(),
    ])
      .then(([vList, eList]) => {
        setVouchers(vList);
        setSuppliers(
          eList.filter((e) => {
            const t = e.type.toLowerCase();
            return !t.includes("customer") || t.includes("supplier") || t.includes("vendor") || t.includes("both");
          })
        );
      })
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [selectedEntityId]);

  useEffect(loadData, [loadData, refreshTrigger]);

  const openNewVoucher = async () => {
    if (!selectedEntityId) {
      alert("Please select a specific Operating Business Entity at the top header.");
      return;
    }
    setEditingVoucherId(null);
    try {
      const nextNum = await getNextVoucherNumber("PUR");
      setVoucherNumber(nextNum);
    } catch {
      setVoucherNumber(`PUR-${new Date().getFullYear()}-0001`);
    }
    setVoucherDate(new Date().toISOString().split("T")[0]);
    setSupplierId("");
    setBaseAmount("");
    setTaxAmountInput("0");
    setBillDescription("");
    setPaymentMethod("credit");
    setPaidNow("0");
    setNarration("");
    setReference("");
    setDialogOpen(true);
  };

  const openEditVoucher = async (v: Voucher) => {
    try {
      const full = await getVoucherWithLines(v.id);
      if (!full) {
        alert("Could not load purchase voucher details.");
        return;
      }
      setEditingVoucherId(full.id);
      setVoucherNumber(full.voucher_number);
      setVoucherDate(full.voucher_date ? full.voucher_date.split("T")[0] : new Date().toISOString().split("T")[0]);
      setSupplierId(full.party_entity_id || "");
      setBaseAmount(String(full.subtotal ?? full.total_amount ?? 0));
      setTaxAmountInput(String(full.tax_amount ?? 0));
      setBillDescription(full.lines?.[0]?.description || "");
      setPaymentMethod(full.payment_method || "credit");
      setPaidNow(String(full.paid_amount ?? 0));
      setNarration(full.narration || "");
      setReference(full.reference || "");
      setDialogOpen(true);
    } catch (err: any) {
      alert("Failed to load voucher for editing: " + (err.message || err));
    }
  };

  const subtotal = Math.round((parseFloat(baseAmount) || 0) * 100) / 100;
  const totalTax = Math.round(Math.max(0, parseFloat(taxAmountInput) || 0) * 100) / 100;
  const grandTotal = Math.round((subtotal + totalTax) * 100) / 100;
  const effectiveTaxPercent = subtotal > 0 ? Math.round((totalTax / subtotal) * 10000) / 100 : 0;
  const paidAmount = parseFloat(paidNow) || 0;
  const balanceDue = Math.max(0, Math.round((grandTotal - paidAmount) * 100) / 100);
  const paymentStatus: "paid" | "partial" | "unpaid" =
    balanceDue === 0 ? "paid" : paidAmount > 0 ? "partial" : "unpaid";

  const handleSaveVoucher = async () => {
    if (!selectedEntityId) return;
    if (!supplierId) {
      alert("Please select a supplier.");
      return;
    }
    if (subtotal <= 0) {
      alert("Please enter a valid Base Price greater than 0.");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        business_entity_id: selectedEntityId,
        voucher_type: "purchase" as const,
        voucher_number: voucherNumber,
        voucher_date: voucherDate + "T12:00:00Z",
        party_entity_id: supplierId,
        subtotal,
        tax_amount: totalTax,
        total_amount: grandTotal,
        paid_amount: paidAmount,
        balance_due: balanceDue,
        payment_status: paymentStatus,
        payment_method: paymentMethod,
        bank_account_id: null,
        reference: reference || null,
        narration: narration || null,
        source_transaction_id: null,
        status: "posted" as const,
        lines: [
          {
            line_no: 1,
            product_id: null,
            variant_id: null,
            description: billDescription.trim() || narration.trim() || "Purchase Bill",
            unit: null,
            quantity: 1,
            quantity_sqft: null,
            rate: subtotal,
            tax_percent: effectiveTaxPercent,
            tax_amount: totalTax,
            line_total: grandTotal,
            debit_account_id: "acc_purchase",
            credit_account_id: "acc_payable",
          },
        ],
      };

      if (editingVoucherId) {
        await updateVoucher(editingVoucherId, payload);
      } else {
        await insertVoucher(payload);
      }

      triggerRefresh();
      setDialogOpen(false);
      setEditingVoucherId(null);
    } catch (err: any) {
      alert("Failed to save purchase voucher: " + (err.message || err));
    } finally {
      setSaving(false);
    }
  };

  const handleBulkDelete = async () => {
    if (selectedIds.size === 0) return;
    if (!window.confirm(`Permanently delete ${selectedIds.size} selected purchase voucher(s)?`)) return;
    setDeletingBulk(true);
    try {
      for (const id of Array.from(selectedIds)) {
        await deleteVoucher(id);
      }
      setSelectedIds(new Set());
      triggerRefresh();
      await loadData();
    } catch (err: any) {
      alert("Failed to delete some vouchers: " + (err.message || err));
      await loadData();
    } finally {
      setDeletingBulk(false);
    }
  };

  const handleCancelVoucher = async (v: Voucher) => {
    if (!window.confirm(`Are you sure you want to cancel purchase voucher ${v.voucher_number}?`)) return;
    try {
      setVouchers((prev) => prev.map((item) => (item.id === v.id ? { ...item, status: "cancelled" } : item)));
      await cancelVoucher(v.id);
      triggerRefresh();
      await loadData();
    } catch (err: any) {
      alert("Error: " + err.message);
      await loadData();
    }
  };

  const handleDeleteVoucher = async (v: Voucher) => {
    if (!window.confirm(`Permanently delete purchase voucher ${v.voucher_number}? Stock & accounting entries will be reversed cleanly.`)) return;
    try {
      setVouchers((prev) => prev.filter((item) => item.id !== v.id));
      await deleteVoucher(v.id);
      triggerRefresh();
      await loadData();
    } catch (err: any) {
      alert("Error: " + err.message);
      await loadData();
    }
  };

  const totalPurchases = vouchers.reduce((s, v) => s + (Number(v.total_amount) || 0), 0);
  const totalPaid = vouchers.reduce((s, v) => s + (Number(v.paid_amount) || 0), 0);
  const totalOutstanding = vouchers.reduce((s, v) => s + (Number(v.balance_due) || 0), 0);

  if (loading) {
    return (
      <div className="space-y-6">
        <div>
          <h2 className="text-3xl font-bold tracking-tight">Purchase Invoices &amp; Inward Stock</h2>
        </div>
        <IosLoadingView text="Loading purchase vouchers..." minHeight="360px" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-3xl font-bold tracking-tight">Purchase Invoices &amp; Inward Stock</h2>
          <p className="text-muted-foreground mt-1">
            Record raw material &amp; timber purchases, update inventory stock, and track accounts payable.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <BusinessEntitySelector />
          {selectedIds.size > 0 && (
            <Button variant="destructive" size="sm" onClick={handleBulkDelete} disabled={deletingBulk} className="cursor-pointer">
              <Trash2 className="h-4 w-4 mr-1.5" />
              {deletingBulk ? "Deleting..." : `Delete Selected (${selectedIds.size})`}
            </Button>
          )}
          <Button onClick={openNewVoucher} className="bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer">
            <PlusCircle className="h-4 w-4 mr-2" /> New Purchase Invoice
          </Button>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Total Purchases</CardTitle>
            <ShoppingCart className="h-4 w-4 text-rose-400" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-rose-400">₹{totalPurchases.toLocaleString()}</div>
            <p className="text-xs text-muted-foreground mt-1">{vouchers.length} invoices recorded</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Disbursed / Paid</CardTitle>
            <Clock className="h-4 w-4 text-emerald-400" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-emerald-400">₹{totalPaid.toLocaleString()}</div>
            <p className="text-xs text-muted-foreground mt-1">Liquid payments completed</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Payable Balance Owed</CardTitle>
            <XCircle className="h-4 w-4 text-amber-400" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-amber-400">₹{totalOutstanding.toLocaleString()}</div>
            <p className="text-xs text-muted-foreground mt-1">Pending payment to suppliers</p>
          </CardContent>
        </Card>

        <Card className="bg-muted/20">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Auto-Stock Inward</CardTitle>
            <Badge variant="outline" className="border-emerald-500/40 text-emerald-400">Enabled</Badge>
          </CardHeader>
          <CardContent>
            <div className="text-sm font-semibold">Immediate Stock Addition</div>
            <p className="text-[11px] text-muted-foreground mt-0.5">Increments timber, veneer, resin stock balances</p>
          </CardContent>
        </Card>
      </div>

      {/* Vouchers Table */}
      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10">
                  <input
                    type="checkbox"
                    checked={vouchers.length > 0 && vouchers.every((v) => selectedIds.has(v.id))}
                    onChange={(e) => {
                      if (e.target.checked) setSelectedIds(new Set(vouchers.map((v) => v.id)));
                      else setSelectedIds(new Set());
                    }}
                  />
                </TableHead>
                <TableHead>Invoice #</TableHead>
                <TableHead>Date</TableHead>
                <TableHead>Supplier</TableHead>
                <TableHead className="text-right">Subtotal</TableHead>
                <TableHead className="text-right">Tax</TableHead>
                <TableHead className="text-right">Total (₹)</TableHead>
                <TableHead className="text-right">Paid (₹)</TableHead>
                <TableHead className="text-right">Balance Due (₹)</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {vouchers.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={11} className="text-center py-8 text-muted-foreground text-sm">
                    No purchase vouchers found. Click "New Purchase Invoice" to record supplier bills.
                  </TableCell>
                </TableRow>
              ) : (
                vouchers.map((v) => (
                  <TableRow key={v.id}>
                    <TableCell>
                      <input
                        type="checkbox"
                        checked={selectedIds.has(v.id)}
                        onChange={() => {
                          setSelectedIds((prev) => {
                            const next = new Set(prev);
                            if (next.has(v.id)) next.delete(v.id);
                            else next.add(v.id);
                            return next;
                          });
                        }}
                      />
                    </TableCell>
                    <TableCell className="font-mono font-bold text-xs">{v.voucher_number}</TableCell>
                    <TableCell className="text-xs">{new Date(v.voucher_date).toLocaleDateString()}</TableCell>
                    <TableCell className="font-semibold text-xs">{v.party_entity_name || "—"}</TableCell>
                    <TableCell className="text-right text-xs">₹{Number(v.subtotal).toLocaleString()}</TableCell>
                    <TableCell className="text-right text-xs">₹{Number(v.tax_amount).toLocaleString()}</TableCell>
                    <TableCell className="text-right font-bold text-xs text-rose-400">
                      ₹{Number(v.total_amount).toLocaleString()}
                    </TableCell>
                    <TableCell className="text-right text-xs text-emerald-400">
                      ₹{Number(v.paid_amount).toLocaleString()}
                    </TableCell>
                    <TableCell className="text-right font-semibold text-xs text-amber-400">
                      ₹{Number(v.balance_due).toLocaleString()}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant="outline"
                        className={
                          v.payment_status === "paid"
                            ? "border-emerald-500/40 text-emerald-400 bg-emerald-500/10 text-[10px]"
                            : v.payment_status === "partial"
                            ? "border-amber-500/40 text-amber-400 bg-amber-500/10 text-[10px]"
                            : "border-rose-500/40 text-rose-400 bg-rose-500/10 text-[10px]"
                        }
                      >
                        {v.payment_status.toUpperCase()}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => openEditVoucher(v)}
                          className="h-7 w-7 text-blue-400 hover:text-blue-300 cursor-pointer"
                          title="Edit Purchase Voucher"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        {v.status === "posted" && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleCancelVoucher(v)}
                            className="h-7 text-xs text-muted-foreground hover:text-amber-400"
                          >
                            Cancel
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => handleDeleteVoucher(v)}
                          className="h-7 w-7 text-muted-foreground hover:text-rose-400 cursor-pointer"
                          title="Delete Purchase Voucher"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* New Purchase Invoice Modal */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-[850px] max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editingVoucherId ? "Edit Purchase Voucher / Supplier Invoice" : "New Purchase Voucher / Supplier Invoice"}
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4 py-2 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Invoice # *</Label>
                <Input
                  value={voucherNumber}
                  onChange={(e) => setVoucherNumber(e.target.value)}
                  className="h-8 text-xs font-mono"
                  required
                />
              </div>

              <div className="space-y-1">
                <Label className="text-xs">Invoice Date *</Label>
                <Input
                  type="date"
                  value={voucherDate}
                  onChange={(e) => setVoucherDate(e.target.value)}
                  className="h-8 text-xs"
                  required
                />
              </div>

              <div className="col-span-2 space-y-1">
                <Label className="text-xs">Supplier (Contact) *</Label>
                <Select value={supplierId} onValueChange={setSupplierId}>
                  <SelectTrigger className="h-8 text-xs">
                    <SelectValue placeholder="Select Supplier" />
                  </SelectTrigger>
                  <SelectContent searchable searchPlaceholder="Search suppliers...">
                    {suppliers.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.name} ({s.type})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Manual Base Price + Manual Tax Section */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 border-t pt-3">
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Base Price / Taxable Value (₹) *</Label>
                <Input
                  type="number"
                  value={baseAmount}
                  onChange={(e) => setBaseAmount(e.target.value)}
                  min="0"
                  step="0.01"
                  placeholder="Enter base price before tax"
                  className="h-9 text-sm font-bold font-mono"
                  required
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold flex items-center justify-between">
                  <span>Tax Amount (₹)</span>
                  {subtotal > 0 && totalTax > 0 && (
                    <span className="text-[10px] font-mono text-amber-400">
                      {effectiveTaxPercent}% eff.
                    </span>
                  )}
                </Label>
                <Input
                  type="number"
                  value={taxAmountInput}
                  onChange={(e) => setTaxAmountInput(e.target.value)}
                  min="0"
                  step="0.01"
                  placeholder="Enter manual tax amount"
                  className="h-9 text-sm font-bold font-mono text-amber-400"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Bill Description / Particulars (Optional)</Label>
                <Input
                  value={billDescription}
                  onChange={(e) => setBillDescription(e.target.value)}
                  placeholder="e.g. Plywood / Timber purchase bill"
                  className="h-9 text-xs"
                />
              </div>
            </div>

            {/* Financial Summary & Payment */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border-t pt-3">
              <div className="space-y-3">
                <div className="space-y-1">
                  <Label className="text-xs">Payment Method</Label>
                  <Select value={paymentMethod} onValueChange={setPaymentMethod}>
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent searchable searchPlaceholder="Search suppliers...">
                      <SelectItem value="credit">Full Credit (Pay Later)</SelectItem>
                      <SelectItem value="cash">Cash in Hand</SelectItem>
                      <SelectItem value="bank">Bank Transfer (NEFT/RTGS)</SelectItem>
                      <SelectItem value="upi">UPI / Online</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1">
                  <Label className="text-xs">Amount Paid Upfront (₹)</Label>
                  <Input
                    type="number"
                    value={paidNow}
                    onChange={(e) => setPaidNow(e.target.value)}
                    min="0"
                    step="0.01"
                    className="h-8 text-xs"
                  />
                </div>

                <div className="space-y-1">
                  <Label className="text-xs">Supplier Reference / Notes</Label>
                  <Input
                    placeholder="e.g. Timber batch #3, Lorry #KA01AB1234"
                    value={narration}
                    onChange={(e) => setNarration(e.target.value)}
                    className="h-8 text-xs"
                  />
                </div>
              </div>

              <div className="p-3 rounded-lg border border-border/80 bg-muted/40 space-y-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Base Price (Subtotal):</span>
                  <span className="font-semibold font-mono">₹{subtotal.toLocaleString()}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">
                    Manual Tax{subtotal > 0 && totalTax > 0 ? ` (${effectiveTaxPercent}%)` : ""}:
                  </span>
                  <span className="font-mono text-amber-400">₹{totalTax.toLocaleString()}</span>
                </div>
                <div className="flex justify-between text-sm font-bold border-t pt-1 text-rose-400">
                  <span>Grand Total (Base + Tax):</span>
                  <span className="font-mono">₹{grandTotal.toLocaleString()}</span>
                </div>
                <div className="flex justify-between pt-1 border-t text-muted-foreground">
                  <span>Paid Now:</span>
                  <span className="text-emerald-400 font-semibold font-mono">₹{paidAmount.toLocaleString()}</span>
                </div>
                <div className="flex justify-between font-bold text-amber-400">
                  <span>Payable Balance Due:</span>
                  <span className="font-mono">₹{balanceDue.toLocaleString()}</span>
                </div>
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)} className="h-8 text-xs">
              Cancel
            </Button>
            <Button
              onClick={handleSaveVoucher}
              disabled={saving || !supplierId || subtotal <= 0}
              className="bg-emerald-600 hover:bg-emerald-500 text-white h-8 text-xs cursor-pointer"
            >
              {saving ? "Posting..." : "Confirm & Post Purchase"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
