import { localDay } from "@/lib/dates";
import { useState, useEffect, useCallback, useMemo } from "react";
import { useStore } from "@/store";
import { BusinessEntitySelector } from "@/components/erp/BusinessEntitySelector";
import { VoucherStockLogPanel } from "@/components/erp/VoucherStockLogPanel";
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
  PlusCircle, Trash2, ShoppingCart, Clock, XCircle, Pencil, AlertTriangle,
  Truck, MapPin, ChevronDown, ChevronUp, Printer, Building2, CheckCircle2, FileText,
} from "lucide-react";
import type {
  Voucher, Product, ProductVariant, UnitOfMeasurement, PartyCreditWarning,
  StockBalance, StockMovement, BankAccount, BusinessEntity, VoucherTaxSplit,
} from "@/lib/db/erp";
import {
  getSqftPerSheet, GST_STATES, getStateFromGstin,
  formatVoucherReference, parseVoucherReference,
  numberToIndianWords, getHsnCodeForProduct, sqftToSqm,
} from "@/lib/db/erp";
import { printCurrentModalDocument } from "@/lib/print";
import {
  getVouchers, getVoucherWithLines, insertVoucher, updateVoucher,
  getNextVoucherNumber, cancelVoucher, deleteVoucher,
  getPartyCreditWarning, getBankAccounts, getBusinessEntities,
} from "@/lib/db/accounting";
import {
  getProducts, getProductVariants, getUnitsOfMeasurement,
  getStockBalances, getStockMovements,
} from "@/lib/db/inventory";
import { getEntities, Entity } from "@/lib/db/queries";

interface FormLine {
  id: string;
  product_id: string;
  variant_id: string;
  description: string;
  unit: string;
  quantity: number;
  quantity_sqft: number;
  rate: number;
  tax_percent: number;
  tax_amount: number;
  line_total: number;
}

function emptyLine(): FormLine {
  return {
    id: `line_${Date.now()}_${Math.random()}`,
    product_id: "",
    variant_id: "",
    description: "",
    unit: "sheets",
    quantity: 1,
    quantity_sqft: 0,
    rate: 0,
    tax_percent: 18,
    tax_amount: 0,
    line_total: 0,
  };
}

