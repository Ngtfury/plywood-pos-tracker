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
  PlusCircle, Trash2, FileText, XCircle, Truck, MapPin, Building2, Printer, ChevronDown, ChevronUp, CheckCircle2, Pencil, AlertTriangle,
} from "lucide-react";
import type {
  Voucher, VoucherLine, BankAccount, BusinessEntity, PartyCreditWarning, VoucherTaxSplit,
  Product, ProductVariant, UnitOfMeasurement, StockBalance, StockMovement,
} from "@/lib/db/erp";
import {
  sqftToSqm, formatVoucherReference, numberToIndianWords,
  GST_STATES, getStateFromGstin, parseVoucherReference,
  getHsnCodeForProduct, getSqftPerSheet,
} from "@/lib/db/erp";
import {
  getVouchers, insertVoucher, updateVoucher, getNextVoucherNumber, cancelVoucher, deleteVoucher,
  getBankAccounts, getVoucherWithLines, getBusinessEntities, getPartyCreditWarning,
} from "@/lib/db/accounting";
import { getProducts, getProductVariants, getUnitsOfMeasurement, getStockBalances, getStockMovements } from "@/lib/db/inventory";
import { getEntities } from "@/lib/db/queries";
import { printCurrentModalDocument } from "@/lib/print";
import type { Entity } from "@/lib/db/queries";

interface SalesFormLine {
  id: string;
  product_id: string;
  variant_id: string;
  description: string;
  unit: string;
  quantity: number;
  quantity_sqft: number;
  rate: number;
  line_total: number;
}

function emptySalesLine(): SalesFormLine {
  return {
    id: `sl_${Date.now()}_${Math.random()}`,
    product_id: "",
    variant_id: "",
    description: "",
    unit: "sheets",
    quantity: 1,
    quantity_sqft: 0,
    rate: 0,
    line_total: 0,
  };
}

export type RateUnit = string;

function paymentStatusBadge(status: string) {
  if (status === "paid")
    return <Badge className="bg-emerald-500/15 text-emerald-500 border-emerald-500/20">Paid</Badge>;
  if (status === "partial")
    return <Badge className="bg-amber-500/15 text-amber-500 border-amber-500/20">Partial</Badge>;
  return <Badge className="bg-rose-500/15 text-rose-500 border-rose-500/20">Unpaid</Badge>;
}

