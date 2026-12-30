import { SalesInvoice } from "./SalesInvoice";
import { localDay, dayBoundary } from "@/lib/dates";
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
  Voucher, VoucherEInvoiceInfo, VoucherLine, BankAccount, BusinessEntity, PartyCreditWarning, VoucherTaxSplit,
  Product, ProductVariant, UnitOfMeasurement, StockBalance, StockMovement,
} from "@/lib/db/erp";
import {
  formatVoucherReference, numberToIndianWords,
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
  hsn?: string;
  spec?: string;
  altSqm?: string;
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
  const [voucherDate, setVoucherDate] = useState<string>(localDay());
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

  // Optional e-Invoice metadata
  const [invoiceDetails, setInvoiceDetails] = useState<VoucherEInvoiceInfo>({});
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
          fromDate: dayBoundary(fromDate),
          toDate: dayBoundary(toDate,true),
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
    setInvoiceDetails({});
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

    setVoucherDate(localDay());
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
    setSelectedBankAccountId("");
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
        if (updates.variant_id !== undefined || updates.quantity !== undefined) updated.altSqm = "";
        if (prod?.category === "plywood" && variant?.size) {
          const sqftPerSheet = variant.sqft_per_sheet || getSqftPerSheet(variant.size);
          updated.quantity_sqft = Math.round((updated.quantity || 0) * sqftPerSheet * 100) / 100;
        } else {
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
    if (paidAmount > 0 && ["bank","upi","cheque"].includes(paymentMethod) && (!selectedBankAccountId || selectedBankAccountId==="none")) return alert("Select the receiving bank account.");
    if (!bizEntityId) return alert("Please select a business entity.");
    if (saleType === "normal" && !customerId) return alert("Please select a customer.");
    if (saleType === "local" && !targetEntityId && !customerId) {
      return alert("Please select the receiving own company / phase or customer.");
    }
    if (salesLines.some(l => l.product_id && l.altSqm && !(Number(l.altSqm) >= 0))) return alert("Enter a valid alternate quantity in square metres.");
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
      const requested = new Map<string,number>();
      for (const l of salesLines) {
        if (!l.product_id) continue;
        const prod = products.find((p) => p.id === l.product_id);
        const st = getStockForSalesLine(prod, l.variant_id);
        const key = l.product_id+":"+l.variant_id;
        const qty = (requested.get(key) ?? 0) + Number(l.quantity);
        requested.set(key, qty);
        if (qty > st.current + 0.0001) {
          return alert(
            `Insufficient stock for ${prod?.name || "selected item"}!\nAvailable: ${st.current.toLocaleString()} ${st.unit}, Requested: ${qty.toLocaleString()} ${st.unit}.\n\nPlease reduce quantity or add stock in Purchase / Production first.`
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
      let taxableSoFar = 0, allocatedTax = 0;
      const voucherLines: Omit<VoucherLine, "id" | "voucher_id">[] =
        activeStockLines.length > 0
          ? activeStockLines.map((l, idx) => {
              taxableSoFar += l.line_total;
              const taxThroughLine = Math.round(taxableSoFar / subtotal * taxTotal * 100);
              const lineTax = (taxThroughLine - allocatedTax) / 100;
              allocatedTax = taxThroughLine;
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
                line_total: exactGrandTotal,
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
          ...invoiceDetails,
          items: activeStockLines.map(({ hsn, altSqm, spec }) => ({ hsn, altSqm, spec })),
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
        voucher_date: voucherDate+"T12:00:00Z",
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
      // Reposting first reverses the original sale, so include its quantities in available stock.
      setStockBalances(sbList.map(b=>{
        const restored = full.lines?.filter(l=>l.product_id===b.product_id && (l.variant_id||null)===(b.variant_id||null)).reduce((sum,l)=>sum+Number(l.quantity),0) || 0;
        const field = b.product_category==="plywood"?"qty_sheets":b.product_category?.includes("veneer")?"qty_pieces":"qty_other";
        return {...b,[field]:Number(b[field])+restored};
      }));

      setEditingVoucherId(full.id);
      setBizEntityId(full.business_entity_id);
      setCustomerId(full.party_entity_id || "");
      setVoucherNumber(full.voucher_number);
      setVoucherDate(full.voucher_date ? full.voucher_date.split("T")[0] : localDay());
      setPaymentMethod(full.payment_method || "cash");
      setSelectedBankAccountId(full.bank_account_id || "");
      setNarration(full.narration || "");
      setPaidAmount(Number(full.upfront_amount ?? full.paid_amount) || 0);

      const meta = parseVoucherReference(full.reference);
      setSaleType(meta.saleType ?? "normal");
      setTargetEntityId(meta.targetEntityId ?? "");
      setInvoiceDetails(meta.eInvoice ?? {});
      setIrnNo(meta.eInvoice?.irn ?? "");
      setAckNo(meta.eInvoice?.ackNo ?? "");
      setAckDate(meta.eInvoice?.ackDate ?? "");
      setTermsOfDelivery(meta.eInvoice?.termsOfDelivery ?? "EX=FACTORY");
      setHsnCode(meta.eInvoice?.hsnCode ?? "44129990");
      setPlaceOfSupplyCode(meta.taxSplit?.placeOfSupplyCode ?? "32");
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
          hsn: meta.eInvoice?.items?.[l.line_no - 1]?.hsn,
          spec: meta.eInvoice?.items?.[l.line_no - 1]?.spec,
          altSqm: meta.eInvoice?.items?.[l.line_no - 1]?.altSqm,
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
    setPrintVoucher(null);
    setLoadingPrint(true);
    setPrintModalOpen(true);
    try {
      const v = await getVoucherWithLines(voucherId);
      if (!v) throw new Error("Voucher unavailable");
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
    const seller=getStateFromGstin(printVoucher?.business_entity_gstin);
    const destination=getStateFromGstin(printVoucher?.shipping?.stateCode || printVoucher?.party_entity_gstin);
    const isInter=Boolean(seller && destination && seller.code!==destination.code);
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
        sellerStateCode: seller?.code || "—",
        sellerStateName: seller?.name || "—",
        placeOfSupplyCode: destination?.code || "—",
        placeOfSupplyName: printVoucher?.shipping?.state || destination?.name || "—",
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
        sellerStateCode: seller?.code || "—",
        sellerStateName: seller?.name || "—",
        placeOfSupplyCode: destination?.code || seller?.code || "—",
        placeOfSupplyName: destination?.name || seller?.name || "—",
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

            <details className="rounded-lg border p-3">
              <summary className="cursor-pointer text-sm font-medium">Invoice details, e-Invoice QR and bank information</summary>
              <div className="mt-3 grid gap-3 sm:grid-cols-3 text-xs">
                <label className="sm:col-span-3">IRN<Input value={irnNo} onChange={e=>setIrnNo(e.target.value)} /></label>
                <label>Ack No.<Input value={ackNo} onChange={e=>setAckNo(e.target.value)} /></label>
                <label>Ack Date<Input type="date" value={ackDate} onChange={e=>setAckDate(e.target.value)} /></label>
                <label>Terms of Delivery<Input value={termsOfDelivery} onChange={e=>setTermsOfDelivery(e.target.value)} /></label>
                <label>Default HSN/SAC<Input value={hsnCode} onChange={e=>setHsnCode(e.target.value)} /></label>
                <label>Reverse Charge
                  <select className="block w-full h-9 rounded border bg-background" value={invoiceDetails.reverseCharge || "N"}
                    onChange={e=>setInvoiceDetails({...invoiceDetails,reverseCharge:e.target.value})}>
                    <option value="N">No</option><option value="Y">Yes</option>
                  </select>
                </label>
                {([["cin","CIN"],["companyPan","PAN (defaults to GSTIN)"],["billMobile","Billing mobile"],
                  ["billPin","Billing pincode"],["billStateCode","Billing state code"],["shipMobile","Shipping mobile"],
                  ["shipPin","Shipping pincode"],["holder","A/c holder's name"],["swift","SWIFT code"]] as const).map(([key,label]) =>
                  <label key={key}>{label}<Input value={invoiceDetails[key] ?? ""}
                    onChange={e=>setInvoiceDetails({...invoiceDetails,[key]:e.target.value})}/></label>)}
                <label className="sm:col-span-2">Issued QR image (PNG or JPEG, up to 150 KB)
                  <Input type="file" accept="image/png,image/jpeg" onChange={e=>{
                    const file=e.target.files?.[0];
                    e.target.value="";
                    if(!file)return;
                    if(file.size>150*1024 || !["image/png","image/jpeg"].includes(file.type)) return alert("Choose a PNG or JPEG up to 150 KB.");
                    const reader=new FileReader();
                    reader.onload=()=>setInvoiceDetails(prev=>({...prev,qrImage:String(reader.result)}));
                    reader.onerror=()=>alert("Could not load QR image.");
                    reader.readAsDataURL(file);
                  }}/>
                </label>
                {invoiceDetails.qrImage && <div className="flex items-center gap-2">
                  <img width="64" src={invoiceDetails.qrImage} alt="Invoice QR"/>
                  <Button type="button" variant="outline" onClick={()=>setInvoiceDetails({...invoiceDetails,qrImage:undefined})}>Remove QR</Button>
                </div>}
              </div>
            </details>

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
                  const insufficient = Boolean(prod && !st.needsVariant && (Number(line.quantity) || 0) > st.current + 0.0001);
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
                            let autoHsn;
                            if (pObj) {
                              autoHsn = getHsnCodeForProduct({
                                category: pObj.category,
                                name: pObj.name,
                                grade: pObj.grade,
                              });
                            }
                            updateSalesLine(line.id, {
                              product_id: val, hsn: autoHsn, spec: "", altSqm: "",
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
                        <div className="col-span-12 grid grid-cols-3 gap-2">
                          {([["hsn","HSN/SAC"],["altSqm","Alt. quantity (SQM)"],["spec","Size / specification"]] as const).map(([key,label]) =>
                            <label key={key} className="text-xs">{label}
                              <Input className="h-8" type={key === "altSqm" ? "number" : "text"} min="0" step="0.001"
                                placeholder={key === "hsn" ? hsnCode : key === "altSqm" ? "Automatic" : ""}
                                value={line[key] ?? ""} onChange={e => updateSalesLine(line.id, {[key]: e.target.value})}/>
                            </label>)}
                        </div>
                      )}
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
                GST Tax Invoice Preview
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
                  disabled={loadingPrint || !printVoucher} onClick={printCurrentModalDocument}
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
            <SalesInvoice voucher={printVoucher} split={printTaxSplit} copy={invoiceCopyType} roundOff={printRoundOff} />
          )}

          <DialogFooter className="mt-4 print:hidden">
            <Button variant="outline" onClick={() => setPrintModalOpen(false)}>Close</Button>
            <Button disabled={loadingPrint || !printVoucher} onClick={printCurrentModalDocument} className="gap-2">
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
                {(selectedBusinessEntityId ? vouchers[0]?.business_entity_name : "All companies") || "—"}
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
                      <td className="p-1 border-r border-black/80 font-medium">{parseVoucherReference(v.reference).targetEntityName || v.party_entity_name || "—"}</td>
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