function fmt(n: number) {
  return `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function PurchaseVoucher() {
  const selectedEntityId = useStore((s) => s.selectedBusinessEntityId);
  const refreshTrigger = useStore((s) => s.refreshTrigger);
  const triggerRefresh = useStore((s) => s.triggerRefresh);

  const [activeTab, setActiveTab] = useState<"INVOICES" | "STOCK_LOGS">("INVOICES");
  const [vouchers, setVouchers] = useState<Voucher[]>([]);
  const [purchaseMovements, setPurchaseMovements] = useState<StockMovement[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [variants, setVariants] = useState<ProductVariant[]>([]);
  const [suppliers, setSuppliers] = useState<Entity[]>([]);
  const [units, setUnits] = useState<UnitOfMeasurement[]>([]);
  const [stockBalances, setStockBalances] = useState<StockBalance[]>([]);
  const [bankAccounts, setBankAccounts] = useState<BankAccount[]>([]);
  const [bizEntities, setBizEntities] = useState<BusinessEntity[]>([]);
  const [loading, setLoading] = useState(true);

  // Dialog State
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingVoucherId, setEditingVoucherId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [voucherNumber, setVoucherNumber] = useState("");
  const [voucherDate, setVoucherDate] = useState(() => localDay());
  const [supplierId, setSupplierId] = useState("");
  const [supplierInvNo, setSupplierInvNo] = useState("");
  const [supplierInvDate, setSupplierInvDate] = useState("");
  const [placeOfSupplyCode, setPlaceOfSupplyCode] = useState("32");
  const [paymentMethod, setPaymentMethod] = useState("credit");
  const [selectedBankAccountId, setSelectedBankAccountId] = useState("none");
  const [paidNow, setPaidNow] = useState("0");
  const [autoRoundOff, setAutoRoundOff] = useState(true);
  const [narration, setNarration] = useState("");
  const [customReference, setCustomReference] = useState("");
  const [lines, setLines] = useState<FormLine[]>([emptyLine()]);
  const [partyWarning, setPartyWarning] = useState<PartyCreditWarning | null>(null);

  // Collapsible Tally Shipping / Consignee Address
  const [showShipping, setShowShipping] = useState(false);
  const [shippingSameAsBuyer, setShippingSameAsBuyer] = useState(true);
  const [consigneeName, setConsigneeName] = useState("");
  const [shippingAddress, setShippingAddress] = useState("");
  const [shippingGstin, setShippingGstin] = useState("");
  const [shippingState, setShippingState] = useState("");
  const [shippingStateCode, setShippingStateCode] = useState("");

  // Collapsible Tally Transport / Dispatch Details
  const [showTransport, setShowTransport] = useState(false);
  const [vehicleNumber, setVehicleNumber] = useState("");
  const [destination, setDestination] = useState("");
  const [dispatchedThrough, setDispatchedThrough] = useState("Road");
  const [ewayBillNo, setEwayBillNo] = useState("");
  const [lrNumber, setLrNumber] = useState("");
  const [buyerOrderNo, setBuyerOrderNo] = useState("");
  const [buyerOrderDate, setBuyerOrderDate] = useState("");
  const [termsOfDelivery, setTermsOfDelivery] = useState("");

  // Print / Save PDF Modal
  const [printModalOpen, setPrintModalOpen] = useState(false);
  const [printVoucher, setPrintVoucher] = useState<Voucher | null>(null);
  const [loadingPrint, setLoadingPrint] = useState(false);

  const loadData = useCallback(() => {
    setLoading(true);
    Promise.all([
      getVouchers({
        voucherType: "purchase",
        businessEntityId: selectedEntityId || undefined,
      }),
      getStockMovements({
        businessEntityId: selectedEntityId || undefined,
        movementType: "purchase",
        limit: 500,
      }),
      getProducts(),
      getProductVariants(),
      getEntities(),
      getUnitsOfMeasurement(),
      getStockBalances(selectedEntityId || undefined),
      getBankAccounts(selectedEntityId || undefined),
      getBusinessEntities(),
    ])
      .then(([vList, mList, pList, varList, eList, uList, sbList, bList, beList]) => {
        setVouchers(vList);
        setPurchaseMovements(mList);
        setProducts(pList);
        setVariants(varList);
        setSuppliers(
          eList.filter((e) => {
            const t = e.type.toLowerCase();
            return !t.includes("customer") || t.includes("supplier") || t.includes("vendor") || t.includes("both");
          })
        );
        setUnits(uList.filter((u) => u.is_active !== false));
        setStockBalances(sbList);
        setBankAccounts(bList);
        setBizEntities(beList);
      })
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [selectedEntityId]);

  useEffect(loadData, [loadData, refreshTrigger]);

  const activeBiz = bizEntities.find((b) => b.id === selectedEntityId);
  const companyState = useMemo(
    () => getStateFromGstin(activeBiz?.gstin) || { code: "32", name: "Kerala" },
    [activeBiz]
  );

  const handleSupplierChange = (sid: string) => {
    setSupplierId(sid);
    const sup = suppliers.find((s) => s.id === sid);
    if (sup?.gstin) {
      const st = getStateFromGstin(sup.gstin);
      if (st) {
        setPlaceOfSupplyCode(st.code);
        return;
      }
    }
    setPlaceOfSupplyCode(companyState.code);
  };

  const resetTallySections = () => {
    setSupplierInvNo("");
    setSupplierInvDate("");
    setSelectedBankAccountId("none");
    setAutoRoundOff(true);
    setCustomReference("");
    setShowShipping(false);
    setShippingSameAsBuyer(true);
    setConsigneeName("");
    setShippingAddress("");
    setShippingGstin("");
    setShippingState("");
    setShippingStateCode("");
    setShowTransport(false);
    setVehicleNumber("");
    setDestination("");
    setDispatchedThrough("Road");
    setEwayBillNo("");
    setLrNumber("");
    setBuyerOrderNo("");
    setBuyerOrderDate("");
    setTermsOfDelivery("");
  };

  const openNewVoucher = async () => {
    if (!selectedEntityId) {
      alert("Please select a specific Operating Business Entity at the top header.");
      return;
    }
    setEditingVoucherId(null);
    resetTallySections();
    try {
      const nextNum = await getNextVoucherNumber("PUR",selectedEntityId);
      setVoucherNumber(nextNum);
    } catch {
      setVoucherNumber(`PUR-${new Date().getFullYear()}-0001`);
    }
    setVoucherDate(localDay());
    setSupplierId("");
    setPlaceOfSupplyCode(companyState.code);
    setPaymentMethod("credit");
    setPaidNow("0");
    setNarration("");
    setLines([emptyLine()]);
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
      setVoucherDate(full.voucher_date ? full.voucher_date.split("T")[0] : localDay());
      setSupplierId(full.party_entity_id || "");
      setPaymentMethod(full.payment_method || "credit");
      setSelectedBankAccountId(full.bank_account_id || "none");
      setPaidNow(String(full.upfront_amount ?? full.paid_amount ?? 0));
      setNarration(full.narration || "");

      const meta = parseVoucherReference(full.reference);
      setCustomReference(meta.customRef || "");
      setAutoRoundOff(meta.roundOff != null);
      setSupplierInvNo(meta.eInvoice?.ackNo || "");
      setSupplierInvDate(meta.eInvoice?.ackDate || "");
      setTermsOfDelivery(meta.eInvoice?.termsOfDelivery || "");
      if (meta.taxSplit?.placeOfSupplyCode) {
        setPlaceOfSupplyCode(meta.taxSplit.placeOfSupplyCode);
      } else {
        setPlaceOfSupplyCode(companyState.code);
      }
      if (meta.transport) {
        setShowTransport(true);
        setVehicleNumber(meta.transport.vehicleNumber || "");
        setDestination(meta.transport.destination || "");
        setDispatchedThrough(meta.transport.dispatchedThrough || "Road");
        setEwayBillNo(meta.transport.ewayBillNo || "");
        setLrNumber(meta.transport.lrNumber || "");
        setBuyerOrderNo(meta.transport.buyerOrderNo || "");
        setBuyerOrderDate(meta.transport.buyerOrderDate || "");
      } else {
        setShowTransport(false);
      }
      if (meta.shipping && meta.shipping.sameAsBuyer === false) {
        setShowShipping(true);
        setShippingSameAsBuyer(false);
        setConsigneeName(meta.shipping.consigneeName || "");
        setShippingAddress(meta.shipping.address || "");
        setShippingGstin(meta.shipping.gstin || "");
        setShippingState(meta.shipping.state || "");
        setShippingStateCode(meta.shipping.stateCode || "");
      } else {
        setShowShipping(false);
        setShippingSameAsBuyer(true);
      }

      const loadedLines: FormLine[] = (full.lines || []).map((l, idx) => ({
        id: l.id || `line_${Date.now()}_${idx}`,
        product_id: l.product_id || "",
        variant_id: l.variant_id || "",
        description: l.description || "",
        unit: l.unit || "sheets",
        quantity: Number(l.quantity) || 1,
        quantity_sqft: Number(l.quantity_sqft) || 0,
        rate: Number(l.rate) || 0,
        tax_percent: Number(l.tax_percent) || 0,
        tax_amount: Number(l.tax_amount) || 0,
        line_total: Number(l.line_total) || 0,
      }));
      setLines(loadedLines.length > 0 ? loadedLines : [emptyLine()]);
      setDialogOpen(true);
    } catch (err: any) {
      alert("Failed to load voucher for editing: " + (err.message || err));
    }
  };

  const updateLine = (id: string, updates: Partial<FormLine>) => {
    setLines((prev) =>
      prev.map((l) => {
        if (l.id !== id) return l;
        const updated = { ...l, ...updates };
        const prod = products.find((p) => p.id === updated.product_id);
        const variant = variants.find((v) => v.id === updated.variant_id);

        if (prod?.category === "plywood" && variant?.size) {
          const sqftPerSheet = variant.sqft_per_sheet || getSqftPerSheet(variant.size);
          updated.quantity_sqft = Math.round((updated.quantity || 0) * sqftPerSheet * 100) / 100;
        } else if (!prod || prod.category !== "plywood") {
          updated.quantity_sqft = 0;
        }

        const baseAmount =
          prod?.category === "plywood" && updated.quantity_sqft > 0
            ? updated.quantity_sqft * updated.rate
            : updated.quantity * updated.rate;

        const tax = (baseAmount * (updated.tax_percent || 0)) / 100;
        updated.tax_amount = Math.round(tax * 100) / 100;
        updated.line_total = Math.round((baseAmount + tax) * 100) / 100;
        return updated;
      })
    );
  };

  const removeLine = (id: string) => {
    if (lines.length <= 1) return;
    setLines((prev) => prev.filter((l) => l.id !== id));
  };

  const addLine = () => setLines((prev) => [...prev, emptyLine()]);

  const subtotal = Math.round(
    lines.reduce((s, l) => {
      const prod = products.find((p) => p.id === l.product_id);
      const base = prod?.category === "plywood" && l.quantity_sqft > 0 ? l.quantity_sqft * l.rate : l.quantity * l.rate;
      return s + base;
    }, 0) * 100
  ) / 100;

  const totalTax = Math.round(lines.reduce((s, l) => s + (l.tax_amount || 0), 0) * 100) / 100;
  const exactGrandTotal = Math.round((subtotal + totalTax) * 100) / 100;
  const grandTotal = autoRoundOff ? Math.round(exactGrandTotal) : exactGrandTotal;
  const roundOff = Math.round((grandTotal - exactGrandTotal) * 100) / 100;
  const paidAmount = parseFloat(paidNow) || 0;
  const balanceDue = Math.max(0, Math.round((grandTotal - paidAmount) * 100) / 100);
  const paymentStatus: "paid" | "partial" | "unpaid" =
    balanceDue <= 0 ? "paid" : paidAmount > 0 ? "partial" : "unpaid";

  const supplyState = useMemo(
    () => GST_STATES.find((s) => s.code === placeOfSupplyCode) || companyState,
    [placeOfSupplyCode, companyState]
  );
  const isInterState = companyState.code !== supplyState.code;
  const effectiveTaxPct = subtotal > 0 ? Math.round((totalTax / subtotal) * 10000) / 100 : 0;

  const taxSplit: VoucherTaxSplit = useMemo(() => {
    if (isInterState) {
      return {
        isInterState: true,
        taxPercent: effectiveTaxPct,
        cgstPercent: 0,
        cgstAmount: 0,
        sgstPercent: 0,
        sgstAmount: 0,
        igstPercent: effectiveTaxPct,
        igstAmount: totalTax,
        sellerStateCode: supplyState.code,
        sellerStateName: supplyState.name,
        placeOfSupplyCode: companyState.code,
        placeOfSupplyName: companyState.name,
      };
    }
    const halfPct = Math.round((effectiveTaxPct / 2) * 100) / 100;
    const cgstAmt = Math.round((totalTax / 2) * 100) / 100;
    return {
      isInterState: false,
      taxPercent: effectiveTaxPct,
      cgstPercent: halfPct,
      cgstAmount: cgstAmt,
      sgstPercent: halfPct,
      sgstAmount: Math.round((totalTax - cgstAmt) * 100) / 100,
      igstPercent: 0,
      igstAmount: 0,
      sellerStateCode: supplyState.code,
      sellerStateName: supplyState.name,
      placeOfSupplyCode: companyState.code,
      placeOfSupplyName: companyState.name,
    };
  }, [isInterState, effectiveTaxPct, totalTax, supplyState, companyState]);

  useEffect(() => {
    if (!dialogOpen || !supplierId) {
      setPartyWarning(null);
      return;
    }
    getPartyCreditWarning(supplierId, balanceDue, editingVoucherId)
      .then(setPartyWarning)
      .catch(() => setPartyWarning(null));
  }, [dialogOpen, supplierId, balanceDue, editingVoucherId]);

  const handleOpenPrint = async (voucherId: string) => {
    setPrintVoucher(null);
    setLoadingPrint(true);
    setPrintModalOpen(true);
    try {
      const full = await getVoucherWithLines(voucherId);
      if (!full) throw new Error("Voucher unavailable");
      setPrintVoucher(full);
    } catch {
      alert("Failed to load purchase voucher for print.");
      setPrintModalOpen(false);
    } finally {
      setLoadingPrint(false);
    }
  };

  const handleSaveVoucher = async (andPrint: boolean = false) => {
    if (!selectedEntityId) return;
    if (paidAmount>0 && ["bank","upi","cheque"].includes(paymentMethod) && (!selectedBankAccountId || selectedBankAccountId==="none")) return alert("Select the paying bank account.");
    if (!supplierId) {
      alert("Please select a supplier.");
      return;
    }
    if (lines.some((l) => !l.product_id || l.quantity <= 0)) {
      alert("Please provide valid products and quantities for all lines.");
      return;
    }
    const missingVariantLine = lines.find((l) => {
      const pVars = variants.filter((v) => v.product_id === l.product_id);
      return pVars.length > 0 && !l.variant_id;
    });
    if (missingVariantLine) {
      alert("Please select a size / thickness variant for products that have variants so stock updates the exact row.");
      return;
    }
    if (partyWarning && balanceDue > 0 && (partyWarning.hasOverdueWarning || partyWarning.exceedsCreditLimit)) {
      const ok = window.confirm(
        `WARNING SIGNAL (${partyWarning.partyName}):\n` +
        (partyWarning.hasOverdueWarning ? `• ${partyWarning.overdueCount} unpaid bill(s) exceed ${partyWarning.creditPeriodDays} days (max ${partyWarning.maxOverdueDays} days)\n` : "") +
        (partyWarning.exceedsCreditLimit && partyWarning.creditLimit != null ? `• Credit Limit ₹${partyWarning.creditLimit.toLocaleString("en-IN")} exceeded!\n` : "") +
        `\nProceed saving Purchase Voucher?`
      );
      if (!ok) return;
    }

    setSaving(true);
    try {
      const refString = formatVoucherReference({
        transport: {
          vehicleNumber: vehicleNumber.trim() || undefined,
          destination: destination.trim() || undefined,
          dispatchedThrough: dispatchedThrough.trim() || undefined,
          ewayBillNo: ewayBillNo.trim() || undefined,
          lrNumber: lrNumber.trim() || undefined,
          buyerOrderNo: buyerOrderNo.trim() || undefined,
          buyerOrderDate: buyerOrderDate || undefined,
        },
        shipping: shippingSameAsBuyer
          ? { sameAsBuyer: true }
          : {
              sameAsBuyer: false,
              consigneeName: consigneeName.trim() || undefined,
              address: shippingAddress.trim() || undefined,
              gstin: shippingGstin.trim() || undefined,
              state: shippingState.trim() || undefined,
              stateCode: shippingStateCode.trim() || undefined,
            },
        eInvoice: {
          ackNo: supplierInvNo.trim() || undefined,
          ackDate: supplierInvDate || undefined,
          termsOfDelivery: termsOfDelivery.trim() || undefined,
        },
        customRef: customReference.trim() || undefined,
        roundOff: autoRoundOff ? roundOff : undefined,
        taxSplit,
      });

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
        bank_account_id: selectedBankAccountId !== "none" ? selectedBankAccountId : null,
        reference: refString,
        narration: narration || null,
        source_transaction_id: null,
        status: "posted" as const,
        lines: lines.map((l, i) => ({
          line_no: i + 1,
          product_id: l.product_id,
          variant_id: l.variant_id || null,
          description: l.description || products.find((p) => p.id === l.product_id)?.name || null,
          unit: l.unit || null,
          quantity: l.quantity,
          quantity_sqft: l.quantity_sqft || null,
          rate: l.rate,
          tax_percent: l.tax_percent || 0,
          tax_amount: l.tax_amount || 0,
          line_total: l.line_total,
          debit_account_id: "acc_purchase",
          credit_account_id: "acc_payable",
        })),
      };

      const savedId = editingVoucherId
        ? await updateVoucher(editingVoucherId, payload)
        : await insertVoucher(payload);

      triggerRefresh();
      setDialogOpen(false);
      setEditingVoucherId(null);
      if (andPrint && savedId) {
        handleOpenPrint(savedId);
      }
    } catch (err: any) {
      alert("Failed to save purchase voucher: " + (err.message || err));
    } finally {
      setSaving(false);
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
          <h2 className="text-3xl font-bold tracking-tight">Purchase Vouchers &amp; Inward Stock</h2>
          <p className="text-muted-foreground mt-1">
            Tally-style supplier invoices with shipping &amp; dispatch details, GST split, PDF export, and auto stock inward.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <BusinessEntitySelector />
          <Button onClick={openNewVoucher} className="bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer">
            <PlusCircle className="h-4 w-4 mr-2" /> New Purchase Voucher
          </Button>
        </div>
      </div>

      {/* Segmented View Tabs (Clean, zero clutter) */}
      <div className="flex flex-wrap items-center gap-2 border-b pb-2">
        <Button
          size="sm"
          variant={activeTab === "INVOICES" ? "default" : "outline"}
          onClick={() => setActiveTab("INVOICES")}
          className="h-8 text-xs font-medium cursor-pointer"
        >
          <FileText className="h-3.5 w-3.5 mr-1.5" />
          Purchase Invoices ({vouchers.length})
        </Button>
        <Button
          size="sm"
          variant={activeTab === "STOCK_LOGS" ? "default" : "outline"}
          onClick={() => setActiveTab("STOCK_LOGS")}
          className="h-8 text-xs font-medium cursor-pointer"
        >
          Stock Inward Logs ({purchaseMovements.length})
        </Button>
      </div>

      {activeTab === "STOCK_LOGS" ? (
        <VoucherStockLogPanel mode="purchase" movements={purchaseMovements} vouchers={vouchers} />
      ) : (
        <>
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
                <div className="text-sm font-semibold">{purchaseMovements.length} Stock Logs</div>
                <p className="text-[11px] text-muted-foreground mt-0.5">Auto-increments plywood, veneer, glue &amp; raw stock</p>
              </CardContent>
            </Card>
          </div>

          {/* Vouchers Table */}
          <Card className="overflow-hidden">
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Voucher #</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead>Supplier</TableHead>
                    <TableHead>Vehicle / Transport</TableHead>
                    <TableHead className="text-right">Qty</TableHead>
                    <TableHead className="text-right">Subtotal</TableHead>
                    <TableHead className="text-right">Tax</TableHead>
                    <TableHead className="text-right">Total (₹)</TableHead>
                    <TableHead className="text-right">Paid (₹)</TableHead>
                    <TableHead className="text-right">Balance Due</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="sticky right-0 z-10 bg-card/95 backdrop-blur border-l border-border/60 text-right whitespace-nowrap">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {vouchers.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={12} className="text-center py-8 text-muted-foreground text-sm">
                        No purchase vouchers found. Click "New Purchase Voucher" to record supplier bills.
                      </TableCell>
                    </TableRow>
                  ) : (
                    vouchers.map((v) => (
                      <TableRow key={v.id}>
                        <TableCell className="font-mono font-bold text-xs">{v.voucher_number}</TableCell>
                        <TableCell className="text-xs whitespace-nowrap">{new Date(v.voucher_date).toLocaleDateString()}</TableCell>
                        <TableCell className="text-xs">
                          <div className="font-semibold">{v.party_entity_name || "—"}</div>
                          {v.shipping && !v.shipping.sameAsBuyer && v.shipping.consigneeName && (
                            <div className="text-[10px] text-muted-foreground flex items-center gap-1">
                              <MapPin className="h-2.5 w-2.5 text-amber-500" />
                              Ship: {v.shipping.consigneeName}
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {v.transport?.vehicleNumber ? (
                            <div className="flex items-center gap-1 font-mono">
                              <Truck className="h-3 w-3 text-primary" />
                              <span>{v.transport.vehicleNumber}</span>
                            </div>
                          ) : "—"}
                        </TableCell>
                        <TableCell className="text-right text-xs font-mono">
                          {(() => {
                            const qtySum = (v.lines || []).reduce((s, l) => s + (Number(l.quantity) || 0), 0);
                            if (qtySum <= 0) return "—";
                            const firstUnit = v.lines?.[0]?.unit || "units";
                            return `${qtySum.toLocaleString()} ${v.lines && v.lines.length > 1 ? "units" : firstUnit}`;
                          })()}
                        </TableCell>
                        <TableCell className="text-right text-xs font-mono">₹{Number(v.subtotal).toLocaleString()}</TableCell>
                        <TableCell className="text-right text-xs font-mono">₹{Number(v.tax_amount).toLocaleString()}</TableCell>
                        <TableCell className="text-right font-bold text-xs font-mono text-rose-400">
                          ₹{Number(v.total_amount).toLocaleString()}
                        </TableCell>
                        <TableCell className="text-right text-xs font-mono text-emerald-400">
                          ₹{Number(v.paid_amount).toLocaleString()}
                        </TableCell>
                        <TableCell className="text-right font-semibold text-xs font-mono text-amber-400">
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
                        <TableCell className="sticky right-0 z-10 bg-card/95 backdrop-blur border-l border-border/60 text-right whitespace-nowrap">
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => openEditVoucher(v)}
                              className="h-7 px-2 text-xs text-blue-400 border-blue-500/30 hover:bg-blue-500/10 hover:text-blue-300 cursor-pointer"
                              title="Edit Purchase Voucher"
                            >
                              <Pencil className="h-3.5 w-3.5 mr-1" /> Edit
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => handleOpenPrint(v.id)}
                              className="h-7 w-7 text-primary hover:text-primary/80 cursor-pointer"
                              title="Print / Save PDF"
                            >
                              <Printer className="h-3.5 w-3.5" />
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
        </>
      )}

      {/* Tally-Style New / Edit Purchase Voucher Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-4xl max-h-[92vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editingVoucherId ? "Edit Purchase Voucher" : "New Purchase Voucher (Tally GST Layout)"}
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4 py-1 text-xs">
            {/* Header Fields */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Purchase Voucher # *</Label>
                <Input value={voucherNumber} onChange={(e) => setVoucherNumber(e.target.value)} className="h-8 text-xs font-mono font-semibold" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Voucher Date *</Label>
                <Input type="date" value={voucherDate} onChange={(e) => setVoucherDate(e.target.value)} className="h-8 text-xs" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Supplier (Party A/c) *</Label>
                <Select value={supplierId} onValueChange={handleSupplierChange}>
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
              <div className="space-y-1">
                <Label className="text-xs">Supplier Invoice No.</Label>
                <Input value={supplierInvNo} onChange={(e) => setSupplierInvNo(e.target.value)} placeholder="e.g. SUP/2026/114" className="h-8 text-xs font-mono" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Supplier Invoice Date</Label>
                <Input type="date" value={supplierInvDate} onChange={(e) => setSupplierInvDate(e.target.value)} className="h-8 text-xs" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Supplier State (Supply From)</Label>
                <Select value={placeOfSupplyCode} onValueChange={setPlaceOfSupplyCode}>
                  <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent className="max-h-56">
                    {GST_STATES.map((st) => (
                      <SelectItem key={st.code} value={st.code}>
                        {st.code} - {st.name} {st.code === companyState.code ? "(Home State)" : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {partyWarning && balanceDue > 0 && (partyWarning.hasOverdueWarning || partyWarning.exceedsCreditLimit) && (
              <div className="p-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 text-amber-300 flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <div className="font-semibold">Credit Warning — {partyWarning.partyName}</div>
                  {partyWarning.hasOverdueWarning && (
                    <div>• {partyWarning.overdueCount} unpaid bill(s) exceed {partyWarning.creditPeriodDays} days (max {partyWarning.maxOverdueDays} days)</div>
                  )}
                  {partyWarning.exceedsCreditLimit && partyWarning.creditLimit != null && (
                    <div>• Projected balance exceeds credit limit of ₹{partyWarning.creditLimit.toLocaleString("en-IN")}</div>
                  )}
                </div>
              </div>
            )}

            {/* Collapsible: Transport & Dispatch Details */}
            <div className="rounded-lg border bg-card/60 overflow-hidden">
              <button
                type="button"
                onClick={() => setShowTransport((p) => !p)}
                className="w-full flex items-center justify-between p-2.5 px-3 text-xs font-semibold hover:bg-muted/50 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2">
                  <Truck className="h-3.5 w-3.5 text-primary" />
                  <span>Transport &amp; Dispatch Details</span>
                  <Badge variant="outline" className="text-[10px] font-normal py-0 h-4">Optional</Badge>
                </div>
                {showTransport ? <ChevronUp className="h-4 w-4 text-muted-foreground" /> : <ChevronDown className="h-4 w-4 text-muted-foreground" />}
              </button>
              {showTransport && (
                <div className="p-3 pt-2 border-t grid grid-cols-1 sm:grid-cols-3 gap-3 bg-muted/15">
                  <div className="space-y-1">
                    <Label className="text-[11px]">e-Way Bill No.</Label>
                    <Input value={ewayBillNo} onChange={(e) => setEwayBillNo(e.target.value)} className="h-8 text-xs font-mono" />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px]">Motor Vehicle No.</Label>
                    <Input value={vehicleNumber} onChange={(e) => setVehicleNumber(e.target.value.toUpperCase())} className="h-8 text-xs font-mono uppercase" />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px]">LR / RR No.</Label>
                    <Input value={lrNumber} onChange={(e) => setLrNumber(e.target.value)} className="h-8 text-xs font-mono" />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px]">Dispatched Through</Label>
                    <Input value={dispatchedThrough} onChange={(e) => setDispatchedThrough(e.target.value)} className="h-8 text-xs" />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px]">Destination / Godown</Label>
                    <Input value={destination} onChange={(e) => setDestination(e.target.value)} className="h-8 text-xs" />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px]">Terms of Delivery</Label>
                    <Input value={termsOfDelivery} onChange={(e) => setTermsOfDelivery(e.target.value)} placeholder="e.g. EX-FACTORY / FOR" className="h-8 text-xs" />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px]">PO / Order No.</Label>
                    <Input value={buyerOrderNo} onChange={(e) => setBuyerOrderNo(e.target.value)} className="h-8 text-xs font-mono" />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px]">PO / Order Date</Label>
                    <Input type="date" value={buyerOrderDate} onChange={(e) => setBuyerOrderDate(e.target.value)} className="h-8 text-xs" />
                  </div>
                </div>
              )}
            </div>

            {/* Collapsible: Consignee / Shipping / Delivery Address */}
            <div className="rounded-lg border bg-card/60 overflow-hidden">
              <button
                type="button"
                onClick={() => setShowShipping((p) => !p)}
                className="w-full flex items-center justify-between p-2.5 px-3 text-xs font-semibold hover:bg-muted/50 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2">
                  <MapPin className="h-3.5 w-3.5 text-amber-500" />
                  <span>Shipping / Delivery Address (Consignee)</span>
                  <Badge variant="outline" className="text-[10px] font-normal py-0 h-4">
                    {shippingSameAsBuyer ? "Same as Company" : "Custom"}
                  </Badge>
                </div>
                {showShipping ? <ChevronUp className="h-4 w-4 text-muted-foreground" /> : <ChevronDown className="h-4 w-4 text-muted-foreground" />}
              </button>
              {showShipping && (
                <div className="p-3 pt-2 border-t space-y-3 bg-muted/15">
                  <label className="flex items-center gap-2 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={shippingSameAsBuyer}
                      onChange={(e) => setShippingSameAsBuyer(e.target.checked)}
                      className="rounded"
                    />
                    <span>Deliver to our company address ({activeBiz?.name || "Selected Company"})</span>
                  </label>
                  {!shippingSameAsBuyer && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <Label className="text-[11px]">Consignee / Godown Name</Label>
                        <Input value={consigneeName} onChange={(e) => setConsigneeName(e.target.value)} className="h-8 text-xs" />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-[11px]">Consignee GSTIN</Label>
                        <Input value={shippingGstin} onChange={(e) => setShippingGstin(e.target.value.toUpperCase())} className="h-8 text-xs font-mono uppercase" />
                      </div>
                      <div className="sm:col-span-2 space-y-1">
                        <Label className="text-[11px]">Delivery Address</Label>
                        <Input value={shippingAddress} onChange={(e) => setShippingAddress(e.target.value)} className="h-8 text-xs" />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-[11px]">State</Label>
                        <Input value={shippingState} onChange={(e) => setShippingState(e.target.value)} className="h-8 text-xs" />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-[11px]">State Code</Label>
                        <Input value={shippingStateCode} onChange={(e) => setShippingStateCode(e.target.value)} className="h-8 text-xs font-mono" />
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Line Items Linked to Live Stock */}
            <div className="space-y-2 rounded-md border border-emerald-500/25 bg-emerald-500/5 p-3">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-xs uppercase tracking-wider text-emerald-400">
                  Purchased Items &amp; Quantity (Auto-Adds to Stock on Post)
                </span>
                <Button size="sm" variant="outline" onClick={addLine} className="h-7 text-xs border-emerald-500/40 text-emerald-400 cursor-pointer">
                  <PlusCircle className="h-3.5 w-3.5 mr-1" /> Add Line
                </Button>
              </div>
              <div className="space-y-2">
                {lines.map((line) => {
                  const prod = products.find((p) => p.id === line.product_id);
                  const pVariants = variants.filter((v) => v.product_id === line.product_id);
                  const isPlywood = prod?.category === "plywood";
                  const isVeneer = prod?.category === "face_veneer" || prod?.category === "other_veneer";
                  const isRawOther = prod?.category === "wood" || prod?.category === "gum_resin" || prod?.category === "other";
                  const balRow = stockBalances.find(
                    (sb) => sb.product_id === line.product_id && (pVariants.length > 0 ? sb.variant_id === line.variant_id : !sb.variant_id)
                  );
                  const curStock = isVeneer
                    ? Number(balRow?.qty_pieces || 0)
                    : isRawOther
                      ? Number(balRow?.qty_other || 0)
                      : Number(balRow?.qty_sheets || 0);
                  const stockUnit = isVeneer ? "pcs" : isRawOther ? (prod?.unit || "units") : "sheets";
                  const afterStock = Math.round((curStock + (Number(line.quantity) || 0)) * 100) / 100;

                  return (
                    <div key={line.id} className="p-2.5 rounded-lg border border-border/80 bg-background/80 grid grid-cols-12 gap-2 items-end">
                      <div className={pVariants.length > 0 ? "col-span-12 sm:col-span-3 space-y-1" : "col-span-12 sm:col-span-5 space-y-1"}>
                        <Label className="text-[10px]">Product / Brand *</Label>
                        <Select
                          value={line.product_id}
                          onValueChange={(val) => {
                            const pObj = products.find((p) => p.id === val);
                            updateLine(line.id, {
                              product_id: val,
                              variant_id: "",
                              unit: pObj?.unit || "sheets",
                              rate: Number(pObj?.purchase_price) || 0,
                              description: pObj ? `${pObj.brand ? `${pObj.brand} - ` : ""}${pObj.name}` : "",
                            });
                          }}
                        >
                          <SelectTrigger className="h-8 text-xs">
                            <SelectValue placeholder="Select Item" />
                          </SelectTrigger>
                          <SelectContent searchable searchPlaceholder="Search products...">
                            {products.map((p) => {
                              const iv = p.category === "face_veneer" || p.category === "other_veneer";
                              const ir = p.category === "wood" || p.category === "gum_resin" || p.category === "other";
                              const tot = stockBalances
                                .filter((sb) => sb.product_id === p.id)
                                .reduce((s, sb) => s + (iv ? Number(sb.qty_pieces || 0) : ir ? Number(sb.qty_other || 0) : Number(sb.qty_sheets || 0)), 0);
                              const uLbl = iv ? "pcs" : ir ? (p.unit || "units") : "sheets";
                              return (
                                <SelectItem key={p.id} value={p.id}>
                                  {p.brand ? `[${p.brand}] ` : ""}{p.name} ({p.category}) — {tot.toLocaleString()} {uLbl} in stock
                                </SelectItem>
                              );
                            })}
                          </SelectContent>
                        </Select>
                      </div>

                      {pVariants.length > 0 && (
                        <div className="col-span-12 sm:col-span-2 space-y-1">
                          <Label className="text-[10px]">Variant *</Label>
                          <Select
                            value={line.variant_id}
                            onValueChange={(val) => {
                              const vObj = pVariants.find((v) => v.id === val);
                              updateLine(line.id, {
                                variant_id: val,
                                rate: Number(vObj?.purchase_price) || line.rate,
                              });
                            }}
                          >
                            <SelectTrigger className="h-8 text-xs">
                              <SelectValue placeholder="Size / mm" />
                            </SelectTrigger>
                            <SelectContent searchable searchPlaceholder="Search variants...">
                              {pVariants.map((v) => {
                                const vb = stockBalances.find((sb) => sb.product_id === line.product_id && sb.variant_id === v.id);
                                return (
                                  <SelectItem key={v.id} value={v.id}>
                                    {v.size} {v.thickness ? `• ${v.thickness}mm` : ""} — {Number(vb?.qty_sheets || 0).toLocaleString()} sheets
                                  </SelectItem>
                                );
                              })}
                            </SelectContent>
                          </Select>
                        </div>
                      )}

                      <div className="col-span-4 sm:col-span-2 space-y-1">
                        <Label className="text-[10px]">Qty ({isPlywood ? "Sheets" : line.unit || "Units"}) *</Label>
                        <Input
                          type="number"
                          value={line.quantity || ""}
                          onChange={(e) => updateLine(line.id, { quantity: parseFloat(e.target.value) || 0 })}
                          min="0.01"
                          step="any"
                          className="h-8 text-xs font-mono font-bold"
                        />
                      </div>

                      <div className="col-span-3 sm:col-span-1 space-y-1">
                        <Label className="text-[10px]">Unit</Label>
                        <Select value={line.unit || "sheets"} onValueChange={(val) => updateLine(line.id, { unit: val })}>
                          <SelectTrigger className="h-8 text-xs px-1.5"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            {units.map((u) => (
                              <SelectItem key={u.id} value={u.abbreviation}>{u.abbreviation}</SelectItem>
                            ))}
                            {line.unit && !units.some((u) => u.abbreviation === line.unit) && (
                              <SelectItem value={line.unit}>{line.unit}</SelectItem>
                            )}
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="col-span-5 sm:col-span-1 space-y-1">
                        <Label className="text-[10px]">Rate (₹)</Label>
                        <Input
                          type="number"
                          value={line.rate || ""}
                          onChange={(e) => updateLine(line.id, { rate: parseFloat(e.target.value) || 0 })}
                          min="0"
                          step="0.01"
                          className="h-8 text-xs font-mono px-1.5"
                        />
                      </div>

                      <div className="col-span-4 sm:col-span-1 space-y-1">
                        <Label className="text-[10px]">GST %</Label>
                        <Input
                          type="number"
                          value={line.tax_percent}
                          onChange={(e) => updateLine(line.id, { tax_percent: parseFloat(e.target.value) || 0 })}
                          min="0"
                          max="28"
                          step="0.5"
                          className="h-8 text-xs font-mono px-1.5"
                        />
                      </div>

                      <div className="col-span-6 sm:col-span-1 space-y-1">
                        <Label className="text-[10px]">Total</Label>
                        <div className="h-8 rounded border bg-muted/40 px-1.5 flex items-center justify-end font-mono font-bold text-[11px] truncate">
                          ₹{line.line_total.toLocaleString()}
                        </div>
                      </div>

                      <div className="col-span-2 sm:col-span-1 flex justify-end">
                        <Button variant="ghost" size="icon" onClick={() => removeLine(line.id)} disabled={lines.length <= 1} className="h-8 w-8 text-destructive">
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>

                      {prod && (
                        <div className="col-span-12 flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-border/50 text-[11px]">
                          <span className="text-muted-foreground">
                            {pVariants.length > 0 && !line.variant_id ? (
                              <span className="text-amber-400">Select variant to preview exact stock update</span>
                            ) : (
                              <>
                                Current: <strong className="font-mono text-foreground">{curStock.toLocaleString()} {stockUnit}</strong>
                                {" → "}
                                After Purchase: <strong className="font-mono text-emerald-400">{afterStock.toLocaleString()} {stockUnit}</strong>
                              </>
                            )}
                          </span>
                          {isPlywood && line.quantity_sqft > 0 && (
                            <span className="font-mono text-blue-400">{line.quantity_sqft.toLocaleString()} sq.ft inward</span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Financial Summary & Payment */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label className="text-xs">Payment Method</Label>
                    <Select value={paymentMethod} onValueChange={setPaymentMethod}>
                      <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="credit">Full Credit (Pay Later)</SelectItem>
                        <SelectItem value="cash">Cash in Hand</SelectItem>
                        <SelectItem value="bank">Bank Transfer</SelectItem>
                        <SelectItem value="upi">UPI / Online</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Paid Upfront (₹)</Label>
                    <Input type="number" value={paidNow} onChange={(e) => setPaidNow(e.target.value)} min="0" step="0.01" className="h-8 text-xs font-mono" />
                  </div>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs flex items-center gap-1">
                    <Building2 className="h-3.5 w-3.5 text-muted-foreground" />
                    Bank Account (Optional)
                  </Label>
                  <Select value={selectedBankAccountId} onValueChange={setSelectedBankAccountId}>
                    <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Select bank account" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">None / Cash Only</SelectItem>
                      {bankAccounts.map((b) => (
                        <SelectItem key={b.id} value={b.id}>
                          {b.bank_name} • {b.account_no}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Narration / Notes</Label>
                  <Input value={narration} onChange={(e) => setNarration(e.target.value)} placeholder="Optional remarks" className="h-8 text-xs" />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Custom Reference</Label>
                  <Input value={customReference} onChange={(e) => setCustomReference(e.target.value)} placeholder="Optional ref" className="h-8 text-xs" />
                </div>
              </div>

              <div className="p-3.5 rounded-lg border border-border/80 bg-muted/30 space-y-2 text-xs">
                <div className="flex items-center justify-between font-semibold pb-1 border-b border-border/60">
                  <span className="flex items-center gap-1.5">
                    <CheckCircle2 className="h-3.5 w-3.5 text-primary" />
                    GST Tax Breakdown
                  </span>
                  <Badge variant="outline" className="text-[10px]">
                    {isInterState ? "Inter-State (IGST)" : "Intra-State (CGST+SGST)"}
                  </Badge>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Taxable Subtotal:</span>
                  <span className="font-mono font-semibold">{fmt(subtotal)}</span>
                </div>
                {isInterState ? (
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">IGST ({taxSplit.igstPercent}%):</span>
                    <span className="font-mono">{fmt(taxSplit.igstAmount)}</span>
                  </div>
                ) : (
                  <>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">CGST ({taxSplit.cgstPercent}%):</span>
                      <span className="font-mono">{fmt(taxSplit.cgstAmount)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">SGST ({taxSplit.sgstPercent}%):</span>
                      <span className="font-mono">{fmt(taxSplit.sgstAmount)}</span>
                    </div>
                  </>
                )}
                <label className="flex items-center justify-between text-[11px] text-muted-foreground cursor-pointer">
                  <span className="flex items-center gap-1.5">
                    <input type="checkbox" checked={autoRoundOff} onChange={(e) => setAutoRoundOff(e.target.checked)} className="rounded" />
                    Round Off
                  </span>
                  <span className="font-mono">{roundOff >= 0 ? `+₹${roundOff.toFixed(2)}` : `-₹${Math.abs(roundOff).toFixed(2)}`}</span>
                </label>
                <div className="flex justify-between text-sm font-bold border-t pt-1.5 text-rose-400">
                  <span>Grand Total:</span>
                  <span className="font-mono">{fmt(grandTotal)}</span>
                </div>
                <div className="flex justify-between pt-1 border-t text-muted-foreground">
                  <span>Paid Now:</span>
                  <span className="font-mono text-emerald-400 font-semibold">{fmt(paidAmount)}</span>
                </div>
                <div className="flex justify-between font-bold text-amber-400">
                  <span>Payable Balance Due:</span>
                  <span className="font-mono">{fmt(balanceDue)}</span>
                </div>
              </div>
            </div>
          </div>

          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setDialogOpen(false)} className="h-8 text-xs">Cancel</Button>
            <Button
              variant="outline"
              onClick={() => handleSaveVoucher(true)}
              disabled={saving || !supplierId}
              className="h-8 text-xs gap-1.5 cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5" /> Save &amp; Print PDF
            </Button>
            <Button
              onClick={() => handleSaveVoucher(false)}
              disabled={saving || !supplierId}
              className="bg-emerald-600 hover:bg-emerald-500 text-white h-8 text-xs cursor-pointer"
            >
              {saving ? "Posting..." : editingVoucherId ? "Update Purchase Voucher" : "Confirm & Post Purchase"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Tally-Style Purchase Voucher Print / Save PDF Modal */}
      <Dialog open={printModalOpen} onOpenChange={setPrintModalOpen}>
        <DialogContent className="max-w-4xl max-h-[95vh] overflow-y-auto p-4 sm:p-6 print:p-0 print:border-none">
          <DialogHeader className="print:hidden">
            <div className="flex items-center justify-between">
              <DialogTitle className="flex items-center gap-2">
                <Printer className="h-5 w-5 text-primary" />
                Purchase Voucher PDF Preview (Tally Format)
              </DialogTitle>
              <Button size="sm" disabled={loadingPrint || !printVoucher} onClick={printCurrentModalDocument} className="gap-2">
                <Printer className="h-4 w-4" /> Print / Save PDF
              </Button>
            </div>
          </DialogHeader>

          {loadingPrint || !printVoucher ? (
            <div className="py-12"><IosLoadingView text="Loading purchase voucher..." /></div>
          ) : (() => {
            const pvMeta = parseVoucherReference(printVoucher.reference);
            const pvSplit = pvMeta.taxSplit;
            const totalQty = (printVoucher.lines || []).reduce((s, l) => s + (Number(l.quantity) || 0), 0);
            return (
              <div id="printable-purchase-voucher" className="printable-document bg-white text-black p-6 rounded border font-sans text-xs space-y-3 shadow-sm print:border-none print:shadow-none print:p-2">
                <div className="text-center border-b border-black/80 pb-2">
                  <div className="text-[11px] font-bold uppercase tracking-wider">PURCHASE VOUCHER</div>
                  <h1 className="text-xl font-bold uppercase">{printVoucher.business_entity_name || "Novix Cloud ERP"}</h1>
                  <div className="text-[10px] text-gray-700">{printVoucher.business_entity_address || ""}</div>
                  {printVoucher.business_entity_gstin && (
                    <div className="text-[10px] font-mono">GSTIN: {printVoucher.business_entity_gstin}</div>
                  )}
                </div>

                <div className="grid grid-cols-2 border border-black/80 text-[11px]">
                  <div className="border-r border-black/80 divide-y divide-black/80">
                    <div className="p-2">
                      <div className="text-[9px] uppercase font-bold text-gray-600">Supplier (Bill From)</div>
                      <div className="font-bold">{printVoucher.party_entity_name || "—"}</div>
                      {printVoucher.party_entity_address && <div className="text-[10px]">{printVoucher.party_entity_address}</div>}
                      {printVoucher.party_entity_gstin && <div className="text-[10px] font-mono">GSTIN: {printVoucher.party_entity_gstin}</div>}
                    </div>
                    <div className="p-2">
                      <div className="text-[9px] uppercase font-bold text-gray-600">Ship To / Delivery Address (Consignee)</div>
                      {pvMeta.shipping && !pvMeta.shipping.sameAsBuyer ? (
                        <>
                          <div className="font-bold">{pvMeta.shipping.consigneeName || printVoucher.business_entity_name}</div>
                          <div className="text-[10px]">{pvMeta.shipping.address || "—"}</div>
                          {pvMeta.shipping.gstin && <div className="text-[10px] font-mono">GSTIN: {pvMeta.shipping.gstin}</div>}
                          {pvMeta.shipping.state && <div className="text-[10px]">State: {pvMeta.shipping.state} ({pvMeta.shipping.stateCode || ""})</div>}
                        </>
                      ) : (
                        <>
                          <div className="font-bold">{printVoucher.business_entity_name || "Same as Company"}</div>
                          <div className="text-[10px]">{printVoucher.business_entity_address || ""}</div>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="divide-y divide-black/80">
                    <div className="grid grid-cols-2 divide-x divide-black/80">
                      <div className="p-2">
                        <div className="text-[9px] uppercase text-gray-600">Voucher No.</div>
                        <div className="font-mono font-bold">{printVoucher.voucher_number}</div>
                      </div>
                      <div className="p-2">
                        <div className="text-[9px] uppercase text-gray-600">Date</div>
                        <div className="font-mono font-bold">{printVoucher.voucher_date?.split("T")[0]}</div>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 divide-x divide-black/80">
                      <div className="p-2">
                        <div className="text-[9px] uppercase text-gray-600">Supplier Inv No.</div>
                        <div className="font-mono">{pvMeta.eInvoice?.ackNo || "—"}</div>
                      </div>
                      <div className="p-2">
                        <div className="text-[9px] uppercase text-gray-600">Supplier Inv Date</div>
                        <div className="font-mono">{pvMeta.eInvoice?.ackDate || "—"}</div>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 divide-x divide-black/80">
                      <div className="p-2">
                        <div className="text-[9px] uppercase text-gray-600">Vehicle / e-Way Bill</div>
                        <div className="font-mono text-[10px]">{pvMeta.transport?.vehicleNumber || "—"} {pvMeta.transport?.ewayBillNo ? `/ ${pvMeta.transport.ewayBillNo}` : ""}</div>
                      </div>
                      <div className="p-2">
                        <div className="text-[9px] uppercase text-gray-600">Dispatched Through / LR</div>
                        <div className="text-[10px]">{pvMeta.transport?.dispatchedThrough || "Road"} {pvMeta.transport?.lrNumber ? `/ ${pvMeta.transport.lrNumber}` : ""}</div>
                      </div>
                    </div>
                    <div className="p-2">
                      <div className="text-[9px] uppercase text-gray-600">Terms of Delivery / Destination</div>
                      <div className="text-[10px]">{pvMeta.eInvoice?.termsOfDelivery || "—"} {pvMeta.transport?.destination ? `→ ${pvMeta.transport.destination}` : ""}</div>
                    </div>
                  </div>
                </div>

                <table className="w-full border border-black/80 border-collapse text-[11px]">
                  <thead>
                    <tr className="border-b border-black/80 bg-gray-100">
                      <th className="p-1.5 border-r border-black/80 w-8">#</th>
                      <th className="p-1.5 border-r border-black/80 text-left">Description of Goods</th>
                      <th className="p-1.5 border-r border-black/80 w-16 text-center">HSN</th>
                      <th className="p-1.5 border-r border-black/80 w-20 text-right">Qty</th>
                      <th className="p-1.5 border-r border-black/80 w-24 text-right">Sq.Ft / Sq.M</th>
                      <th className="p-1.5 border-r border-black/80 w-20 text-right">Rate</th>
                      <th className="p-1.5 border-r border-black/80 w-14 text-right">GST%</th>
                      <th className="p-1.5 text-right w-24">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200">
                    {(printVoucher.lines || []).map((line, idx) => {
                      const lHsn = getHsnCodeForProduct({ name: line.product_name || line.description });
                      const base = Math.max(0, Number(line.line_total) - Number(line.tax_amount || 0));
                      return (
                        <tr key={line.id}>
                          <td className="p-1.5 border-r border-black/80 text-center font-mono">{idx + 1}</td>
                          <td className="p-1.5 border-r border-black/80">
                            <div className="font-semibold uppercase">{line.description || line.product_name}</div>
                            <div className="text-[10px] text-gray-500">
                              {line.variant_size || ""} {line.variant_thickness ? `${line.variant_thickness}mm` : ""}
                            </div>
                          </td>
                          <td className="p-1.5 border-r border-black/80 text-center font-mono">{lHsn}</td>
                          <td className="p-1.5 border-r border-black/80 text-right font-mono">{line.quantity} {(line.unit || "units").toUpperCase()}</td>
                          <td className="p-1.5 border-r border-black/80 text-right font-mono">
                            {line.quantity_sqft ? `${Number(line.quantity_sqft).toFixed(2)} sqft (${sqftToSqm(Number(line.quantity_sqft)).toFixed(2)} sqm)` : "—"}
                          </td>
                          <td className="p-1.5 border-r border-black/80 text-right font-mono">{Number(line.rate).toFixed(2)}</td>
                          <td className="p-1.5 border-r border-black/80 text-right font-mono">{Number(line.tax_percent || 0)}%</td>
                          <td className="p-1.5 text-right font-mono font-semibold">{base.toFixed(2)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-black/80 font-bold bg-gray-50">
                      <td colSpan={3} className="p-1.5 text-right border-r border-black/80 uppercase">Subtotal</td>
                      <td className="p-1.5 text-right border-r border-black/80 font-mono">{totalQty}</td>
                      <td colSpan={3} className="p-1.5 border-r border-black/80"></td>
                      <td className="p-1.5 text-right font-mono">{Number(printVoucher.subtotal).toFixed(2)}</td>
                    </tr>
                    {pvSplit?.isInterState ? (
                      <tr className="border-t border-gray-200">
                        <td colSpan={7} className="p-1.5 text-right border-r border-black/80">IGST ({pvSplit.igstPercent}%)</td>
                        <td className="p-1.5 text-right font-mono">{Number(pvSplit.igstAmount).toFixed(2)}</td>
                      </tr>
                    ) : (
                      <>
                        <tr className="border-t border-gray-200">
                          <td colSpan={7} className="p-1.5 text-right border-r border-black/80">CGST ({pvSplit?.cgstPercent ?? 0}%)</td>
                          <td className="p-1.5 text-right font-mono">{Number(pvSplit?.cgstAmount ?? Number(printVoucher.tax_amount) / 2).toFixed(2)}</td>
                        </tr>
                        <tr className="border-t border-gray-200">
                          <td colSpan={7} className="p-1.5 text-right border-r border-black/80">SGST ({pvSplit?.sgstPercent ?? 0}%)</td>
                          <td className="p-1.5 text-right font-mono">{Number(pvSplit?.sgstAmount ?? Number(printVoucher.tax_amount) / 2).toFixed(2)}</td>
                        </tr>
                      </>
                    )}
                    <tr className="border-t border-black/80 bg-gray-100 font-bold text-sm">
                      <td colSpan={7} className="p-1.5 text-right border-r border-black/80 uppercase">Grand Total</td>
                      <td className="p-1.5 text-right font-mono">{fmt(Number(printVoucher.total_amount))}</td>
                    </tr>
                  </tfoot>
                </table>

                <div className="p-2 border border-black/80 text-[11px]">
                  <span className="text-gray-600">Amount Chargeable (in words): </span>
                  <strong className="uppercase">{numberToIndianWords(Number(printVoucher.total_amount))}</strong>
                </div>

                <div className="flex justify-between items-end pt-6 text-[10px]">
                  <div className="text-gray-600">
                    <div>Payment Status: <strong className="uppercase">{printVoucher.payment_status}</strong> • Paid: {fmt(Number(printVoucher.paid_amount))} • Balance Due: {fmt(Number(printVoucher.balance_due))}</div>
                    {printVoucher.narration && <div className="mt-0.5">Remarks: {printVoucher.narration}</div>}
                  </div>
                  <div className="text-right border-t border-black/60 pt-1 px-6 font-semibold">
                    for {printVoucher.business_entity_name || "Novix Cloud"} — Authorized Signatory
                  </div>
                </div>
              </div>
            );
          })()}
        </DialogContent>
      </Dialog>
    </div>
  );
}