function fmt(n: number) {
  return `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function SalesVoucher() {
  const { selectedBusinessEntityId, triggerRefresh, refreshTrigger } = useStore();

  // List state
  const [activeTab, setActiveTab] = useState<"INVOICES" | "STOCK_LOGS">("INVOICES");
  const [vouchers, setVouchers] = useState<Voucher[]>([]);
  const [saleMovements, setSaleMovements] = useState<StockMovement[]>([]);
  const [loading, setLoading] = useState(true);
  const [fromDate, setFromDate] = useState<string>("");
  const [toDate, setToDate] = useState<string>("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [deletingBulk, setDeletingBulk] = useState(false);
  const [saleTypeFilter, setSaleTypeFilter] = useState<"ALL" | "normal" | "local">("ALL");

  // Dialog state
  const [open, setOpen] = useState(false);
  const [editingVoucherId, setEditingVoucherId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saleType, setSaleType] = useState<"normal" | "local">("normal");
  const [targetEntityId, setTargetEntityId] = useState<string>("");

  // Form reference data
  const [entities, setEntities] = useState<Entity[]>([]);
  const [bankAccounts, setBankAccounts] = useState<BankAccount[]>([]);
  const [bizEntities, setBizEntities] = useState<BusinessEntity[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [variants, setVariants] = useState<ProductVariant[]>([]);
  const [units, setUnits] = useState<UnitOfMeasurement[]>([]);
  const [stockBalances, setStockBalances] = useState<StockBalance[]>([]);
  const [salesLines, setSalesLines] = useState<SalesFormLine[]>([emptySalesLine()]);

  // Form fields (Final Amount Only)
  const [bizEntityId, setBizEntityId] = useState<string>("");
  const [customerId, setCustomerId] = useState<string>("");
  const [voucherNumber, setVoucherNumber] = useState<string>("");
  const [voucherDate, setVoucherDate] = useState<string>(new Date().toISOString().split("T")[0]);
  const [paymentMethod, setPaymentMethod] = useState<string>("cash");
  const [selectedBankAccountId, setSelectedBankAccountId] = useState<string>("");
  const [finalAmount, setFinalAmount] = useState<string>("");
  const [taxPercent, setTaxPercent] = useState<string>("0");
  const [gstMode, setGstMode] = useState<"auto" | "cgst_sgst" | "igst">("auto");
  const [cgstPercentInput, setCgstPercentInput] = useState<string>("0");
  const [sgstPercentInput, setSgstPercentInput] = useState<string>("0");
  const [billDescription, setBillDescription] = useState<string>("");
  const [narration, setNarration] = useState<string>("");
  const [customReference, setCustomReference] = useState<string>("");
  const [paidAmount, setPaidAmount] = useState<number>(0);

  // Tax Split & Place of Supply
  const [placeOfSupplyCode, setPlaceOfSupplyCode] = useState<string>("32");

  // Round Off Setting
  const [autoRoundOff, setAutoRoundOff] = useState<boolean>(true);

  // Optional Transport Section
  const [showTransport, setShowTransport] = useState(false);
  const [vehicleNumber, setVehicleNumber] = useState("");
  const [destination, setDestination] = useState("");
  const [dispatchedThrough, setDispatchedThrough] = useState("Road");
  const [ewayBillNo, setEwayBillNo] = useState("");
  const [lrNumber, setLrNumber] = useState("");
  const [buyerOrderNo, setBuyerOrderNo] = useState("");
  const [buyerOrderDate, setBuyerOrderDate] = useState("");

  // Optional Shipping Address / Consignee Section
  const [showShipping, setShowShipping] = useState(false);
  const [shippingSameAsBuyer, setShippingSameAsBuyer] = useState(true);
  const [consigneeName, setConsigneeName] = useState("");
  const [shippingAddress, setShippingAddress] = useState("");
  const [shippingGstin, setShippingGstin] = useState("");
  const [shippingState, setShippingState] = useState("");
  const [shippingStateCode, setShippingStateCode] = useState("");

  // Print / View Invoice Modal
  const [printModalOpen, setPrintModalOpen] = useState(false);
  const [printVoucher, setPrintVoucher] = useState<Voucher | null>(null);
  const [loadingPrint, setLoadingPrint] = useState(false);
  const [invoiceCopyType, setInvoiceCopyType] = useState<string>("Original for Recipient");
  const [partyWarning, setPartyWarning] = useState<PartyCreditWarning | null>(null);

  // Optional e-Invoice / IndoBill metadata
  const [irnNo, setIrnNo] = useState("");
  const [ackNo, setAckNo] = useState("");
  const [ackDate, setAckDate] = useState("");
  const [termsOfDelivery, setTermsOfDelivery] = useState("EX=FACTORY");
  const [hsnCode, setHsnCode] = useState("44129990");

  // Print Entire Sales Register Modal
  const [registerPrintOpen, setRegisterPrintOpen] = useState(false);

  // ---- Load vouchers & sales stock deduction logs ----
  const loadVouchers = useCallback(async () => {
    setLoading(true);
    try {
      const [data, moves] = await Promise.all([
        getVouchers({
          businessEntityId: selectedBusinessEntityId ?? undefined,
          voucherType: "sales",
          fromDate: fromDate || undefined,
          toDate: toDate || undefined,
        }),
        getStockMovements({
          businessEntityId: selectedBusinessEntityId ?? undefined,
          movementType: "sale",
          fromDate: fromDate ? `${fromDate}T00:00:00Z` : undefined,
          toDate: toDate ? `${toDate}T23:59:59Z` : undefined,
          limit: 500,
        }),
      ]);
      setVouchers(data);
      setSaleMovements(moves);
    } finally {
      setLoading(false);
    }
  }, [selectedBusinessEntityId, fromDate, toDate, refreshTrigger]);

  useEffect(() => { loadVouchers(); }, [loadVouchers]);

  // ---- Open dialog ----
  const openDialog = async () => {
    setEditingVoucherId(null);
    setSaleType("normal");
    setTargetEntityId("");
    setIrnNo("");
    setAckNo("");
    setAckDate("");
    setTermsOfDelivery("EX=FACTORY");
    setHsnCode("44129990");
    setOpen(true);
    const targetBizId = selectedBusinessEntityId ?? "";
    setBizEntityId(targetBizId);
    setCustomerId("");
    setPaymentMethod("cash");
    setSelectedBankAccountId("");
    setFinalAmount("");
    setTaxPercent("0");
    setGstMode("auto");
    setCgstPercentInput("0");
    setSgstPercentInput("0");
    setBillDescription("");
    setNarration("");
    setCustomReference("");
    setPaidAmount(0);
    setAutoRoundOff(true);

    // Reset transport
    setShowTransport(false);
    setVehicleNumber("");
    setDestination("");
    setDispatchedThrough("Road");
    setEwayBillNo("");
    setLrNumber("");
    setBuyerOrderNo("");
    setBuyerOrderDate("");

    // Reset shipping
    setShowShipping(false);
    setShippingSameAsBuyer(true);
    setConsigneeName("");
    setShippingAddress("");
    setShippingGstin("");
    setShippingState("");
    setShippingStateCode("");

    setVoucherDate(new Date().toISOString().split("T")[0]);
    setSalesLines([emptySalesLine()]);

    // Inspect last saved invoice to generate next sequence safely without mutating DB
    const [ents, banks, bEntities, num, prods, vars, uList, sbList] = await Promise.all([
      getEntities(),
      getBankAccounts(targetBizId || undefined),
      getBusinessEntities(),
      getNextVoucherNumber("SAL", targetBizId || undefined),
      getProducts(),
      getProductVariants(),
      getUnitsOfMeasurement(),
      getStockBalances(targetBizId || undefined),
    ]);

    setEntities(ents);
    setBankAccounts(banks);
    setBizEntities(bEntities);
    setProducts(prods);
    setVariants(vars);
    setUnits(uList.filter((u) => u.is_active !== false));
    setStockBalances(sbList);

    // Derive seller state
    const currentBiz = bEntities.find((b) => b.id === targetBizId);
    const sellerSt = getStateFromGstin(currentBiz?.gstin) || { code: "32", name: "Kerala" };
    setPlaceOfSupplyCode(sellerSt.code);

    if (banks.length > 0) {
      setSelectedBankAccountId(banks[0].id);
    }
    setVoucherNumber(num);
  };

  const handleBizEntityChange = async (newId: string) => {
    setBizEntityId(newId);
    const [banks, nextNum, sbList] = await Promise.all([
      getBankAccounts(newId || undefined),
      getNextVoucherNumber("SAL", newId || undefined),
      getStockBalances(newId || undefined),
    ]);
    setBankAccounts(banks);
    setStockBalances(sbList);
    if (banks.length > 0) {
      setSelectedBankAccountId(banks[0].id);
    } else {
      setSelectedBankAccountId("");
    }
    setVoucherNumber(nextNum);

    const currentBiz = bizEntities.find((b) => b.id === newId);
    const sellerSt = getStateFromGstin(currentBiz?.gstin);
    if (sellerSt) {
      // If customer has not overridden supply place, default to seller state
      if (!customerId) setPlaceOfSupplyCode(sellerSt.code);
    }
  };

  // Current Entities
  const selectedBiz = bizEntities.find((b) => b.id === bizEntityId);
  const sellerState = useMemo(() => {
    return getStateFromGstin(selectedBiz?.gstin) || { code: "32", name: "Kerala" };
  }, [selectedBiz]);

  const selectedCustomer = entities.find((e) => e.id === customerId);

  // Handle Customer Selection -> Auto-detect Place of Supply from customer GSTIN/State
  const handleCustomerChange = (newCustId: string) => {
    setCustomerId(newCustId);
    const cust = entities.find((e) => e.id === newCustId);
    if (cust?.gstin) {
      const custState = getStateFromGstin(cust.gstin);
      if (custState) {
        setPlaceOfSupplyCode(custState.code);
        return;
      }
    }
    // If no GSTIN, default to seller state (Intra-state)
    setPlaceOfSupplyCode(sellerState.code);
  };

  // Active Place of Supply
  const placeOfSupply = useMemo(() => {
    if (!shippingSameAsBuyer) {
      if (shippingStateCode) {
        const found = GST_STATES.find((s) => s.code === shippingStateCode);
        return found || { code: shippingStateCode, name: shippingState || `State (${shippingStateCode})` };
      }
      if (shippingGstin) {
        const found = getStateFromGstin(shippingGstin);
        if (found) return found;
      }
    }
    const found = GST_STATES.find((s) => s.code === placeOfSupplyCode);
    return found || sellerState;
  }, [shippingSameAsBuyer, shippingStateCode, shippingGstin, shippingState, placeOfSupplyCode, sellerState]);

  const getStockForSalesLine = (prod?: Product | null, variantId?: string) => {
    if (!prod) return { current: 0, unit: "units", needsVariant: false };
    const pVars = variants.filter((v) => v.product_id === prod.id);
    if (pVars.length > 0 && !variantId) {
      return { current: 0, unit: prod.unit || "sheets", needsVariant: true };
    }
    const balRow = stockBalances.find(
      (sb) => sb.product_id === prod.id && (pVars.length > 0 ? sb.variant_id === variantId : !sb.variant_id)
    );
    const isVeneer = prod.category === "face_veneer" || prod.category === "other_veneer";
    const isRawOther = prod.category === "wood" || prod.category === "gum_resin" || prod.category === "other";
    if (isVeneer) return { current: Number(balRow?.qty_pieces || 0), unit: "pcs", needsVariant: false };
    if (isRawOther) return { current: Number(balRow?.qty_other || 0), unit: prod.unit || "units", needsVariant: false };
    return { current: Number(balRow?.qty_sheets || 0), unit: "sheets", needsVariant: false };
  };

  const updateSalesLine = (id: string, updates: Partial<SalesFormLine>) => {
    setSalesLines((prev) =>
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
        updated.line_total = Math.round((Number(updated.quantity) || 0) * (Number(updated.rate) || 0) * 100) / 100;
        return updated;
      })
    );
  };

  const hasStockLines = salesLines.some((l) => Boolean(l.product_id));
  const linesSubtotal = useMemo(
    () => Math.round(salesLines.reduce((s, l) => s + (l.product_id ? Number(l.line_total) || 0 : 0), 0) * 100) / 100,
    [salesLines]
  );

  // ---- Automated Tax Split & Round Off Calculation (Stock Lines OR Manual Amount) ----
  const enteredAmount = hasStockLines ? linesSubtotal : Math.max(0, parseFloat(finalAmount) || 0);
  const isInterState = gstMode === "igst" ? true : gstMode === "cgst_sgst" ? false : sellerState.code !== placeOfSupply.code;

  const avgTaxRate = isInterState
    ? Math.max(0, parseFloat(taxPercent) || 0)
    : gstMode === "cgst_sgst"
      ? Math.max(0, (parseFloat(cgstPercentInput) || 0) + (parseFloat(sgstPercentInput) || 0))
      : Math.max(0, parseFloat(taxPercent) || 0);

  const subtotal = Math.round(enteredAmount * 100) / 100;

  const taxSplit: VoucherTaxSplit = useMemo(() => {
    if (isInterState) {
      const igstAmt = Math.round(((subtotal * avgTaxRate) / 100) * 100) / 100;
      return {
        isInterState: true,
        taxPercent: avgTaxRate,
        cgstPercent: 0,
        cgstAmount: 0,
        sgstPercent: 0,
        sgstAmount: 0,
        igstPercent: avgTaxRate,
        igstAmount: igstAmt,
        sellerStateCode: sellerState.code,
        sellerStateName: sellerState.name,
        placeOfSupplyCode: placeOfSupply.code,
        placeOfSupplyName: placeOfSupply.name,
      };
    } else {
      const cgstPct =
        gstMode === "cgst_sgst"
          ? Math.max(0, parseFloat(cgstPercentInput) || 0)
          : Math.round((avgTaxRate / 2) * 100) / 100;
      const sgstPct =
        gstMode === "cgst_sgst"
          ? Math.max(0, parseFloat(sgstPercentInput) || 0)
          : Math.round((avgTaxRate / 2) * 100) / 100;
      const cgstAmt = Math.round(((subtotal * cgstPct) / 100) * 100) / 100;
      const sgstAmt = Math.round(((subtotal * sgstPct) / 100) * 100) / 100;
      return {
        isInterState: false,
        taxPercent: Math.round((cgstPct + sgstPct) * 100) / 100,
        cgstPercent: cgstPct,
        cgstAmount: cgstAmt,
        sgstPercent: sgstPct,
        sgstAmount: sgstAmt,
        igstPercent: 0,
        igstAmount: 0,
        sellerStateCode: sellerState.code,
        sellerStateName: sellerState.name,
        placeOfSupplyCode: placeOfSupply.code,
        placeOfSupplyName: placeOfSupply.name,
      };
    }
  }, [isInterState, gstMode, avgTaxRate, cgstPercentInput, sgstPercentInput, subtotal, sellerState, placeOfSupply]);

  const taxTotal = Math.round((taxSplit.cgstAmount + taxSplit.sgstAmount + taxSplit.igstAmount) * 100) / 100;

  // Automated Round Off to nearest Rupee
  const exactGrandTotal = Math.round((subtotal + taxTotal) * 100) / 100;
  const grandTotal = autoRoundOff ? Math.round(exactGrandTotal) : exactGrandTotal;
  const roundOff = Math.round((grandTotal - exactGrandTotal) * 100) / 100;

  const balanceDue = Math.max(0, Math.round((grandTotal - paidAmount) * 100) / 100);
  const paymentStatus: "paid" | "partial" | "unpaid" =
    balanceDue <= 0 ? "paid" : paidAmount > 0 ? "partial" : "unpaid";

  useEffect(() => {
    if (!open || saleType !== "normal" || !customerId) {
      setPartyWarning(null);
      return;
    }
    getPartyCreditWarning(customerId, balanceDue, editingVoucherId)
      .then(setPartyWarning)
      .catch(() => setPartyWarning(null));
  }, [open, saleType, customerId, balanceDue, editingVoucherId]);

  // ---- Save ----
  const handleSave = async (andPrint: boolean = false) => {
    if (!bizEntityId) return alert("Please select a business entity.");
    if (saleType === "normal" && !customerId) return alert("Please select a customer.");
    if (saleType === "local" && !targetEntityId && !customerId) {
      return alert("Please select the receiving own company / phase or customer.");
    }
    if (enteredAmount <= 0) return alert(hasStockLines ? "Please enter Quantity and Rate for your selected item(s)." : "Please enter a valid Final Amount greater than zero.");

    if (hasStockLines) {
      const invalidQty = salesLines.find((l) => l.product_id && (!l.quantity || l.quantity <= 0));
      if (invalidQty) {
        return alert("Please enter a quantity greater than 0 for every selected product.");
      }
      const missingVar = salesLines.find((l) => {
        if (!l.product_id) return false;
        return variants.some((v) => v.product_id === l.product_id) && !l.variant_id;
      });
      if (missingVar) {
        return alert("Please select a size / thickness variant for plywood products so stock deducts from the exact variant.");
      }
      // Check available stock cleanly before hitting DB (only for new lines or when qty increased)
      for (const l of salesLines) {
        if (!l.product_id) continue;
        const prod = products.find((p) => p.id === l.product_id);
        const st = getStockForSalesLine(prod, l.variant_id);
        if (!editingVoucherId && l.quantity > st.current + 0.0001) {
          return alert(
            `Insufficient stock for ${prod?.name || "selected item"}!\nAvailable: ${st.current.toLocaleString()} ${st.unit}, Requested: ${l.quantity.toLocaleString()} ${st.unit}.\n\nPlease reduce quantity or add stock in Purchase / Production first.`
          );
        }
      }
    }

    if (partyWarning && balanceDue > 0 && (partyWarning.hasOverdueWarning || partyWarning.exceedsCreditLimit)) {
      const proceed = window.confirm(
        `WARNING SIGNAL (${partyWarning.partyName}):\n` +
        (partyWarning.hasOverdueWarning ? `• ${partyWarning.overdueCount} unpaid bill(s) exceed ${partyWarning.creditPeriodDays} days (max ${partyWarning.maxOverdueDays} days old)\n` : "") +
        (partyWarning.exceedsCreditLimit && partyWarning.creditLimit != null ? `• Credit Limit ₹${partyWarning.creditLimit.toLocaleString("en-IN")} exceeded!\n` : "") +
        `\nDo you want to save this Sales Voucher anyway?`
      );
      if (!proceed) return;
    }

    setSaving(true);
    try {
      const activeStockLines = salesLines.filter((l) => Boolean(l.product_id));
      const voucherLines: Omit<VoucherLine, "id" | "voucher_id">[] =
        activeStockLines.length > 0
          ? activeStockLines.map((l, idx) => {
              const lineTax =
                subtotal > 0 ? Math.round(((l.line_total / subtotal) * taxTotal) * 100) / 100 : 0;
              return {
                line_no: idx + 1,
                product_id: l.product_id,
                variant_id: l.variant_id || null,
                description:
                  l.description.trim() ||
                  products.find((p) => p.id === l.product_id)?.name ||
                  billDescription.trim() ||
                  "Sales Invoice",
                unit: l.unit || null,
                quantity: Number(l.quantity) || 1,
                quantity_sqft: l.quantity_sqft > 0 ? l.quantity_sqft : null,
                rate: Number(l.rate) || 0,
                tax_percent: avgTaxRate,
                tax_amount: lineTax,
                line_total: Math.round((l.line_total + lineTax) * 100) / 100,
                debit_account_id: null,
                credit_account_id: null,
              };
            })
          : [
              {
                line_no: 1,
                product_id: null,
                variant_id: null,
                description: billDescription.trim() || narration.trim() || "Sales Invoice",
                unit: null,
                quantity: 1,
                quantity_sqft: null,
                rate: subtotal,
                tax_percent: avgTaxRate,
                tax_amount: taxTotal,
                line_total: grandTotal,
                debit_account_id: null,
                credit_account_id: null,
              },
            ];

      const targetBiz = bizEntities.find((b) => b.id === targetEntityId);
      const refString = formatVoucherReference({
        saleType,
        targetEntityId: saleType === "local" ? (targetEntityId || undefined) : undefined,
        targetEntityName: saleType === "local" ? (targetBiz?.name || undefined) : undefined,
        transport: {
          vehicleNumber: vehicleNumber.trim() || undefined,
          destination: destination.trim() || undefined,
          dispatchedThrough: dispatchedThrough.trim() || undefined,
          ewayBillNo: ewayBillNo.trim() || undefined,
          lrNumber: lrNumber.trim() || undefined,
          buyerOrderNo: buyerOrderNo.trim() || undefined,
          buyerOrderDate: buyerOrderDate || undefined,
        },
        eInvoice: {
          irn: irnNo.trim() || undefined,
          ackNo: ackNo.trim() || undefined,
          ackDate: ackDate || undefined,
          termsOfDelivery: termsOfDelivery.trim() || undefined,
          hsnCode: hsnCode.trim() || "44129990",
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
        customRef: customReference.trim() || undefined,
        roundOff: autoRoundOff ? roundOff : undefined,
        taxSplit,
      });

      const voucherPayload = {
        business_entity_id: bizEntityId,
        voucher_type: "sales" as const,
        voucher_number: voucherNumber,
        voucher_date: voucherDate,
        party_entity_id: customerId || null,
        subtotal,
        tax_amount: taxTotal,
        total_amount: grandTotal,
        paid_amount: paidAmount,
        balance_due: balanceDue,
        payment_status: paymentStatus,
        payment_method: paymentMethod,
        bank_account_id: selectedBankAccountId && selectedBankAccountId !== "none" ? selectedBankAccountId : null,
        reference: refString,
        narration: narration || null,
        source_transaction_id: null,
        status: "posted" as const,
        lines: voucherLines,
      };

      const savedId = editingVoucherId
        ? await updateVoucher(editingVoucherId, voucherPayload)
        : await insertVoucher(voucherPayload);

      setOpen(false);
      setEditingVoucherId(null);
      triggerRefresh();
      if (andPrint && savedId) {
        handleOpenPrint(savedId);
      }
    } catch (err: any) {
      alert("Error saving voucher: " + (err?.message || String(err)));
    } finally {
      setSaving(false);
    }
  };

  const handleOpenEdit = async (voucherId: string) => {
    try {
      const full = await getVoucherWithLines(voucherId);
      if (!full) {
        alert("Could not load sales voucher details.");
        return;
      }
      const [ents, banks, bEntities, prods, vars, uList, sbList] = await Promise.all([
        getEntities(),
        getBankAccounts(full.business_entity_id || undefined),
        getBusinessEntities(),
        getProducts(),
        getProductVariants(),
        getUnitsOfMeasurement(),
        getStockBalances(full.business_entity_id || undefined),
      ]);
      setEntities(ents);
      setBankAccounts(banks);
      setBizEntities(bEntities);
      setProducts(prods);
      setVariants(vars);
      setUnits(uList.filter((u) => u.is_active !== false));
      setStockBalances(sbList);

      setEditingVoucherId(full.id);
      setBizEntityId(full.business_entity_id);
      setCustomerId(full.party_entity_id || "");
      setVoucherNumber(full.voucher_number);
      setVoucherDate(full.voucher_date ? full.voucher_date.split("T")[0] : new Date().toISOString().split("T")[0]);
      setPaymentMethod(full.payment_method || "cash");
      setSelectedBankAccountId(full.bank_account_id || "");
      setNarration(full.narration || "");
      setPaidAmount(Number(full.paid_amount) || 0);

      const meta = parseVoucherReference(full.reference);
      setCustomReference(meta.customRef || "");
      setAutoRoundOff(meta.roundOff != null);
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

      setFinalAmount(String(full.subtotal ?? full.total_amount ?? 0));
      const restoredPct = full.subtotal > 0 ? Math.round((Number(full.tax_amount || 0) / Number(full.subtotal)) * 10000) / 100 : 0;
      if (meta.taxSplit) {
        if (meta.taxSplit.isInterState) {
          setGstMode("igst");
          setTaxPercent(String(meta.taxSplit.igstPercent ?? restoredPct));
          setCgstPercentInput("0");
          setSgstPercentInput("0");
        } else {
          setGstMode("cgst_sgst");
          setCgstPercentInput(String(meta.taxSplit.cgstPercent ?? restoredPct / 2));
          setSgstPercentInput(String(meta.taxSplit.sgstPercent ?? restoredPct / 2));
          setTaxPercent(String(meta.taxSplit.taxPercent ?? restoredPct));
        }
      } else {
        setGstMode("auto");
        setTaxPercent(String(restoredPct));
        setCgstPercentInput(String(restoredPct / 2));
        setSgstPercentInput(String(restoredPct / 2));
      }
      setBillDescription(full.lines?.[0]?.description || "");
      const hydratedLines: SalesFormLine[] = (full.lines || [])
        .filter((l) => Boolean(l.product_id))
        .map((l, idx) => ({
          id: l.id || `sl_${Date.now()}_${idx}`,
          product_id: l.product_id || "",
          variant_id: l.variant_id || "",
          description: l.description || "",
          unit: l.unit || "sheets",
          quantity: Number(l.quantity) || 1,
          quantity_sqft: Number(l.quantity_sqft) || 0,
          rate: Number(l.rate) || 0,
          line_total: Math.round(((Number(l.quantity) || 0) * (Number(l.rate) || 0)) * 100) / 100,
        }));
      setSalesLines(hydratedLines.length > 0 ? hydratedLines : [emptySalesLine()]);
      setOpen(true);
    } catch (err: any) {
      alert("Failed to load voucher for editing: " + (err?.message || String(err)));
    }
  };

  const handleCancel = async (id: string) => {
    if (!confirm("Cancel this voucher?")) return;
    try {
      setVouchers((prev) =>
        prev.map((v) => (v.id === id ? { ...v, status: "cancelled" } : v))
      );
      await cancelVoucher(id);
      triggerRefresh();
      await loadVouchers();
    } catch (err: any) {
      alert("Error cancelling voucher: " + (err?.message || String(err)));
      await loadVouchers();
    }
  };

  const handleDelete = async (v: Voucher) => {
    if (!confirm(`Permanently delete sales voucher ${v.voucher_number}? Stock & accounting entries will be reversed cleanly.`)) return;
    try {
      setVouchers((prev) => prev.filter((item) => item.id !== v.id));
      await deleteVoucher(v.id);
      triggerRefresh();
      await loadVouchers();
    } catch (err: any) {
      alert("Error deleting voucher: " + (err?.message || String(err)));
      await loadVouchers();
    }
  };

  const handleOpenPrint = async (voucherId: string) => {
    setLoadingPrint(true);
    setPrintModalOpen(true);
    try {
      const v = await getVoucherWithLines(voucherId);
      setPrintVoucher(v);
    } catch (err) {
      console.error("Failed to load voucher for print:", err);
      alert("Failed to load invoice details for print.");
      setPrintModalOpen(false);
    } finally {
      setLoadingPrint(false);
    }
  };

  // ---- Summary stats ----
  const totalSales = vouchers.reduce((s, v) => s + v.total_amount, 0);
  const totalPaid = vouchers.reduce((s, v) => s + v.paid_amount, 0);
  const totalOutstanding = vouchers.reduce((s, v) => s + v.balance_due, 0);

  // Print voucher tax split resolution
  const printTaxSplit: VoucherTaxSplit = useMemo(() => {
    if (printVoucher?.tax_split) return printVoucher.tax_split;
    // Fallback: deduce from entity vs consignee
    const isInter = Boolean(
      printVoucher?.shipping?.stateCode &&
      printVoucher.shipping.stateCode !== "32"
    );
    const rate = printVoucher && printVoucher.subtotal > 0
      ? Math.round((printVoucher.tax_amount / printVoucher.subtotal) * 100)
      : 18;
    const taxAmt = printVoucher?.tax_amount || 0;
    if (isInter) {
      return {
        isInterState: true,
        taxPercent: rate,
        cgstPercent: 0,
        cgstAmount: 0,
        sgstPercent: 0,
        sgstAmount: 0,
        igstPercent: rate,
        igstAmount: taxAmt,
        sellerStateCode: "32",
        sellerStateName: "Kerala",
        placeOfSupplyCode: printVoucher?.shipping?.stateCode || "23",
        placeOfSupplyName: printVoucher?.shipping?.state || "Madhya Pradesh",
      };
    } else {
      const halfRate = Math.round((rate / 2) * 10) / 10;
      const cgst = Math.round((taxAmt / 2) * 100) / 100;
      return {
        isInterState: false,
        taxPercent: rate,
        cgstPercent: halfRate,
        cgstAmount: cgst,
        sgstPercent: halfRate,
        sgstAmount: Math.round((taxAmt - cgst) * 100) / 100,
        igstPercent: 0,
        igstAmount: 0,
        sellerStateCode: "32",
        sellerStateName: "Kerala",
        placeOfSupplyCode: "32",
        placeOfSupplyName: "Kerala",
      };
    }
  }, [printVoucher]);

  const printRoundOff = useMemo(() => {
    if (printVoucher?.round_off !== undefined) return printVoucher.round_off;
    if (!printVoucher) return 0;
    const exactSum = printVoucher.subtotal + printVoucher.tax_amount;
    return Math.round((printVoucher.total_amount - exactSum) * 100) / 100;
  }, [printVoucher]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-3xl font-bold tracking-tight">Sales Vouchers</h2>
          <p className="text-muted-foreground">Create and manage GST sales invoices with automated tax splitting.</p>
        </div>
        <div className="flex items-center gap-2">
          {selectedIds.size > 0 && (
            <Button
              variant="destructive"
              size="sm"
              disabled={deletingBulk}
              onClick={async () => {
                if (!confirm(`Permanently delete ${selectedIds.size} selected sales voucher(s)?`)) return;
                setDeletingBulk(true);
                try {
                  for (const id of Array.from(selectedIds)) {
                    await deleteVoucher(id);
                  }
                  setSelectedIds(new Set());
                  triggerRefresh();
                  await loadVouchers();
                } catch (err: any) {
                  alert("Error deleting vouchers: " + (err?.message || String(err)));
                } finally {
                  setDeletingBulk(false);
                }
              }}
              className="gap-1.5 cursor-pointer"
            >
              <Trash2 className="h-4 w-4" />
              {deletingBulk ? "Deleting..." : `Delete Selected (${selectedIds.size})`}
            </Button>
          )}
          <Button
            variant="outline"
            onClick={() => setRegisterPrintOpen(true)}
            className="gap-2"
            disabled={vouchers.length === 0}
          >
            <Printer className="h-4 w-4" />
            Print Sales Register
          </Button>
          <Button onClick={openDialog} className="gap-2">
            <PlusCircle className="h-4 w-4" />
            New Sales Voucher
          </Button>
        </div>
      </div>

      {/* Segmented View Tabs (No clutter) */}
      <div className="flex flex-wrap items-center gap-2 border-b pb-2">
        <Button
          size="sm"
          variant={activeTab === "INVOICES" ? "default" : "outline"}
          onClick={() => setActiveTab("INVOICES")}
          className="h-8 text-xs font-medium cursor-pointer"
        >
          <FileText className="h-3.5 w-3.5 mr-1.5" />
          Sales Invoices ({vouchers.length})
        </Button>
        <Button
          size="sm"
          variant={activeTab === "STOCK_LOGS" ? "default" : "outline"}
          onClick={() => setActiveTab("STOCK_LOGS")}
          className="h-8 text-xs font-medium cursor-pointer"
        >
          Stock Deduction Logs ({saleMovements.length})
        </Button>
      </div>

      {/* Filters */}
      {activeTab === "STOCK_LOGS" ? (
        <VoucherStockLogPanel mode="sale" movements={saleMovements} vouchers={vouchers} />
      ) : (
      <>
      <Card>
        <CardContent className="pt-4">
          <div className="flex flex-wrap gap-3 items-end">
            <BusinessEntitySelector includeAll />
            <div className="flex flex-col gap-1">
              <Label className="text-xs">From Date</Label>
              <Input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="h-8 text-xs w-36" />
            </div>
            <div className="flex flex-col gap-1">
              <Label className="text-xs">To Date</Label>
              <Input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="h-8 text-xs w-36" />
            </div>
            {(fromDate || toDate) && (
              <Button variant="ghost" size="sm" onClick={() => { setFromDate(""); setToDate(""); }}>
                Clear
              </Button>
            )}
            <div className="flex items-center gap-1 ml-auto bg-muted/60 p-1 rounded-lg border">
              {(["ALL", "normal", "local"] as const).map((st) => (
                <Button
                  key={st}
                  type="button"
                  size="sm"
                  variant={saleTypeFilter === st ? "default" : "ghost"}
                  onClick={() => setSaleTypeFilter(st)}
                  className="h-7 text-xs cursor-pointer"
                >
                  {st === "ALL" ? "All Sales" : st === "normal" ? "Normal Sales" : "Local Sales (Own Co.)"}
                </Button>
              ))}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs text-muted-foreground">Total Sales</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-emerald-500">{fmt(totalSales)}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs text-muted-foreground">Paid</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-blue-500">{fmt(totalPaid)}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs text-muted-foreground">Outstanding</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-rose-500">{fmt(totalOutstanding)}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs text-muted-foreground">Vouchers</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{vouchers.length}</div>
          </CardContent>
        </Card>
      </div>

      {/* Table */}
      <Card className="overflow-hidden">
        <CardContent className="p-0">
          {loading ? (
            <IosLoadingView text="Loading sales vouchers..." />
          ) : vouchers.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-muted-foreground gap-2">
              <FileText className="h-10 w-10 opacity-30" />
              <p className="text-sm">No sales vouchers found.</p>
            </div>
          ) : (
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
                  <TableHead>Invoice No</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Customer (Buyer)</TableHead>
                  <TableHead>Vehicle / Transport</TableHead>
                  <TableHead className="text-right">Qty</TableHead>
                  <TableHead className="text-right">Subtotal</TableHead>
                  <TableHead className="text-right">Tax & Split</TableHead>
                  <TableHead className="text-right">Total (Rounded)</TableHead>
                  <TableHead className="text-right">Paid</TableHead>
                  <TableHead className="text-right">Balance</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="sticky right-0 z-10 bg-card/95 backdrop-blur border-l border-border/60 text-right whitespace-nowrap">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {vouchers
                  .filter((v) => {
                    const meta = parseVoucherReference(v.reference);
                    const st = meta.saleType || "normal";
                    return saleTypeFilter === "ALL" || st === saleTypeFilter;
                  })
                  .map((v) => {
                    const hasRound = v.round_off !== undefined && v.round_off !== 0;
                    const isInter = v.tax_split?.isInterState;
                    const vMeta = parseVoucherReference(v.reference);
                    const isLocal = vMeta.saleType === "local";
                    return (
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
                        <TableCell className="font-mono text-xs font-semibold">
                          <div>{v.voucher_number}</div>
                          <Badge variant="outline" className={isLocal ? "text-[9px] border-amber-500/40 text-amber-400 mt-0.5" : "text-[9px] border-emerald-500/40 text-emerald-400 mt-0.5"}>
                            {isLocal ? "LOCAL" : "NORMAL"}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs">{v.voucher_date?.split("T")[0]}</TableCell>
                        <TableCell className="text-sm">
                          <div className="font-medium">
                            {isLocal && vMeta.targetEntityName ? `${vMeta.targetEntityName} (Own Phase)` : (v.party_entity_name ?? "—")}
                          </div>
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
                              {v.transport.destination && <span className="text-[10px] text-muted-foreground">({v.transport.destination})</span>}
                            </div>
                          ) : (
                            "—"
                          )}
                        </TableCell>
                        <TableCell className="text-right text-xs font-mono">
                          {(() => {
                            const stockLineList = (v.lines || []).filter((l) => Boolean(l.product_id));
                            if (stockLineList.length === 0) return "—";
                            const qtySum = stockLineList.reduce((s, l) => s + (Number(l.quantity) || 0), 0);
                            const unitLabel = stockLineList.length > 1 ? "units" : (stockLineList[0]?.unit || "units");
                            return `${qtySum.toLocaleString()} ${unitLabel}`;
                          })()}
                        </TableCell>
                        <TableCell className="text-right text-xs font-mono">{fmt(v.subtotal)}</TableCell>
                        <TableCell className="text-right text-xs font-mono">
                          <div>{fmt(v.tax_amount)}</div>
                          <div className="text-[10px] text-muted-foreground font-sans">
                            {isInter !== undefined ? (isInter ? "IGST (Inter)" : "CGST+SGST") : "GST 18%"}
                          </div>
                        </TableCell>
                        <TableCell className="text-right font-semibold text-sm font-mono">
                          <div>{fmt(v.total_amount)}</div>
                          {hasRound && (
                            <div className="text-[10px] text-muted-foreground font-normal">
                              Rnd: {v.round_off! > 0 ? `+₹${v.round_off!.toFixed(2)}` : `-₹${Math.abs(v.round_off!).toFixed(2)}`}
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="text-right text-xs text-emerald-500 font-mono">{fmt(v.paid_amount)}</TableCell>
                        <TableCell className="text-right text-xs text-rose-500 font-mono">{fmt(v.balance_due)}</TableCell>
                        <TableCell>{paymentStatusBadge(v.payment_status)}</TableCell>
                        <TableCell className="sticky right-0 z-10 bg-card/95 backdrop-blur border-l border-border/60 text-right whitespace-nowrap">
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-7 px-2 text-xs text-blue-400 border-blue-500/30 hover:bg-blue-500/10 hover:text-blue-300 cursor-pointer"
                              title="Edit Sales Voucher"
                              onClick={() => handleOpenEdit(v.id)}
                            >
                              <Pencil className="h-3.5 w-3.5 mr-1" /> Edit
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 px-2 text-primary hover:text-primary/80"
                              title="Print / View Tax Invoice"
                              onClick={() => handleOpenPrint(v.id)}
                            >
                              <Printer className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="text-amber-500 hover:text-amber-600 h-7 px-2"
                              title="Cancel Voucher"
                              onClick={() => handleCancel(v.id)}
                            >
                              <XCircle className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="text-rose-500 hover:text-rose-600 h-7 px-2"
                              title="Delete Voucher"
                              onClick={() => handleDelete(v)}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
      </>
      )}

      {/* New Sales Voucher Dialog */}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-4xl max-h-[92vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingVoucherId ? "Edit Sales Voucher" : "New Sales Voucher"}</DialogTitle>
          </DialogHeader>

          <div className="space-y-4">
            {/* Sale Type Switcher: Normal Sales vs Local Sales */}
            <div className="grid grid-cols-2 gap-2 p-1 rounded-lg bg-muted/60 border">
              <button
                type="button"
                onClick={() => setSaleType("normal")}
                className={`py-2 px-3 rounded-md text-xs font-semibold transition-all cursor-pointer ${saleType === "normal"
                  ? "bg-emerald-600 text-white shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
                  }`}
              >
                Normal Sales (Other Party • Qty &amp; Rate)
              </button>
              <button
                type="button"
                onClick={() => setSaleType("local")}
                className={`py-2 px-3 rounded-md text-xs font-semibold transition-all cursor-pointer ${saleType === "local"
                  ? "bg-amber-600 text-white shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
                  }`}
              >
                Local Sales (Own Company / Phase)
              </button>
            </div>

            {/* Header Fields Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <Label>Business Entity <span className="text-rose-500">*</span></Label>
                <BusinessEntitySelector
                  includeAll={false}
                  onSelect={(id) => handleBizEntityChange(id ?? "")}
                  className="mt-1"
                />
              </div>

              {saleType === "local" ? (
                <div className="space-y-1">
                  <Label>Receiving Own Company / Phase <span className="text-rose-500">*</span></Label>
                  <Select value={targetEntityId} onValueChange={setTargetEntityId}>
                    <SelectTrigger className="mt-1">
                      <SelectValue placeholder="Select own company / phase" />
                    </SelectTrigger>
                    <SelectContent searchable searchPlaceholder="Search companies...">
                      {bizEntities
                        .filter((b) => b.is_active !== false)
                        .map((b) => (
                          <SelectItem key={b.id} value={b.id}>
                            {b.name} ({b.entity_type})
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                </div>
              ) : (
                <div className="space-y-1">
                  <Label>Customer (Buyer) <span className="text-rose-500">*</span></Label>
                  <Select value={customerId} onValueChange={handleCustomerChange}>
                    <SelectTrigger className="mt-1">
                      <SelectValue placeholder="Select customer" />
                    </SelectTrigger>
                    <SelectContent searchable searchPlaceholder="Search customers...">
                      {entities
                        .filter((e) => e.type?.toLowerCase().includes("customer") || e.type?.toLowerCase().includes("client"))
                        .map((e) => (
                          <SelectItem key={e.id} value={e.id}>{e.name}</SelectItem>
                        ))}
                      {entities
                        .filter((e) => !e.type?.toLowerCase().includes("customer") && !e.type?.toLowerCase().includes("client"))
                        .map((e) => (
                          <SelectItem key={e.id} value={e.id}>{e.name} ({e.type})</SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              <div className="space-y-1">
                <Label>Invoice Number</Label>
                <Input
                  value={voucherNumber}
                  onChange={(e) => setVoucherNumber(e.target.value)}
                  className="mt-1 font-mono font-semibold"
                  placeholder="e.g. SAL-2026-0001 or D74"
                />
              </div>

              <div className="space-y-1">
                <Label>Date</Label>
                <Input type="date" value={voucherDate} onChange={(e) => setVoucherDate(e.target.value)} className="mt-1" />
              </div>

              <div className="space-y-1">
                <Label>Place of Supply (State)</Label>
                <Select value={placeOfSupplyCode} onValueChange={setPlaceOfSupplyCode}>
                  <SelectTrigger className="mt-1">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="max-h-56">
                    {GST_STATES.map((st) => (
                      <SelectItem key={st.code} value={st.code}>
                        {st.code} - {st.name} {st.code === sellerState.code ? "(Home State)" : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <Label>Payment Method</Label>
                <Select value={paymentMethod} onValueChange={setPaymentMethod}>
                  <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="cash">Cash</SelectItem>
                    <SelectItem value="bank">Bank Transfer</SelectItem>
                    <SelectItem value="upi">UPI</SelectItem>
                    <SelectItem value="credit">Credit / Partial</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1 sm:col-span-3">
                <Label className="flex items-center gap-1">
                  <Building2 className="h-3.5 w-3.5 text-muted-foreground" />
                  Company Bank Account <span className="text-xs text-muted-foreground font-normal">(Optional - prints on invoice)</span>
                </Label>
                <Select value={selectedBankAccountId} onValueChange={setSelectedBankAccountId}>
                  <SelectTrigger className="mt-1">
                    <SelectValue placeholder="Select bank for invoice print" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">None / Cash Only</SelectItem>
                    {bankAccounts.map((b) => (
                      <SelectItem key={b.id} value={b.id}>
                        {b.bank_name} - {b.account_no} {b.ifsc ? `(${b.ifsc})` : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {partyWarning && (partyWarning.hasOverdueWarning || partyWarning.exceedsCreditLimit) && (
              <div className="rounded-lg border border-rose-500/50 bg-rose-500/10 p-3 text-xs text-rose-200 flex items-start gap-2.5">
                <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <p className="font-bold text-rose-300">
                    WARNING SIGNAL — {partyWarning.partyName}
                  </p>
                  {partyWarning.hasOverdueWarning && (
                    <p>
                      • 30-Day / Credit Period Alert: {partyWarning.overdueCount} unpaid bill(s) exceed {partyWarning.creditPeriodDays} days (oldest {partyWarning.maxOverdueDays} days).
                    </p>
                  )}
                  {partyWarning.exceedsCreditLimit && partyWarning.creditLimit != null && (
                    <p>
                      • Credit Limit Alert: Open ₹{partyWarning.openCreditBalance.toLocaleString("en-IN")} + Due ₹{balanceDue.toLocaleString("en-IN")} exceeds ₹{partyWarning.creditLimit.toLocaleString("en-IN")}.
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* Optional Transport Section */}
            <div className="rounded-lg border bg-card/60 overflow-hidden shadow-xs">
              <button
                type="button"
                onClick={() => setShowTransport((prev) => !prev)}
                className="w-full flex items-center justify-between p-2.5 px-3 text-xs font-semibold hover:bg-muted/50 transition-colors"
              >
                <div className="flex items-center gap-2">
                  <Truck className="h-3.5 w-3.5 text-primary" />
                  <span>Transport & Dispatch Details</span>
                  <Badge variant="outline" className="text-[10px] font-normal py-0 h-4">Optional</Badge>
                  {(vehicleNumber || ewayBillNo || destination) && (
                    <span className="text-xs text-emerald-600 font-normal">
                      • {vehicleNumber || "Vehicle"} {destination ? `→ ${destination}` : ""}
                    </span>
                  )}
                </div>
                {showTransport ? <ChevronUp className="h-4 w-4 text-muted-foreground" /> : <ChevronDown className="h-4 w-4 text-muted-foreground" />}
              </button>

              {showTransport && (
                <div className="p-3 pt-1 border-t space-y-3 bg-muted/15">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="space-y-1">
                      <Label className="text-xs">e-Way Bill No.</Label>
                      <Input
                        value={ewayBillNo}
                        onChange={(e) => setEwayBillNo(e.target.value)}
                        placeholder="e.g. 572109427355"
                        className="h-8 text-xs font-mono"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Motor Vehicle No.</Label>
                      <Input
                        value={vehicleNumber}
                        onChange={(e) => setVehicleNumber(e.target.value.toUpperCase())}
                        placeholder="e.g. TN37EB9150"
                        className="h-8 text-xs font-mono uppercase"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Destination</Label>
                      <Input
                        value={destination}
                        onChange={(e) => setDestination(e.target.value)}
                        placeholder="e.g. Bhopal"
                        className="h-8 text-xs"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                    <div className="space-y-1">
                      <Label className="text-xs">Dispatched Through</Label>
                      <Input
                        value={dispatchedThrough}
                        onChange={(e) => setDispatchedThrough(e.target.value)}
                        placeholder="e.g. Road"
                        className="h-8 text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Bill of Lading / LR-RR No.</Label>
                      <Input
                        value={lrNumber}
                        onChange={(e) => setLrNumber(e.target.value)}
                        placeholder="e.g. LR-98124"
                        className="h-8 text-xs font-mono"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Buyer Order / PO No.</Label>
                      <Input
                        value={buyerOrderNo}
                        onChange={(e) => setBuyerOrderNo(e.target.value)}
                        placeholder="e.g. PO-8902"
                        className="h-8 text-xs font-mono"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Buyer Order Date</Label>
                      <Input
                        type="date"
                        value={buyerOrderDate}
                        onChange={(e) => setBuyerOrderDate(e.target.value)}
                        className="h-8 text-xs"
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Optional Shipping Address / Consignee Section */}
            <div className="rounded-lg border bg-card/60 overflow-hidden shadow-xs">
              <button
                type="button"
                onClick={() => setShowShipping((prev) => !prev)}
                className="w-full flex items-center justify-between p-2.5 px-3 text-xs font-semibold hover:bg-muted/50 transition-colors"
              >
                <div className="flex items-center gap-2">
                  <MapPin className="h-3.5 w-3.5 text-primary" />
                  <span>Shipping Address / Consignee</span>
                  <Badge variant="outline" className="text-[10px] font-normal py-0 h-4">Optional</Badge>
                  {!shippingSameAsBuyer && consigneeName && (
                    <span className="text-xs text-amber-600 font-normal">
                      • Ship to: {consigneeName}
                    </span>
                  )}
                </div>
                {showShipping ? <ChevronUp className="h-4 w-4 text-muted-foreground" /> : <ChevronDown className="h-4 w-4 text-muted-foreground" />}
              </button>

              {showShipping && (
                <div className="p-3 pt-2 border-t space-y-3 bg-muted/15">
                  <div className="flex items-center space-x-2">
                    <input
                      type="checkbox"
                      id="shippingSameAsBuyer"
                      checked={shippingSameAsBuyer}
                      onChange={(e) => setShippingSameAsBuyer(e.target.checked)}
                      className="h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary cursor-pointer"
                    />
                    <label htmlFor="shippingSameAsBuyer" className="text-xs font-medium cursor-pointer">
                      Shipping address is the same as Buyer (Bill To)
                    </label>
                  </div>

                  {shippingSameAsBuyer ? (
                    <div className="text-xs text-muted-foreground bg-muted/40 p-2.5 rounded border">
                      {selectedCustomer ? (
                        <div>
                          <div className="font-semibold text-foreground">Consignee (Ship To): {selectedCustomer.name}</div>
                          {selectedCustomer.address && <div>{selectedCustomer.address}</div>}
                          {selectedCustomer.gstin && <div>GSTIN/UIN: <span className="font-mono">{selectedCustomer.gstin}</span></div>}
                        </div>
                      ) : (
                        <span>Select a customer above to preview shipping details.</span>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-3 pt-1">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <Label className="text-xs">Consignee Name</Label>
                          <Input
                            value={consigneeName}
                            onChange={(e) => setConsigneeName(e.target.value)}
                            placeholder="Consignee / receiving firm name"
                            className="h-8 text-xs"
                          />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-xs">Consignee GSTIN / UIN</Label>
                          <Input
                            value={shippingGstin}
                            onChange={(e) => {
                              const val = e.target.value.toUpperCase();
                              setShippingGstin(val);
                              if (val.length >= 2) {
                                const stCode = val.slice(0, 2);
                                setShippingStateCode(stCode);
                                setPlaceOfSupplyCode(stCode);
                              }
                            }}
                            placeholder="e.g. 23AENPG0415N1ZM"
                            className="h-8 text-xs font-mono uppercase"
                          />
                        </div>
                      </div>

                      <div className="space-y-1">
                        <Label className="text-xs">Shipping Address</Label>
                        <Input
                          value={shippingAddress}
                          onChange={(e) => setShippingAddress(e.target.value)}
                          placeholder="Complete physical delivery address"
                          className="h-8 text-xs"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <Label className="text-xs">State Name</Label>
                          <Input
                            value={shippingState}
                            onChange={(e) => setShippingState(e.target.value)}
                            placeholder="e.g. Madhya Pradesh"
                            className="h-8 text-xs"
                          />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-xs">State Code</Label>
                          <Input
                            value={shippingStateCode}
                            onChange={(e) => {
                              const code = e.target.value;
                              setShippingStateCode(code);
                              if (code.length === 2) setPlaceOfSupplyCode(code);
                            }}
                            placeholder="e.g. 23"
                            className="h-8 text-xs font-mono"
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Stock Items & Quantity (Auto-Reduce Stock on Save) */}
            <div className="space-y-2 rounded-md border border-emerald-500/25 bg-emerald-500/5 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
                  Items &amp; Quantity (Auto-Reduces Stock on Post)
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setSalesLines((prev) => [...prev, emptySalesLine()])}
                  className="h-7 text-xs border-emerald-500/40 text-emerald-400 hover:bg-emerald-500/10 cursor-pointer"
                >
                  <PlusCircle className="h-3.5 w-3.5 mr-1" /> Add Item
                </Button>
              </div>
              <div className="space-y-2">
                {salesLines.map((line) => {
                  const prod = products.find((p) => p.id === line.product_id);
                  const pVariants = variants.filter((v) => v.product_id === line.product_id);
                  const st = getStockForSalesLine(prod, line.variant_id);
                  const remainingAfter = Math.round((st.current - (Number(line.quantity) || 0)) * 100) / 100;
                  const insufficient = Boolean(prod && !st.needsVariant && !editingVoucherId && (Number(line.quantity) || 0) > st.current + 0.0001);
                  return (
                    <div key={line.id} className="p-2.5 rounded-lg border border-border/80 bg-background/80 grid grid-cols-12 gap-2 items-end">
                      <div className={pVariants.length > 0 ? "col-span-12 sm:col-span-3 space-y-1" : "col-span-12 sm:col-span-5 space-y-1"}>
                        <Label className="text-[10px]">Product / Brand (Optional for stock)</Label>
                        <Select
                          value={line.product_id || "__none__"}
                          onValueChange={(val) => {
                            if (val === "__none__") {
                              updateSalesLine(line.id, { product_id: "", variant_id: "", quantity_sqft: 0, rate: 0 });
                              return;
                            }
                            const pObj = products.find((p) => p.id === val);
                            if (pObj) {
                              const autoHsn = getHsnCodeForProduct({
                                category: pObj.category,
                                name: pObj.name,
                                grade: pObj.grade,
                              });
                              if (autoHsn) setHsnCode(autoHsn);
                            }
                            updateSalesLine(line.id, {
                              product_id: val,
                              variant_id: "",
                              unit: pObj?.unit || "sheets",
                              rate: Number(pObj?.selling_price) || 0,
                              description: pObj ? `${pObj.brand ? `${pObj.brand} - ` : ""}${pObj.name}` : "",
                            });
                          }}
                        >
                          <SelectTrigger className="h-8 text-xs">
                            <SelectValue placeholder="Select product to deduct stock" />
                          </SelectTrigger>
                          <SelectContent searchable searchPlaceholder="Search product / brand...">
                            <SelectItem value="__none__">— Amount Only (No Stock Deduct) —</SelectItem>
                            {products.map((p) => {
                              const pVars = variants.filter((v) => v.product_id === p.id);
                              const isVen = p.category === "face_veneer" || p.category === "other_veneer";
                              const isRaw = p.category === "wood" || p.category === "gum_resin" || p.category === "other";
                              const totalBal = stockBalances
                                .filter((sb) => sb.product_id === p.id)
                                .reduce(
                                  (sum, sb) =>
                                    sum +
                                    (isVen
                                      ? Number(sb.qty_pieces || 0)
                                      : isRaw
                                        ? Number(sb.qty_other || 0)
                                        : Number(sb.qty_sheets || 0)),
                                  0
                                );
                              const uLbl = isVen ? "pcs" : isRaw ? (p.unit || "units") : "sheets";
                              return (
                                <SelectItem key={p.id} value={p.id}>
                                  {p.brand ? `[${p.brand}] ` : ""}{p.name} ({p.category}){" — "}
                                  {totalBal > 0 ? `${totalBal.toLocaleString()} ${uLbl} in stock` : "0 in stock"}
                                  {pVars.length > 0 ? ` (${pVars.length} sizes)` : ""}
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
                              updateSalesLine(line.id, {
                                variant_id: val,
                                rate: Number(vObj?.selling_price) || line.rate,
                              });
                            }}
                          >
                            <SelectTrigger className="h-8 text-xs">
                              <SelectValue placeholder="Size / mm" />
                            </SelectTrigger>
                            <SelectContent searchable searchPlaceholder="Search size / mm...">
                              {pVariants.map((v) => {
                                const vBal = stockBalances.find(
                                  (sb) => sb.product_id === line.product_id && sb.variant_id === v.id
                                );
                                const vSheets = Number(vBal?.qty_sheets || 0);
                                return (
                                  <SelectItem key={v.id} value={v.id}>
                                    {v.size} {v.thickness ? `• ${v.thickness}mm` : ""} — {vSheets.toLocaleString()} sheets
                                  </SelectItem>
                                );
                              })}
                            </SelectContent>
                          </Select>
                        </div>
                      )}

                      <div className="col-span-4 sm:col-span-2 space-y-1">
                        <Label className="text-[10px]">Qty *</Label>
                        <Input
                          type="number"
                          min="0.01"
                          step="any"
                          value={line.quantity || ""}
                          onChange={(e) => updateSalesLine(line.id, { quantity: parseFloat(e.target.value) || 0 })}
                          disabled={!line.product_id}
                          className={`h-8 text-xs font-mono font-bold ${insufficient ? "border-rose-500 text-rose-400" : ""}`}
                        />
                      </div>

                      <div className="col-span-3 sm:col-span-1 space-y-1">
                        <Label className="text-[10px]">Unit</Label>
                        <Select
                          value={line.unit || prod?.unit || "sheets"}
                          onValueChange={(val) => updateSalesLine(line.id, { unit: val })}
                          disabled={!line.product_id}
                        >
                          <SelectTrigger className="h-8 text-xs px-1.5">
                            <SelectValue />
                          </SelectTrigger>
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

                      <div className="col-span-5 sm:col-span-2 space-y-1">
                        <Label className="text-[10px]">Rate / Unit (₹)</Label>
                        <Input
                          type="number"
                          min="0"
                          step="0.01"
                          value={line.rate || ""}
                          onChange={(e) => updateSalesLine(line.id, { rate: parseFloat(e.target.value) || 0 })}
                          disabled={!line.product_id}
                          className="h-8 text-xs font-mono font-semibold"
                        />
                      </div>

                      <div className="col-span-10 sm:col-span-1 space-y-1">
                        <Label className="text-[10px]">Amount</Label>
                        <div className="h-8 rounded border bg-muted/40 px-1.5 flex items-center justify-end font-mono font-bold text-[11px] truncate">
                          {line.product_id ? `₹${line.line_total.toLocaleString()}` : "—"}
                        </div>
                      </div>

                      <div className="col-span-2 sm:col-span-1 flex justify-end">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          disabled={salesLines.length <= 1}
                          onClick={() => setSalesLines((prev) => prev.filter((l) => l.id !== line.id))}
                          className="h-8 w-8 text-destructive hover:bg-destructive/10"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>

                      {prod && (
                        <div className="col-span-12 flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-border/50 text-[11px]">
                          <span>
                            {st.needsVariant ? (
                              <span className="text-amber-400">Select variant to check available stock</span>
                            ) : insufficient ? (
                              <span className="text-rose-400 font-semibold">
                                Insufficient stock! Available: {st.current.toLocaleString()} {st.unit} (short by {(line.quantity - st.current).toLocaleString()} {st.unit})
                              </span>
                            ) : (
                              <span className="text-muted-foreground">
                                Available: <strong className="font-mono text-foreground">{st.current.toLocaleString()} {st.unit}</strong>
                                {" → "}
                                After Sale: <strong className="font-mono text-emerald-400">{Math.max(0, remainingAfter).toLocaleString()} {st.unit}</strong>
                              </span>
                            )}
                          </span>
                          {prod.category === "plywood" && line.quantity_sqft > 0 && (
                            <span className="font-mono text-blue-400">{line.quantity_sqft.toLocaleString()} sq.ft</span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Final Amount Only Section */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 rounded-md border bg-muted/20">
              <div className="space-y-1">
                <Label className="text-xs font-semibold">
                  {hasStockLines ? "Subtotal from Items (₹)" : "Final Amount (₹) *"}
                </Label>
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="Enter final invoice amount"
                  value={hasStockLines ? String(linesSubtotal) : finalAmount}
                  readOnly={hasStockLines}
                  onChange={(e) => setFinalAmount(e.target.value)}
                  className={`h-9 text-sm font-bold font-mono ${hasStockLines ? "bg-muted/60 cursor-not-allowed" : ""}`}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">GST Option</Label>
                <Select
                  value={gstMode}
                  onValueChange={(val: "auto" | "cgst_sgst" | "igst") => {
                    setGstMode(val);
                    const totalPct = parseFloat(taxPercent) || 0;
                    if (val === "cgst_sgst") {
                      const half = Math.round((totalPct / 2) * 100) / 100;
                      setCgstPercentInput(String(half));
                      setSgstPercentInput(String(half));
                    }
                  }}
                >
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="auto">Auto (State-based)</SelectItem>
                    <SelectItem value="cgst_sgst">CGST + SGST (Intra-State)</SelectItem>
                    <SelectItem value="igst">IGST (Inter-State)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Bill Description (Optional)</Label>
                <Input
                  placeholder="e.g. Plywood / Timber supply"
                  value={billDescription}
                  onChange={(e) => setBillDescription(e.target.value)}
                  className="h-9 text-xs"
                />
              </div>
            </div>

            {/* GST, CGST & SGST Rate Controls */}
            <div className="rounded-md border border-border/70 bg-muted/15 p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold">GST / CGST / SGST Rate</span>
                <div className="flex flex-wrap items-center gap-1">
                  {[0, 5, 12, 18, 28].map((rate) => {
                    const isSelected = Math.abs(avgTaxRate - rate) < 0.01;
                    return (
                      <button
                        key={rate}
                        type="button"
                        onClick={() => {
                          setTaxPercent(String(rate));
                          const half = Math.round((rate / 2) * 100) / 100;
                          setCgstPercentInput(String(half));
                          setSgstPercentInput(String(half));
                        }}
                        className={`px-2 py-0.5 rounded text-[11px] font-mono border transition-colors cursor-pointer ${
                          isSelected
                            ? "bg-primary text-primary-foreground border-primary"
                            : "bg-background hover:bg-muted border-border text-muted-foreground"
                        }`}
                      >
                        {rate}%
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <Label className="text-[11px]">Total GST %</Label>
                  <Input
                    type="number"
                    min="0"
                    max="28"
                    step="0.5"
                    placeholder="0"
                    value={gstMode === "cgst_sgst" ? String(avgTaxRate) : taxPercent}
                    onChange={(e) => {
                      const val = e.target.value;
                      setTaxPercent(val);
                      const num = parseFloat(val) || 0;
                      const half = Math.round((num / 2) * 100) / 100;
                      setCgstPercentInput(String(half));
                      setSgstPercentInput(String(half));
                    }}
                    className="h-8 text-xs font-mono"
                  />
                </div>

                {!isInterState && (
                  <>
                    <div className="space-y-1">
                      <Label className="text-[11px]">CGST % (Central)</Label>
                      <Input
                        type="number"
                        min="0"
                        max="14"
                        step="0.25"
                        placeholder="0"
                        value={gstMode === "cgst_sgst" ? cgstPercentInput : String(taxSplit.cgstPercent)}
                        onChange={(e) => {
                          setGstMode("cgst_sgst");
                          const c = e.target.value;
                          setCgstPercentInput(c);
                          const total = Math.round(((parseFloat(c) || 0) + (parseFloat(sgstPercentInput) || 0)) * 100) / 100;
                          setTaxPercent(String(total));
                        }}
                        className="h-8 text-xs font-mono"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[11px]">SGST % (State)</Label>
                      <Input
                        type="number"
                        min="0"
                        max="14"
                        step="0.25"
                        placeholder="0"
                        value={gstMode === "cgst_sgst" ? sgstPercentInput : String(taxSplit.sgstPercent)}
                        onChange={(e) => {
                          setGstMode("cgst_sgst");
                          const s = e.target.value;
                          setSgstPercentInput(s);
                          const total = Math.round(((parseFloat(cgstPercentInput) || 0) + (parseFloat(s) || 0)) * 100) / 100;
                          setTaxPercent(String(total));
                        }}
                        className="h-8 text-xs font-mono"
                      />
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* Narration, References & Settlement Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-3">
                <div className="space-y-1">
                  <Label className="text-xs">Narration / Notes</Label>
                  <Input
                    value={narration}
                    onChange={(e) => setNarration(e.target.value)}
                    placeholder="Optional remarks or notes"
                    className="h-8 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Custom Reference</Label>
                  <Input
                    value={customReference}
                    onChange={(e) => setCustomReference(e.target.value)}
                    placeholder="e.g. Terms of delivery, project ref"
                    className="h-8 text-xs"
                  />
                </div>

                {/* Tax Breakdown Preview Box */}
                <div className="rounded-md border p-3 bg-muted/20 space-y-2 text-xs">
                  <div className="flex items-center justify-between font-semibold">
                    <span className="flex items-center gap-1.5">
                      <CheckCircle2 className="h-3.5 w-3.5 text-primary" />
                      Automated GST Tax Split
                    </span>
                    {isInterState ? (
                      <Badge className="bg-blue-500/15 text-blue-600 border-blue-500/20 text-[10px]">Inter-State (IGST)</Badge>
                    ) : (
                      <Badge className="bg-emerald-500/15 text-emerald-600 border-emerald-500/20 text-[10px]">Intra-State (CGST+SGST)</Badge>
                    )}
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    From: {sellerState.name} ({sellerState.code}) → To: {placeOfSupply.name} ({placeOfSupply.code})
                  </div>
                  <div className="space-y-1 pt-1 border-t border-border/60">
                    {isInterState ? (
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Integrated Tax (IGST {taxSplit.igstPercent}%):</span>
                        <span className="font-mono font-medium">{fmt(taxSplit.igstAmount)}</span>
                      </div>
                    ) : (
                      <>
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">Central Tax (CGST {taxSplit.cgstPercent}%):</span>
                          <span className="font-mono font-medium">{fmt(taxSplit.cgstAmount)}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">State Tax (SGST {taxSplit.sgstPercent}%):</span>
                          <span className="font-mono font-medium">{fmt(taxSplit.sgstAmount)}</span>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {/* Settlement Summary */}
              <div className="rounded-md border p-4 space-y-2 bg-muted/20">
                <div className="flex justify-between text-sm">
                  <span className="text-muted-foreground">Taxable Subtotal</span>
                  <span className="font-mono">{fmt(subtotal)}</span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-muted-foreground">Total GST Tax</span>
                  <span className="font-mono">{fmt(taxTotal)}</span>
                </div>

                {/* Automated Round Off */}
                <div className="flex justify-between text-sm items-center py-0.5 border-t border-border/40">
                  <div className="flex items-center gap-1.5">
                    <span className="text-muted-foreground">Round Off</span>
                    <label className="text-[10px] text-muted-foreground flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={autoRoundOff}
                        onChange={(e) => setAutoRoundOff(e.target.checked)}
                        className="h-3 w-3 rounded text-primary focus:ring-primary"
                      />
                      auto
                    </label>
                  </div>
                  <span className={`font-mono text-xs font-semibold ${roundOff >= 0 ? "text-emerald-600" : "text-amber-600"}`}>
                    {roundOff >= 0 ? `+${fmt(roundOff)}` : `-${fmt(Math.abs(roundOff))}`}
                  </span>
                </div>

                <div className="flex justify-between font-semibold text-base border-t pt-2">
                  <span>Grand Total</span>
                  <span className="font-mono text-emerald-600 text-lg">{fmt(grandTotal)}</span>
                </div>

                <div className="text-[11px] text-muted-foreground italic line-clamp-1 pb-1">
                  {numberToIndianWords(grandTotal)}
                </div>

                <div className="flex justify-between items-center text-sm pt-1 border-t border-border/40">
                  <span className="text-muted-foreground">Paid Amount</span>
                  <Input
                    type="number"
                    min={0}
                    value={paidAmount}
                    onChange={(e) => setPaidAmount(parseFloat(e.target.value) || 0)}
                    className="h-8 text-sm w-36 text-right font-mono"
                  />
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-muted-foreground">Balance Due</span>
                  <span className="text-rose-500 font-semibold font-mono">{fmt(balanceDue)}</span>
                </div>
                <div className="flex justify-between text-sm items-center">
                  <span className="text-muted-foreground">Payment Status</span>
                  {paymentStatusBadge(paymentStatus)}
                </div>
              </div>
            </div>
          </div>

          <DialogFooter className="mt-4 flex flex-wrap gap-2 sm:gap-0 justify-between items-center">
            <Button variant="outline" onClick={() => setOpen(false)} disabled={saving}>Cancel</Button>
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                onClick={() => handleSave(true)}
                disabled={saving}
                className="gap-1.5"
              >
                <Printer className="h-4 w-4" />
                {saving ? "Saving..." : "Save & Print Invoice"}
              </Button>
              <Button onClick={() => handleSave(false)} disabled={saving}>
                {saving ? "Saving..." : "Save Voucher"}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Tax Invoice Print / View Modal */}
      <Dialog open={printModalOpen} onOpenChange={setPrintModalOpen}>
        <DialogContent className="max-w-4xl max-h-[95vh] overflow-y-auto p-4 sm:p-6 print:p-0 print:border-none">
          <DialogHeader className="print:hidden">
            <div className="flex items-center justify-between">
              <DialogTitle className="flex items-center gap-2">
                <Printer className="h-5 w-5 text-primary" />
                GST Tax Invoice Preview (IndoBill)
              </DialogTitle>
              <div className="flex items-center gap-2">
                <Select value={invoiceCopyType} onValueChange={setInvoiceCopyType}>
                  <SelectTrigger className="h-8 w-44 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Original for Recipient">Original for Recipient</SelectItem>
                    <SelectItem value="Duplicate">Duplicate</SelectItem>
                    <SelectItem value="Triplicate">Triplicate</SelectItem>
                    <SelectItem value="Quadruplicate">Quadruplicate</SelectItem>
                  </SelectContent>
                </Select>
                <Button
                  variant="default"
                  size="sm"
                  className="gap-2"
                  onClick={printCurrentModalDocument}
                >
                  <Printer className="h-4 w-4" />
                  Print / Save PDF
                </Button>
              </div>
            </div>
          </DialogHeader>

          {loadingPrint || !printVoucher ? (
            <div className="py-12">
              <IosLoadingView text="Loading invoice..." />
            </div>
          ) : (
            <div id="printable-tax-invoice" className="printable-document bg-white text-black p-6 rounded border font-sans text-xs space-y-3 shadow-sm print:border-none print:shadow-none print:p-2">
              {(() => {
                const pvMeta = parseVoucherReference(printVoucher.reference);
                const sellerGstin = printVoucher.business_entity_gstin || "32AABFI5247A1Z1";
                const sellerPan = sellerGstin.length >= 12 ? sellerGstin.slice(2, 12) : "AABFI5247A";
                const hsn = pvMeta.eInvoice?.hsnCode || "44129990";
                return (
                  <>
                    {/* e-Invoice Header Strip (Matches IndoBill PDF) */}
                    <div className="flex items-start justify-between border-b border-black/40 pb-2 text-[10px]">
                      <div className="space-y-0.5">
                        <div><span className="font-semibold">IRN :</span> <span className="font-mono">{pvMeta.eInvoice?.irn || "—"}</span></div>
                        <div><span className="font-semibold">Ack No. :</span> <span className="font-mono">{pvMeta.eInvoice?.ackNo || "—"}</span></div>
                        <div><span className="font-semibold">Ack Date :</span> {pvMeta.eInvoice?.ackDate || printVoucher.voucher_date?.split("T")[0]}</div>
                      </div>
                      <div className="text-right space-y-1">
                        <div className="font-bold text-[11px]">e-Invoice</div>
                        <div className="w-16 h-16 border border-black/60 flex items-center justify-center text-[8px] text-gray-500 ml-auto">
                          e-Inv QR
                        </div>
                      </div>
                    </div>

                    {/* GSTIN + Copy Label + Centered Company Banner */}
                    <div className="flex items-center justify-between text-[11px]">
                      <div className="font-mono font-semibold">GSTIN : {sellerGstin}</div>
                      <div className="italic font-medium">({invoiceCopyType})</div>
                    </div>
                    <div className="text-center pb-1">
                      <h1 className="text-xl font-bold tracking-wide uppercase">{printVoucher.business_entity_name || "INDO REGAL PLY"}</h1>
                      <div className="text-[11px] text-gray-700">{printVoucher.business_entity_address || "KEEZHILLAM P.O., ERNAKULAM (DIST)-683541"}</div>
                      <div className="text-[10px] font-mono">PAN : {sellerPan} • HSN: {hsn} • Terms: {pvMeta.eInvoice?.termsOfDelivery || "EX=FACTORY"}</div>
                    </div>
                  </>
                );
              })()}

              {/* Seller, Buyer & Invoice Header Info */}
              <div className="grid grid-cols-2 border border-black/80">
                {/* Left Side: Seller, Consignee, Buyer */}
                <div className="border-r border-black/80 divide-y divide-black/80">
                  {/* Seller Header */}
                  <div className="p-2 space-y-0.5">
                    <div className="font-bold text-sm tracking-wide">{printVoucher.business_entity_name || "DELUXE PLY & BOARDS"}</div>
                    <div className="text-[11px] text-gray-700">{printVoucher.business_entity_address || "Peruvangal Padi, Asamannoor, Metala, Ernakulam, Kerala"}</div>
                    <div className="text-[11px] font-mono">GSTIN/UIN: {printVoucher.business_entity_gstin || "32AAYFD0732E1ZN"}</div>
                    <div className="text-[11px]">State Name: {printTaxSplit.sellerStateName || "Kerala"}, Code: {printTaxSplit.sellerStateCode || "32"}</div>
                  </div>

                  {/* Consignee (Ship to) */}
                  <div className="p-2 space-y-0.5 bg-gray-50/50">
                    <div className="font-semibold text-[11px] text-gray-600 uppercase">Consignee (Ship to)</div>
                    <div className="font-bold">
                      {printVoucher.shipping && !printVoucher.shipping.sameAsBuyer && printVoucher.shipping.consigneeName
                        ? printVoucher.shipping.consigneeName
                        : printVoucher.party_entity_name || "—"}
                    </div>
                    <div className="text-[11px]">
                      {printVoucher.shipping && !printVoucher.shipping.sameAsBuyer && printVoucher.shipping.address
                        ? printVoucher.shipping.address
                        : printVoucher.party_entity_address || "Buyer Destination Address"}
                    </div>
                    {printVoucher.shipping?.gstin && (
                      <div className="text-[11px] font-mono">GSTIN/UIN: {printVoucher.shipping.gstin}</div>
                    )}
                    {printVoucher.shipping?.state && (
                      <div className="text-[11px]">
                        State Name: {printVoucher.shipping.state} {printVoucher.shipping.stateCode ? `, Code : ${printVoucher.shipping.stateCode}` : ""}
                      </div>
                    )}
                  </div>

                  {/* Buyer (Bill to) */}
                  <div className="p-2 space-y-0.5">
                    <div className="font-semibold text-[11px] text-gray-600 uppercase">Buyer (Bill to)</div>
                    <div className="font-bold">{printVoucher.party_entity_name || "—"}</div>
                    <div className="text-[11px]">{printVoucher.party_entity_address || "Customer Billing Address as registered"}</div>
                    {printVoucher.party_entity_gstin && (
                      <div className="text-[11px] font-mono">GSTIN/UIN: {printVoucher.party_entity_gstin}</div>
                    )}
                    <div className="text-[11px]">State Name: {printTaxSplit.placeOfSupplyName}, Code: {printTaxSplit.placeOfSupplyCode}</div>
                  </div>
                </div>

                {/* Right Side: Dispatch, Transport & Reference Info */}
                <div className="divide-y divide-black/80">
                  <div className="grid grid-cols-2 divide-x divide-black/80">
                    <div className="p-2 space-y-0.5">
                      <div className="text-[10px] text-gray-500">Invoice No.</div>
                      <div className="font-bold font-mono text-sm">{printVoucher.voucher_number}</div>
                    </div>
                    <div className="p-2 space-y-0.5">
                      <div className="text-[10px] text-gray-500">Dated</div>
                      <div className="font-bold">{printVoucher.voucher_date?.split("T")[0]}</div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 divide-x divide-black/80">
                    <div className="p-2 space-y-0.5">
                      <div className="text-[10px] text-gray-500">e-Way Bill No.</div>
                      <div className="font-mono font-semibold">{printVoucher.transport?.ewayBillNo || "—"}</div>
                    </div>
                    <div className="p-2 space-y-0.5">
                      <div className="text-[10px] text-gray-500">Mode/Terms of Payment</div>
                      <div className="font-medium capitalize">{printVoucher.payment_method || "Cash"}</div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 divide-x divide-black/80">
                    <div className="p-2 space-y-0.5">
                      <div className="text-[10px] text-gray-500">Buyer Order No.</div>
                      <div className="font-mono">{printVoucher.transport?.buyerOrderNo || "—"}</div>
                    </div>
                    <div className="p-2 space-y-0.5">
                      <div className="text-[10px] text-gray-500">Order Dated</div>
                      <div>{printVoucher.transport?.buyerOrderDate || "—"}</div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 divide-x divide-black/80">
                    <div className="p-2 space-y-0.5">
                      <div className="text-[10px] text-gray-500">Dispatched through</div>
                      <div className="font-semibold uppercase">{printVoucher.transport?.dispatchedThrough || "ROAD"}</div>
                    </div>
                    <div className="p-2 space-y-0.5">
                      <div className="text-[10px] text-gray-500">Destination</div>
                      <div className="font-semibold uppercase">{printVoucher.transport?.destination || "—"}</div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 divide-x divide-black/80">
                    <div className="p-2 space-y-0.5">
                      <div className="text-[10px] text-gray-500">Bill of Lading / LR-RR No.</div>
                      <div className="font-mono">{printVoucher.transport?.lrNumber || "—"}</div>
                    </div>
                    <div className="p-2 space-y-0.5">
                      <div className="text-[10px] text-gray-500">Motor Vehicle No.</div>
                      <div className="font-mono font-bold uppercase">{printVoucher.transport?.vehicleNumber || "—"}</div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Items Table */}
              <div className="border border-black/80">
                <table className="w-full text-[11px] border-collapse">
                  <thead>
                    <tr className="border-b border-black/80 bg-gray-50">
                      <th className="p-1.5 border-r border-black/80 w-8 text-center">SI</th>
                      <th className="p-1.5 border-r border-black/80 text-left">Description of Goods</th>
                      <th className="p-1.5 border-r border-black/80 w-16 text-center">HSN/SAC</th>
                      <th className="p-1.5 border-r border-black/80 w-20 text-right">Alt. Qty</th>
                      <th className="p-1.5 border-r border-black/80 w-24 text-right">Quantity</th>
                      <th className="p-1.5 border-r border-black/80 w-20 text-right">Rate</th>
                      <th className="p-1.5 border-r border-black/80 w-16 text-center">per</th>
                      <th className="p-1.5 text-right w-24">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200">
                    {(printVoucher.lines || []).map((line, idx) => {
                      const rawUnit = (line.unit || "").toUpperCase();
                      const unitLabel = line.unit === "sqm" ? "SQM" : line.unit === "sqft" ? "SQFT" : rawUnit || "NOS";
                      const sqmQty = line.quantity_sqft ? sqftToSqm(line.quantity_sqft) : 0;
                      const lineHsn = getHsnCodeForProduct({
                        name: line.product_name || line.description,
                      });
                      return (
                        <tr key={line.id}>
                          <td className="p-1.5 border-r border-black/80 text-center font-mono">{idx + 1}</td>
                          <td className="p-1.5 border-r border-black/80">
                            <div className="font-semibold uppercase">{line.description || line.product_name}</div>
                            <div className="text-[10px] text-gray-500">
                              {line.variant_size ? `${line.variant_size}` : ""} {line.variant_thickness ? `${line.variant_thickness}mm` : ""}
                            </div>
                          </td>
                          <td className="p-1.5 border-r border-black/80 text-center font-mono">{lineHsn}</td>
                          <td className="p-1.5 border-r border-black/80 text-right font-mono">{line.quantity} {rawUnit || "NOS"}</td>
                          <td className="p-1.5 border-r border-black/80 text-right font-mono">
                            {line.unit === "sqm" ? `${sqmQty.toFixed(4)} SQM` : line.quantity_sqft ? `${line.quantity_sqft.toFixed(2)} SQFT` : `${line.quantity} ${rawUnit || "NOS"}`}
                          </td>
                          <td className="p-1.5 border-r border-black/80 text-right font-mono">{line.rate.toFixed(2)}</td>
                          <td className="p-1.5 border-r border-black/80 text-center font-semibold">{unitLabel}</td>
                          <td className="p-1.5 text-right font-mono font-semibold">{(line.line_total - line.tax_amount).toFixed(2)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    {/* Subtotal */}
                    <tr className="border-t border-black/80 font-bold bg-gray-50">
                      <td colSpan={3} className="p-1.5 text-right border-r border-black/80 uppercase">Subtotal</td>
                      <td className="p-1.5 text-right border-r border-black/80 font-mono">
                        {(printVoucher.lines || []).reduce((s, l) => s + (Number(l.quantity) || 0), 0)}{" "}
                        {(printVoucher.lines || []).length === 1 && printVoucher.lines?.[0]?.unit
                          ? printVoucher.lines[0].unit.toUpperCase()
                          : "UNITS"}
                      </td>
                      <td colSpan={3} className="p-1.5 border-r border-black/80"></td>
                      <td className="p-1.5 text-right font-mono">{printVoucher.subtotal.toFixed(2)}</td>
                    </tr>

                    {/* Tax Split breakdown (matches D74-1.pdf) */}
                    {printTaxSplit.isInterState ? (
                      <tr className="border-t border-gray-200">
                        <td colSpan={7} className="p-1.5 text-right border-r border-black/80 font-medium">
                          IGST ({printTaxSplit.igstPercent}%)
                        </td>
                        <td className="p-1.5 text-right font-mono font-medium">{printTaxSplit.igstAmount.toFixed(2)}</td>
                      </tr>
                    ) : (
                      <>
                        <tr className="border-t border-gray-200">
                          <td colSpan={7} className="p-1.5 text-right border-r border-black/80 font-medium">
                            CGST ({printTaxSplit.cgstPercent}%)
                          </td>
                          <td className="p-1.5 text-right font-mono font-medium">{printTaxSplit.cgstAmount.toFixed(2)}</td>
                        </tr>
                        <tr className="border-t border-gray-200">
                          <td colSpan={7} className="p-1.5 text-right border-r border-black/80 font-medium">
                            SGST ({printTaxSplit.sgstPercent}%)
                          </td>
                          <td className="p-1.5 text-right font-mono font-medium">{printTaxSplit.sgstAmount.toFixed(2)}</td>
                        </tr>
                      </>
                    )}

                    {/* Round Off (matches D74-1.pdf: ROUND OFF 0.35) */}
                    {printRoundOff !== 0 && (
                      <tr className="border-t border-gray-200">
                        <td colSpan={7} className="p-1.5 text-right border-r border-black/80 font-medium">
                          ROUND OFF
                        </td>
                        <td className="p-1.5 text-right font-mono font-medium">
                          {printRoundOff > 0 ? `+${printRoundOff.toFixed(2)}` : printRoundOff.toFixed(2)}
                        </td>
                      </tr>
                    )}

                    {/* Total Grand */}
                    <tr className="border-t border-black/80 font-bold text-xs bg-gray-100">
                      <td colSpan={7} className="p-2 text-right border-r border-black/80 uppercase tracking-wide">Total</td>
                      <td className="p-2 text-right font-mono text-sm">{printVoucher.total_amount.toFixed(2)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              {/* Amount Chargeable in Words */}
              <div className="border border-black/80 p-2 space-y-0.5">
                <div className="text-[10px] text-gray-500 uppercase">Amount Chargeable (in words)</div>
                <div className="font-bold text-[11px] tracking-wide">{numberToIndianWords(printVoucher.total_amount)}</div>
              </div>

              {/* HSN/SAC Tax Breakdown Table (Exact match to D74-1.pdf bottom table) */}
              <div className="border border-black/80">
                <table className="w-full text-[11px] border-collapse">
                  <thead>
                    <tr className="border-b border-black/80 bg-gray-50 text-center">
                      <th rowSpan={2} className="p-1.5 border-r border-black/80">HSN/SAC</th>
                      <th rowSpan={2} className="p-1.5 border-r border-black/80 text-right">Taxable Value</th>
                      {printTaxSplit.isInterState ? (
                        <th colSpan={2} className="p-1 border-r border-black/80">Integrated Tax</th>
                      ) : (
                        <>
                          <th colSpan={2} className="p-1 border-r border-black/80">Central Tax</th>
                          <th colSpan={2} className="p-1 border-r border-black/80">State Tax</th>
                        </>
                      )}
                      <th rowSpan={2} className="p-1.5 text-right">Total Tax Amount</th>
                    </tr>
                    <tr className="border-b border-black/80 bg-gray-50 text-[10px]">
                      {printTaxSplit.isInterState ? (
                        <>
                          <th className="p-1 border-r border-black/80 w-16">Rate</th>
                          <th className="p-1 border-r border-black/80 w-24 text-right">Amount</th>
                        </>
                      ) : (
                        <>
                          <th className="p-1 border-r border-black/80 w-14">Rate</th>
                          <th className="p-1 border-r border-black/80 w-20 text-right">Amount</th>
                          <th className="p-1 border-r border-black/80 w-14">Rate</th>
                          <th className="p-1 border-r border-black/80 w-20 text-right">Amount</th>
                        </>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {(() => {
                      const hsnGroups = new Map<string, { taxable: number; tax: number; rate: number }>();
                      for (const line of printVoucher.lines || []) {
                        const code = getHsnCodeForProduct({
                          name: line.product_name || line.description,
                        });
                        const taxable = Math.max(0, Number(line.line_total || 0) - Number(line.tax_amount || 0));
                        const tax = Number(line.tax_amount || 0);
                        const existing = hsnGroups.get(code) || { taxable: 0, tax: 0, rate: Number(line.tax_percent || 18) };
                        hsnGroups.set(code, {
                          taxable: existing.taxable + taxable,
                          tax: existing.tax + tax,
                          rate: Number(line.tax_percent || existing.rate),
                        });
                      }
                      const rows = Array.from(hsnGroups.entries());
                      if (rows.length === 0) {
                        rows.push(["44129990", { taxable: printVoucher.subtotal, tax: printVoucher.tax_amount, rate: printTaxSplit.taxPercent }]);
                      }
                      return rows.map(([code, grp]) => {
                        const halfRate = Math.round((grp.rate / 2) * 10) / 10;
                        const cgst = Math.round((grp.tax / 2) * 100) / 100;
                        const sgst = Math.round((grp.tax - cgst) * 100) / 100;
                        return (
                          <tr key={code}>
                            <td className="p-1.5 border-r border-black/80 text-center font-mono">{code}</td>
                            <td className="p-1.5 border-r border-black/80 text-right font-mono">{grp.taxable.toFixed(2)}</td>
                            {printTaxSplit.isInterState ? (
                              <>
                                <td className="p-1.5 border-r border-black/80 text-center font-mono">{grp.rate}%</td>
                                <td className="p-1.5 border-r border-black/80 text-right font-mono">{grp.tax.toFixed(2)}</td>
                              </>
                            ) : (
                              <>
                                <td className="p-1.5 border-r border-black/80 text-center font-mono">{halfRate}%</td>
                                <td className="p-1.5 border-r border-black/80 text-right font-mono">{cgst.toFixed(2)}</td>
                                <td className="p-1.5 border-r border-black/80 text-center font-mono">{halfRate}%</td>
                                <td className="p-1.5 border-r border-black/80 text-right font-mono">{sgst.toFixed(2)}</td>
                              </>
                            )}
                            <td className="p-1.5 text-right font-mono font-bold">{grp.tax.toFixed(2)}</td>
                          </tr>
                        );
                      });
                    })()}
                    <tr className="border-t border-black/80 bg-gray-50 font-bold">
                      <td className="p-1.5 border-r border-black/80 text-center uppercase">Total</td>
                      <td className="p-1.5 border-r border-black/80 text-right font-mono">{printVoucher.subtotal.toFixed(2)}</td>
                      {printTaxSplit.isInterState ? (
                        <>
                          <td className="p-1.5 border-r border-black/80 text-center"></td>
                          <td className="p-1.5 border-r border-black/80 text-right font-mono">{printTaxSplit.igstAmount.toFixed(2)}</td>
                        </>
                      ) : (
                        <>
                          <td className="p-1.5 border-r border-black/80 text-center"></td>
                          <td className="p-1.5 border-r border-black/80 text-right font-mono">{printTaxSplit.cgstAmount.toFixed(2)}</td>
                          <td className="p-1.5 border-r border-black/80 text-center"></td>
                          <td className="p-1.5 border-r border-black/80 text-right font-mono">{printTaxSplit.sgstAmount.toFixed(2)}</td>
                        </>
                      )}
                      <td className="p-1.5 text-right font-mono font-bold">{printVoucher.tax_amount.toFixed(2)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {/* Tax Amount in Words (Exact match to D74-1.pdf) */}
              <div className="border border-black/80 p-2 space-y-0.5">
                <div className="text-[10px] text-gray-500 uppercase">Tax Amount (in words)</div>
                <div className="font-bold text-[11px] tracking-wide">{numberToIndianWords(printVoucher.tax_amount)}</div>
              </div>

              {/* Bank Details & Signature Section */}
              <div className="grid grid-cols-2 border border-black/80 divide-x divide-black/80">
                <div className="p-3 space-y-1">
                  <div className="font-bold text-[11px] uppercase tracking-wide">Company's Bank Details</div>
                  <div className="text-[11px]">A/c Holder's Name: <span className="font-semibold">{printVoucher.business_entity_name || "DELUXE PLY & BOARDS"}</span></div>
                  <div className="text-[11px]">Bank Name: <span className="font-semibold">{printVoucher.bank_name || "INDIAN OVERSEAS BANK"}</span></div>
                  <div className="text-[11px]">A/c No.: <span className="font-mono font-semibold">{printVoucher.account_no || "006902000001966"}</span></div>
                  <div className="text-[11px]">Branch & IFS Code: <span className="font-mono font-semibold">{printVoucher.bank_branch || "PERUMBAVOOR"} & {printVoucher.bank_ifsc || "IOBA0000069"}</span></div>
                </div>

                <div className="p-3 flex flex-col justify-between text-right">
                  <div className="text-[11px] font-semibold">for {printVoucher.business_entity_name || "DELUXE PLY & BOARDS"}</div>
                  <div className="pt-10">
                    <div className="border-t border-black/40 inline-block pt-1 text-[10px] text-gray-600">Authorised Signatory</div>
                  </div>
                </div>
              </div>

              {/* Footer Note */}
              <div className="text-center text-[10px] text-gray-500 italic pt-1">
                SUBJECT TO LOCAL JURISDICTION • This is a Computer Generated Invoice
              </div>
            </div>
          )}

          <DialogFooter className="mt-4 print:hidden">
            <Button variant="outline" onClick={() => setPrintModalOpen(false)}>Close</Button>
            <Button onClick={() => window.print()} className="gap-2">
              <Printer className="h-4 w-4" />
              Print Invoice
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Sales Voucher Register (All Vouchers) Print Modal */}
      <Dialog open={registerPrintOpen} onOpenChange={setRegisterPrintOpen}>
        <DialogContent className="max-w-5xl max-h-[95vh] overflow-y-auto p-4 sm:p-6 print:p-0 print:border-none">
          <DialogHeader className="print:hidden">
            <div className="flex items-center justify-between">
              <DialogTitle className="flex items-center gap-2">
                <Printer className="h-5 w-5 text-primary" />
                Sales Vouchers Register Preview
              </DialogTitle>
              <Button
                variant="default"
                size="sm"
                className="gap-2"
                onClick={printCurrentModalDocument}
              >
                <Printer className="h-4 w-4" />
                Print Register / Save PDF
              </Button>
            </div>
          </DialogHeader>

          <div id="printable-sales-register" className="printable-document bg-white text-black p-6 rounded border font-sans text-xs space-y-4 shadow-sm print:border-none print:shadow-none print:p-2">
            {/* Report Header */}
            <div className="text-center border-b pb-3 space-y-1">
              <h1 className="text-base font-bold tracking-wider uppercase">
                {selectedBiz?.name || "DELUXE PLY & BOARDS"}
              </h1>
              <div className="text-xs text-gray-600 font-semibold uppercase tracking-wider">
                Sales Voucher Register Report
              </div>
              <div className="text-[11px] text-gray-500 flex justify-center gap-4">
                <span>Period: {fromDate || "Beginning"} to {toDate || "Present"}</span>
                <span>•</span>
                <span>Generated: {new Date().toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}</span>
              </div>
            </div>

            {/* Summary KPI Strip */}
            <div className="grid grid-cols-4 border border-black/80 divide-x divide-black/80 text-center py-2 bg-gray-50">
              <div>
                <div className="text-[10px] text-gray-500 uppercase">Total Sales</div>
                <div className="font-bold text-sm font-mono">{fmt(totalSales)}</div>
              </div>
              <div>
                <div className="text-[10px] text-gray-500 uppercase">Total Paid / Received</div>
                <div className="font-bold text-sm font-mono text-emerald-700">{fmt(totalPaid)}</div>
              </div>
              <div>
                <div className="text-[10px] text-gray-500 uppercase">Total Outstanding</div>
                <div className="font-bold text-sm font-mono text-rose-700">{fmt(totalOutstanding)}</div>
              </div>
              <div>
                <div className="text-[10px] text-gray-500 uppercase">Total Vouchers</div>
                <div className="font-bold text-sm">{vouchers.length}</div>
              </div>
            </div>

            {/* Detailed Register Table */}
            <div className="border border-black/80">
              <table className="w-full text-[10px] border-collapse">
                <thead>
                  <tr className="border-b border-black/80 bg-gray-100 font-bold">
                    <th className="p-1 border-r border-black/80 w-6 text-center">#</th>
                    <th className="p-1 border-r border-black/80 w-24 text-left">Invoice No</th>
                    <th className="p-1 border-r border-black/80 w-16 text-center">Date</th>
                    <th className="p-1 border-r border-black/80 text-left">Customer (Buyer)</th>
                    <th className="p-1 border-r border-black/80 w-24 text-left">Vehicle / Route</th>
                    <th className="p-1 border-r border-black/80 w-20 text-right">Subtotal</th>
                    <th className="p-1 border-r border-black/80 w-16 text-right">Tax (GST)</th>
                    <th className="p-1 border-r border-black/80 w-14 text-right">Round Off</th>
                    <th className="p-1 border-r border-black/80 w-20 text-right">Total</th>
                    <th className="p-1 border-r border-black/80 w-16 text-right">Paid</th>
                    <th className="p-1 border-r border-black/80 w-16 text-right">Balance</th>
                    <th className="p-1 text-center w-14">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200">
                  {vouchers.map((v, i) => (
                    <tr key={v.id}>
                      <td className="p-1 border-r border-black/80 text-center font-mono">{i + 1}</td>
                      <td className="p-1 border-r border-black/80 font-mono font-semibold">{v.voucher_number}</td>
                      <td className="p-1 border-r border-black/80 text-center font-mono">{v.voucher_date?.split("T")[0]}</td>
                      <td className="p-1 border-r border-black/80 font-medium">{v.party_entity_name || "—"}</td>
                      <td className="p-1 border-r border-black/80 text-[9px] font-mono">
                        {v.transport?.vehicleNumber ? `${v.transport.vehicleNumber}${v.transport.destination ? ` → ${v.transport.destination}` : ""}` : "—"}
                      </td>
                      <td className="p-1 border-r border-black/80 text-right font-mono">{fmt(v.subtotal)}</td>
                      <td className="p-1 border-r border-black/80 text-right font-mono">{fmt(v.tax_amount)}</td>
                      <td className="p-1 border-r border-black/80 text-right font-mono">
                        {v.round_off ? (v.round_off > 0 ? `+${v.round_off.toFixed(2)}` : v.round_off.toFixed(2)) : "0.00"}
                      </td>
                      <td className="p-1 border-r border-black/80 text-right font-mono font-semibold">{fmt(v.total_amount)}</td>
                      <td className="p-1 border-r border-black/80 text-right font-mono text-emerald-700">{fmt(v.paid_amount)}</td>
                      <td className="p-1 border-r border-black/80 text-right font-mono text-rose-700">{fmt(v.balance_due)}</td>
                      <td className="p-1 text-center uppercase text-[9px] font-semibold">{v.payment_status}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t border-black/80 font-bold bg-gray-100 font-mono">
                    <td colSpan={5} className="p-1.5 text-right border-r border-black/80 uppercase font-sans">Total</td>
                    <td className="p-1 text-right border-r border-black/80">{fmt(vouchers.reduce((s, v) => s + v.subtotal, 0))}</td>
                    <td className="p-1 text-right border-r border-black/80">{fmt(vouchers.reduce((s, v) => s + v.tax_amount, 0))}</td>
                    <td className="p-1 text-right border-r border-black/80">
                      {fmt(vouchers.reduce((s, v) => s + (v.round_off || 0), 0))}
                    </td>
                    <td className="p-1 text-right border-r border-black/80">{fmt(totalSales)}</td>
                    <td className="p-1 text-right border-r border-black/80 text-emerald-700">{fmt(totalPaid)}</td>
                    <td className="p-1 text-right border-r border-black/80 text-rose-700">{fmt(totalOutstanding)}</td>
                    <td className="p-1 text-center font-sans">{vouchers.length}</td>
                  </tr>
                </tfoot>
              </table>
            </div>

            <div className="flex justify-between items-end pt-8 text-[10px] text-gray-500">
              <div>This is a computer-generated sales voucher register report.</div>
              <div className="border-t border-black/40 pt-1 text-right px-6 font-medium text-black">
                Authorized Signatory
              </div>
            </div>
          </div>

          <DialogFooter className="mt-4 print:hidden">
            <Button variant="outline" onClick={() => setRegisterPrintOpen(false)}>Close</Button>
            <Button onClick={printCurrentModalDocument} className="gap-2">
              <Printer className="h-4 w-4" />
              Print Register
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
