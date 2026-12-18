import { useState, useEffect } from "react";
import { 
  Dialog, 
  DialogContent, 
  DialogHeader, 
  DialogTitle, 
  DialogFooter 
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { 
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { 
  getCategories, 
  getEntities, 
  addTransaction, 
  updateTransaction, 
  getCustomFields, 
  getTransactions,
  getCompanyOpeningBalance,
  calculateCompanyCurrentBalance,
  Category, 
  Entity, 
  CustomFieldDef, 
  Transaction 
} from "@/lib/db/queries";
import { getBankAccounts, getEmployees, getPartyCreditWarning } from "@/lib/db/accounting";
import { getErpSettings, getProducts, getProductVariants, getStockBalances, postStockMovement } from "@/lib/db/inventory";
import { getSqftPerSheet } from "@/lib/db/erp";
import type { BankAccount, Employee, Product, ProductVariant, StockBalance, PartyCreditWarning } from "@/lib/db/erp";
import { useStore } from "@/store";
import { CreditCard, Calendar, AlertCircle, Wallet, Landmark, Users, Check, Package, AlertTriangle } from "lucide-react";
import { IosSpinner } from "@/components/ui/IosSpinner";

interface SavedLabourSheetSummary {
  staffAmounts: Record<string, number>;
  sectionTotals: { label: string; amount: number }[];
}

const LABOUR_WORK_TYPES = [
  "Staff Wage",
  "Peeling",
  "Press",
  "Core / Finishing",
  "Loading / Unloading",
  "Dryer Cleaning",
  "OT / Extra",
];

function isContractorLikeEntity(entity?: Entity): boolean {
  if (!entity) return false;
  return /contractor|labour|labor|staff|worker/i.test(`${entity.type || ""} ${entity.name || ""}`);
}

function isLabourLikeCategory(category?: Category): boolean {
  if (!category) return false;
  return /labour|labor|wages|contractor|staff|salary/i.test(category.name || "");
}

function parseSavedLabourSheet(rawJson?: string): SavedLabourSheetSummary | null {
  if (!rawJson) return null;
  try {
    const d = JSON.parse(rawJson);
    const indoNetTon = Math.max(0, (Number(d.indoPeelingTon) || 0) + (Number(d.indoOpenTon) || 0) - (Number(d.indoCloseTon) || 0));
    const peelingTotal = indoNetTon * 560 + (Number(d.indoUnsizeTon) || 0) * 660;
    const sansNetTon = Math.max(0, (Number(d.sansPeelingTon) || 0) + (Number(d.sansOpenTon) || 0) - (Number(d.sansCloseTon) || 0));
    const sansTotal = sansNetTon * 600;

    let pressTotal = 0;
    let coreTotal = ((Number(d.coreFilmDay) || 0) + (Number(d.coreFilmNight) || 0) + (Number(d.coreFilmNew) || 0)) * 90;
    let finishingTotal = (Number(d.loadingQty) || 0) * (Number(d.loadingRate) || 0);
    const coreRates: Record<string, number> = { "12MM": 0.25, "12MMCHEQ": 0.25, "38KG": 0.28 };
    const finishRates: Record<string, number> = { "12MM": 0.5, "12MMCHEQ": 0.5, "38KG": 0.53 };
    for (const r of d.pressRows || []) {
      const sqft = (Number(r.boards) || 0) * 32;
      pressTotal += sqft * (Number(r.rate) || 0);
      coreTotal += sqft * (coreRates[r.item] ?? 0.25);
      finishingTotal += sqft * (finishRates[r.item] ?? 0.5);
    }

    const ibrTotal = (Number(d.ibrSteamLoad) || 0) * 105 + (Number(d.ibrNoSteamLoad) || 0) * 50 + (Number(d.ibrExtra) || 0);
    const dryerTotal = Number(d.dryerCleaning) || 0;
    const staffAmounts: Record<string, number> = {};
    let staffTotal = 0;
    for (const st of d.staffRows || []) {
      const std = Number(st.stdRate) || 0;
      const ot = Number(st.otHours) || 0;
      const pay = std + ot * (std / 6 / 12);
      if (st.name) staffAmounts[String(st.name).trim().toLowerCase()] = pay;
      staffTotal += pay;
    }

    const grandTotal =
      peelingTotal +
      pressTotal +
      coreTotal +
      finishingTotal +
      dryerTotal +
      staffTotal +
      sansTotal +
      ibrTotal +
      (Number(d.wasteAmount) || 0) +
      (Number(d.unloadingAmount) || 0);

    return {
      staffAmounts,
      sectionTotals: [
        { label: "Grand Total", amount: grandTotal },
        { label: "Staff Total", amount: staffTotal },
        { label: "Peeling", amount: peelingTotal + sansTotal },
        { label: "Press", amount: pressTotal },
        { label: "Core / Finishing", amount: coreTotal + finishingTotal },
        { label: "IBR & Dryer", amount: ibrTotal + dryerTotal },
        { label: "Waste & Unloading", amount: (Number(d.wasteAmount) || 0) + (Number(d.unloadingAmount) || 0) },
      ].filter((s) => s.amount > 0),
    };
  } catch {
    return null;
  }
}

interface QuickEntryModalProps {
  type: "IN" | "OUT";
  isOpen: boolean;
  onClose: () => void;
  initialTransaction?: Transaction | null;
}

export function QuickEntryModal({ type, isOpen, onClose, initialTransaction = null }: QuickEntryModalProps) {
  const [amount, setAmount] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [entityId, setEntityId] = useState("");
  const [date, setDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [notes, setNotes] = useState("");
  const [notesManuallyEdited, setNotesManuallyEdited] = useState(false);
  const [customData, setCustomData] = useState<Record<string, any>>({});

  // Credit system fields
  const [isCredit, setIsCredit] = useState(false);
  const [totalBillAmount, setTotalBillAmount] = useState("");
  const [paidNowAmount, setPaidNowAmount] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [cashAmount, setCashAmount] = useState("");
  const [bankAmount, setBankAmount] = useState("");
  const [bankAccountId, setBankAccountId] = useState("");
  const [paymentReference, setPaymentReference] = useState("");
  const [validationError, setValidationError] = useState("");
  const [paymentMode, setPaymentMode] = useState<"cash_only" | "bank_transfer_only" | "cash_and_bank">("cash_only");

  // Contractor & staff labour charge fields
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [selectedStaffIds, setSelectedStaffIds] = useState<string[]>([]);
  const [selectedLabourType, setSelectedLabourType] = useState("");
  const [includeLabourDetails, setIncludeLabourDetails] = useState(false);
  const [savedLabourSheet, setSavedLabourSheet] = useState<SavedLabourSheetSummary | null>(null);

  // Item, Brand, Stock, Quantity & Bill Number fields
  const [billNumber, setBillNumber] = useState("");
  const [products, setProducts] = useState<Product[]>([]);
  const [variants, setVariants] = useState<ProductVariant[]>([]);
  const [stockBalances, setStockBalances] = useState<StockBalance[]>([]);
  const [brandFilter, setBrandFilter] = useState("ALL");
  const [productId, setProductId] = useState("none");
  const [variantId, setVariantId] = useState("none");
  const [quantity, setQuantity] = useState("");
  const [itemUnit, setItemUnit] = useState("pcs");
  const [adjustStockOnSave, setAdjustStockOnSave] = useState(true);
  const [partyWarning, setPartyWarning] = useState<PartyCreditWarning | null>(null);

  const [categories, setCategories] = useState<Category[]>([]);
  const [entities, setEntities] = useState<Entity[]>([]);
  const [bankAccounts, setBankAccounts] = useState<BankAccount[]>([]);
  const [customFields, setCustomFields] = useState<CustomFieldDef[]>([]);
  const [loading, setLoading] = useState(false);
  
  const triggerRefresh = useStore(s => s.triggerRefresh);
  const refreshTrigger = useStore(s => s.refreshTrigger);
  const selectedEntityId = useStore(s => s.selectedBusinessEntityId);
  const [currentCompanyBalance, setCurrentCompanyBalance] = useState<number>(0);

  useEffect(() => {
    getCategories(type).then(setCategories).catch(console.error);
    getEntities().then(setEntities).catch(console.error);
    getCustomFields().then(setCustomFields).catch(console.error);
    getBankAccounts().then(setBankAccounts).catch(console.error);
    getProducts().then(setProducts).catch(console.error);
    getProductVariants().then(setVariants).catch(console.error);
    getStockBalances(selectedEntityId || undefined).then(setStockBalances).catch(console.error);
    if (type === "OUT") {
      getEmployees().then(setEmployees).catch(console.error);
    }
  }, [type, refreshTrigger, selectedEntityId]);

  // Load active company's live current balance
  useEffect(() => {
    if (!isOpen) return;
    Promise.all([
      getTransactions(),
      getCompanyOpeningBalance(selectedEntityId),
    ])
      .then(([txns, opBal]) => {
        const bal = calculateCompanyCurrentBalance(txns, opBal, selectedEntityId);
        setCurrentCompanyBalance(bal.currentBalance);
      })
      .catch(console.error);
  }, [isOpen, selectedEntityId, refreshTrigger]);

  // Reset form when modal opens
  useEffect(() => {
    if (isOpen) {
      const payment = initialTransaction?.custom_data || {};
      const initialAmount = initialTransaction ? String(initialTransaction.amount) : "";
      setAmount(initialAmount);
      setCategoryId(initialTransaction?.category_id || "");
      setEntityId(initialTransaction?.entity_id || "none");
      setDate(initialTransaction?.date ? initialTransaction.date.slice(0, 10) : new Date().toISOString().split('T')[0]);
      setNotes(initialTransaction?.notes || "");
      setNotesManuallyEdited(Boolean(initialTransaction?.notes));
      setCustomData(initialTransaction?.custom_data || {});
      setBillNumber(initialTransaction?.reference || payment.bill_number || "");
      setBrandFilter(payment.brand || "ALL");
      setProductId(initialTransaction?.product_id || "none");
      setVariantId(payment.variant_id || "none");
      setQuantity(initialTransaction?.quantity != null ? String(initialTransaction.quantity) : "");
      setItemUnit(payment.unit || "pcs");
      setAdjustStockOnSave(!initialTransaction);
      setPartyWarning(null);
      setIsCredit(false);
      setTotalBillAmount("");
      setPaidNowAmount("");
      setDueDate("");
      setCashAmount(initialTransaction ? String(payment.cash_amount ?? initialTransaction.amount) : "");
      setBankAmount(initialTransaction ? String(payment.bank_amount ?? 0) : "");
      setBankAccountId(payment.bank_account_id || "");
      setPaymentReference(payment.payment_reference || initialTransaction?.reference || "");
      setValidationError("");
      const savedStaffIds = Array.isArray(payment.staff_ids)
        ? payment.staff_ids.map(String)
        : (typeof payment.staff_id === "string" && payment.staff_id
          ? payment.staff_id.split(",").map((s: string) => s.trim()).filter(Boolean)
          : []);
      setSelectedStaffIds(savedStaffIds);
      setSelectedLabourType(typeof payment.labour_type === "string" ? payment.labour_type : "");
      setIncludeLabourDetails(Boolean(payment.labour_charge) || savedStaffIds.length > 0);
      if (initialTransaction) {
        const isCred = (initialTransaction.balance_due || 0) > 0 || initialTransaction.total_amount != null;
        setIsCredit(isCred);
        setTotalBillAmount(String(initialTransaction.total_amount ?? initialTransaction.amount));
        setPaidNowAmount(String(initialTransaction.paid_amount ?? initialTransaction.amount));
        setDueDate(initialTransaction.due_date ? initialTransaction.due_date.slice(0, 10) : "");
        setPaymentMode(payment.payment_method || (Number(payment.bank_amount) > 0 ? "bank_transfer_only" : "cash_only"));
        setCashAmount(String(payment.cash_amount ?? (isCred ? (initialTransaction.paid_amount ?? 0) : initialTransaction.amount)));
        setBankAmount(String(payment.bank_amount ?? 0));
        setBankAccountId(payment.bank_account_id || "");
        setPaymentReference(payment.payment_reference || initialTransaction?.reference || "");
      } else {
        setPaymentMode("cash_only");
      }
    }
  }, [isOpen, type, refreshTrigger, initialTransaction]);

  useEffect(() => {
    const targetStr = isCredit ? paidNowAmount : amount;
    if (paymentMode === "cash_only") {
      setCashAmount(targetStr);
      setBankAmount("0");
      setBankAccountId("");
      setPaymentReference("");
    } else if (paymentMode === "bank_transfer_only") {
      setCashAmount("0");
      setBankAmount(targetStr);
    }
  }, [amount, paidNowAmount, isCredit, paymentMode]);

  const calcTotal = isCredit ? (parseFloat(totalBillAmount) || 0) : (parseFloat(amount) || 0);
  const calcPaid = isCredit ? (parseFloat(paidNowAmount) || 0) : calcTotal;
  const calcBalanceDue = Math.max(0, calcTotal - calcPaid);
  const receivedCash = parseFloat(cashAmount) || 0;
  const receivedBank = parseFloat(bankAmount) || 0;
  const receivedBreakdownTotal = receivedCash + receivedBank;
  const activeAmount = isCredit ? calcPaid : (parseFloat(amount) || 0);
  useEffect(() => {
    if (!isOpen || type !== "OUT" || !date) {
      setSavedLabourSheet(null);
      return;
    }
    getErpSettings()
      .then((settings) => {
        setSavedLabourSheet(parseSavedLabourSheet(settings[`labour_sheet_${date}`]));
      })
      .catch(() => setSavedLabourSheet(null));
  }, [isOpen, type, date]);

  const activeEmployees = employees.filter((e) => e.is_active !== false);
  const selectedProductObj = products.find((p) => p.id === productId);
  const productVariants = variants.filter((v) => v.product_id === productId);
  const selectedVariantObj = productVariants.find((v) => v.id === variantId);

  const distinctBrands = Array.from(
    new Set(products.map((p) => (p.brand || "").trim()).filter(Boolean))
  ).sort();

  const filteredProductsForPicker = products.filter((p) => {
    if (brandFilter === "ALL") return true;
    return (p.brand || "").trim() === brandFilter;
  });

  const getAvailableStockForProduct = (pid: string, vid?: string) => {
    const matches = stockBalances.filter((s) => s.product_id === pid && (!vid || vid === "none" || s.variant_id === vid));
    const sheets = matches.reduce((sum, s) => sum + (Number(s.qty_sheets) || 0), 0);
    const pcs = matches.reduce((sum, s) => sum + (Number(s.qty_pieces) || 0), 0);
    const other = matches.reduce((sum, s) => sum + (Number(s.qty_other) || 0), 0);
    return { sheets, pcs, other, display: sheets > 0 ? sheets : (pcs > 0 ? pcs : other) };
  };

  const currentItemStock = productId !== "none" ? getAvailableStockForProduct(productId, variantId) : null;

  useEffect(() => {
    if (!isOpen || !entityId || entityId === "none") {
      setPartyWarning(null);
      return;
    }
    getPartyCreditWarning(entityId, isCredit ? calcBalanceDue : 0)
      .then(setPartyWarning)
      .catch(() => setPartyWarning(null));
  }, [isOpen, entityId, isCredit, calcBalanceDue]);
  const selectedEntity = entities.find((e) => e.id === entityId);
  const selectedCategory = categories.find((c) => c.id === categoryId);
  const isContractorEntity = type === "OUT" && isContractorLikeEntity(selectedEntity);
  const isLabourCategory = type === "OUT" && isLabourLikeCategory(selectedCategory);
  const showLabourChargeSection = type === "OUT" && (isContractorEntity || isLabourCategory || includeLabourDetails);
  const selectedStaffMembers = activeEmployees.filter((emp) => selectedStaffIds.includes(emp.id));

  const applyExpenseAmount = (rawAmount: number) => {
    if (!(rawAmount > 0)) return;
    const formatted = Number.isInteger(rawAmount) ? String(rawAmount) : rawAmount.toFixed(2);
    if (isCredit) {
      setTotalBillAmount(formatted);
      if (!paidNowAmount || parseFloat(paidNowAmount) === 0) {
        setPaidNowAmount(formatted);
      }
    } else {
      setAmount(formatted);
      if (receivedBank <= 0) setCashAmount(formatted);
    }
  };

  const syncLabourNotes = (staffIds: string[], labourTypeVal: string, currentEntity?: Entity) => {
    if (notesManuallyEdited) return;
    const staffNames = activeEmployees
      .filter((e) => staffIds.includes(e.id))
      .map((e) => (e.designation ? `${e.name} (${e.designation})` : e.name));
    const parts: string[] = ["Labour Charge"];
    if (labourTypeVal) parts[0] = `Labour Charge (${labourTypeVal})`;
    if (staffNames.length > 0) parts.push(`Staff: ${staffNames.join(", ")}`);
    else if (currentEntity && isContractorLikeEntity(currentEntity)) parts.push(`Contractor: ${currentEntity.name}`);
    setNotes(parts.join(" — "));
  };

  const handleEntityChange = (nextEntityId: string) => {
    setEntityId(nextEntityId);
    if (type !== "OUT") return;
    const ent = entities.find((e) => e.id === nextEntityId);
    if (isContractorLikeEntity(ent)) {
      if (!categoryId) {
        const labourCat = categories.find((c) => isLabourLikeCategory(c));
        if (labourCat) setCategoryId(labourCat.id);
      }
      syncLabourNotes(selectedStaffIds, selectedLabourType, ent);
    }
  };

  const toggleStaffSelection = (staffId: string) => {
    const nextIds = selectedStaffIds.includes(staffId)
      ? selectedStaffIds.filter((id) => id !== staffId)
      : [...selectedStaffIds, staffId];
    setSelectedStaffIds(nextIds);
    syncLabourNotes(nextIds, selectedLabourType, selectedEntity);

    // Auto-fill sheet wage if amount isn't entered yet and daily labour sheet has matching staff rates
    if ((!amount || parseFloat(amount) <= 0) && !isCredit && savedLabourSheet) {
      const sheetSum = activeEmployees
        .filter((e) => nextIds.includes(e.id))
        .reduce((sum, emp) => sum + (savedLabourSheet.staffAmounts[emp.name.trim().toLowerCase()] || 0), 0);
      if (sheetSum > 0) applyExpenseAmount(sheetSum);
    }
  };

  const handlePrimaryStaffDropdown = (val: string) => {
    if (val === "none") {
      setSelectedStaffIds([]);
      syncLabourNotes([], selectedLabourType, selectedEntity);
      return;
    }
    const nextIds = selectedStaffIds.includes(val) ? selectedStaffIds : [...selectedStaffIds, val];
    setSelectedStaffIds(nextIds);
    syncLabourNotes(nextIds, selectedLabourType, selectedEntity);

    if ((!amount || parseFloat(amount) <= 0) && !isCredit && savedLabourSheet) {
      const sheetSum = activeEmployees
        .filter((e) => nextIds.includes(e.id))
        .reduce((sum, emp) => sum + (savedLabourSheet.staffAmounts[emp.name.trim().toLowerCase()] || 0), 0);
      if (sheetSum > 0) applyExpenseAmount(sheetSum);
    }
  };

  const selectedBankAccount = bankAccounts.find((bank) => bank.id === bankAccountId);

  // Live balance calculation: ONLY cash portion alters Cash-in-Hand!
  const projectedCashBalance = type === "IN"
    ? currentCompanyBalance + receivedCash
    : currentCompanyBalance - receivedCash;
  const totalBankBalance = bankAccounts.filter((b) => b.is_active).reduce((s, b) => s + (Number(b.current_balance) || 0), 0);
  const selectedBankLiveBalance = Number(selectedBankAccount?.current_balance || 0);
  const projectedSelectedBankBalance = type === "IN"
    ? selectedBankLiveBalance + receivedBank
    : selectedBankLiveBalance - receivedBank;

  const handleBankAccountChange = async (id: string) => {
    setBankAccountId(id);
    try {
      setBankAccounts(await getBankAccounts());
    } catch (error) {
      console.error("Failed to refresh bank account balance", error);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError("");
    if (!categoryId) {
      setValidationError("Select a category.");
      return;
    }
    if (!isCredit && (!amount || parseFloat(amount) <= 0)) {
      setValidationError("Amount must be greater than zero.");
      return;
    }
    if (isCredit && (!totalBillAmount || parseFloat(totalBillAmount) <= 0 || entityId === "none")) {
      setValidationError("Enter a valid bill amount and select an entity.");
      return;
    }

    if (activeAmount > 0) {
      if (Math.abs(receivedBreakdownTotal - activeAmount) > 0.005) {
        alert(`Cash Amount and Bank Transfer Amount must equal Total Amount ${type === "IN" ? "Received" : "Paid"} (₹${activeAmount.toLocaleString("en-IN", { minimumFractionDigits: 2 })}).`);
        return;
      }
      if (receivedBank > 0 && !bankAccountId) {
        setValidationError(`Select the ${type === "IN" ? "receiving" : "paying"} bank account for the bank transfer.`);
        return;
      }
      if (type === "OUT" && receivedBank > Number(selectedBankAccount?.current_balance || 0)) {
        setValidationError("Expense exceeds the selected bank account's available balance.");
        return;
      }
    }

    const qtyNum = parseFloat(quantity) || 0;
    const pickedProd = productId !== "none" ? selectedProductObj : undefined;
    const pickedVariant = variantId !== "none" ? selectedVariantObj : undefined;

    if (!initialTransaction && adjustStockOnSave && pickedProd && qtyNum > 0) {
      if (!selectedEntityId) {
        setValidationError("Select an Operating Business Entity at the top to adjust stock for this item, or uncheck automatic stock update.");
        return;
      }
      if (type === "IN" && currentItemStock && qtyNum > currentItemStock.display) {
        setValidationError(`Insufficient stock for ${pickedProd.name}! Available: ${currentItemStock.display}, Requested: ${qtyNum}.`);
        return;
      }
    }

    if (partyWarning && isCredit && calcBalanceDue > 0 && (partyWarning.hasOverdueWarning || partyWarning.exceedsCreditLimit)) {
      const ok = window.confirm(
        `CREDIT WARNING for ${partyWarning.partyName}:\n` +
        (partyWarning.hasOverdueWarning ? `• ${partyWarning.overdueCount} bill(s) overdue (max ${partyWarning.maxOverdueDays} days; limit ${partyWarning.creditPeriodDays} days)\n` : "") +
        (partyWarning.exceedsCreditLimit ? `• New due balance exceeds ₹${partyWarning.creditLimit?.toLocaleString("en-IN")} credit limit!\n` : "") +
        `\nProceed anyway?`
      );
      if (!ok) return;
    }

    setLoading(true);
    try {
      const itemCustomMeta = {
        bill_number: billNumber.trim() || null,
        product_name: pickedProd ? pickedProd.name : null,
        brand: pickedProd?.brand || (brandFilter !== "ALL" ? brandFilter : null),
        variant_id: pickedVariant?.id || null,
        variant_label: pickedVariant ? `${pickedVariant.size || ""}${pickedVariant.thickness ? ` ${pickedVariant.thickness}mm` : ""}`.trim() : null,
        unit: qtyNum > 0 ? itemUnit : null,
      };

      if (!initialTransaction && adjustStockOnSave && pickedProd && qtyNum > 0 && selectedEntityId) {
        const sqftPerSheet = pickedVariant?.size
          ? (pickedVariant.sqft_per_sheet || getSqftPerSheet(pickedVariant.size) || 32)
          : 32;
        const isVeneer = pickedProd.category === "face_veneer" || pickedProd.category === "other_veneer";
        const isOtherMeasure = pickedProd.category === "wood" || pickedProd.category === "gum_resin" || pickedProd.category === "other";
        await postStockMovement({
          business_entity_id: selectedEntityId,
          product_id: pickedProd.id,
          variant_id: pickedVariant?.id || null,
          movement_type: type === "IN" ? "sale" : "purchase",
          qty_sheets: !isVeneer && !isOtherMeasure ? qtyNum : 0,
          qty_sqft: !isVeneer && !isOtherMeasure ? qtyNum * sqftPerSheet : 0,
          qty_pieces: isVeneer ? qtyNum : 0,
          qty_other: isOtherMeasure ? qtyNum : 0,
          reference_type: "manual",
          narration: `Quick ${type === "IN" ? "Income" : "Expense"}${billNumber.trim() ? ` #${billNumber.trim()}` : ""}: ${pickedProd.name}`,
          movement_date: date + "T12:00:00Z",
        });
      }

      if (isCredit) {
        const total = parseFloat(totalBillAmount) || 0;
        const paid = parseFloat(paidNowAmount) || 0;
        const balance = Math.max(0, total - paid);
        const status: 'PAID' | 'PARTIAL' | 'UNPAID' = balance <= 0 ? 'PAID' : (paid > 0 ? 'PARTIAL' : 'UNPAID');

        const transaction = {
          id: initialTransaction?.id,
          type,
          amount: paid, // actual immediate cashflow
          total_amount: total,
          paid_amount: paid,
          balance_due: balance,
          credit_status: status,
          due_date: dueDate ? dueDate + "T23:59:59Z" : null,
          date: date + "T12:00:00Z",
          category_id: categoryId,
          entity_id: entityId === "none" ? null : entityId,
          business_entity_id: selectedEntityId || initialTransaction?.business_entity_id || null,
          product_id: pickedProd?.id || null,
          quantity: qtyNum > 0 ? qtyNum : null,
          reference: billNumber.trim() || null,
          description: pickedProd ? `${pickedProd.brand ? `[${pickedProd.brand}] ` : ""}${pickedProd.name}` : null,
          notes,
          custom_data: {
            ...customData,
            ...itemCustomMeta,
            payment_method: paid > 0 ? paymentMode : null,
            cash_amount: paid > 0 ? receivedCash : 0,
            bank_amount: paid > 0 ? receivedBank : 0,
            bank_account_id: (paid > 0 && receivedBank > 0) ? bankAccountId : null,
            payment_reference: (paid > 0 && paymentReference) ? paymentReference : null,
            ...(type === "OUT" && (showLabourChargeSection || selectedStaffMembers.length > 0)
              ? {
                  labour_charge: true,
                  labour_type: selectedLabourType || null,
                  staff_id: selectedStaffMembers.length > 0 ? selectedStaffMembers.map((s) => s.id).join(",") : null,
                  staff_ids: selectedStaffMembers.length > 0 ? selectedStaffMembers.map((s) => s.id) : [],
                  staff_name: selectedStaffMembers.length > 0 ? selectedStaffMembers.map((s) => s.name).join(", ") : null,
                }
              : {}),
          },
        };
        if (initialTransaction) {
          await updateTransaction({ ...initialTransaction, ...transaction } as Transaction);
        } else {
          await addTransaction(transaction);
        }
      } else {
        const amt = parseFloat(amount) || 0;
        const transaction = {
          id: initialTransaction?.id,
          type,
          amount: amt,
          total_amount: amt,
          paid_amount: amt,
          balance_due: 0,
          credit_status: 'PAID' as const,
          due_date: null,
          date: date + "T12:00:00Z",
          category_id: categoryId,
          entity_id: entityId === "none" ? null : entityId,
          business_entity_id: selectedEntityId || initialTransaction?.business_entity_id || null,
          product_id: pickedProd?.id || null,
          quantity: qtyNum > 0 ? qtyNum : null,
          reference: billNumber.trim() || null,
          description: pickedProd ? `${pickedProd.brand ? `[${pickedProd.brand}] ` : ""}${pickedProd.name}` : null,
          notes,
          custom_data: {
            ...customData,
            ...itemCustomMeta,
            payment_method: paymentMode,
            cash_amount: receivedCash,
            bank_amount: receivedBank,
            bank_account_id: receivedBank > 0 ? bankAccountId : null,
            payment_reference: paymentReference || null,
            ...(type === "OUT" && (showLabourChargeSection || selectedStaffMembers.length > 0)
              ? {
                  labour_charge: true,
                  labour_type: selectedLabourType || null,
                  staff_id: selectedStaffMembers.length > 0 ? selectedStaffMembers.map((s) => s.id).join(",") : null,
                  staff_ids: selectedStaffMembers.length > 0 ? selectedStaffMembers.map((s) => s.id) : [],
                  staff_name: selectedStaffMembers.length > 0 ? selectedStaffMembers.map((s) => s.name).join(", ") : null,
                }
              : {}),
          }
        };
        if (initialTransaction) {
          await updateTransaction({ ...initialTransaction, ...transaction } as Transaction);
        } else {
          await addTransaction(transaction);
        }
      }
      triggerRefresh();
      onClose();
    } catch (error: any) {
      console.error("Failed to add transaction", error);
      setValidationError(error?.message || "Failed to save transaction.");
    } finally {
      setLoading(false);
    }
  };

  const isFormValid = () => {
    if (!categoryId) return false;
    if (isCredit) {
      const total = parseFloat(totalBillAmount) || 0;
      const paid = parseFloat(paidNowAmount) || 0;
      if (total <= 0 || entityId === "none") return false;
      if (paid < 0 || paid > total) return false;
      if (paid > 0) {
        if (Math.abs(receivedBreakdownTotal - paid) > 0.005) return false;
        if (receivedBank > 0 && !bankAccountId) return false;
        if (type === "OUT" && receivedBank > Number(selectedBankAccount?.current_balance || 0)) return false;
      }
      return true;
    }
    const amt = parseFloat(amount) || 0;
    if (amt <= 0) return false;
    if (Math.abs(receivedBreakdownTotal - amt) > 0.005) return false;
    if (receivedBank > 0 && !bankAccountId) return false;
    if (type === "OUT" && receivedBank > Number(selectedBankAccount?.current_balance || 0)) return false;
    return true;
  };

  const renderPaymentModeSection = (targetAmount: number, isUpfront = false) => (
    <div className={`rounded-lg border p-3.5 space-y-3 ${
      type === "IN" 
        ? "border-emerald-500/30 bg-emerald-500/5" 
        : "border-rose-500/30 bg-rose-500/5"
    }`}>
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <Label className="font-semibold">
            {isUpfront 
              ? (type === "IN" ? "Upfront Receipt Mode" : "Upfront Payment Mode") 
              : (type === "IN" ? "Receipt Mode" : "Payment Mode")}
          </Label>
          {isUpfront && targetAmount > 0 && (
            <span className="text-xs text-muted-foreground font-medium">
              for ₹{targetAmount.toLocaleString("en-IN", { minimumFractionDigits: 2 })} paid upfront
            </span>
          )}
        </div>
        <Select 
          value={paymentMode} 
          onValueChange={(value) => {
            const mode = value as typeof paymentMode;
            setPaymentMode(mode);
            if (mode === "cash_only") {
              setCashAmount(String(targetAmount));
              setBankAmount("0");
              setBankAccountId("");
              setPaymentReference("");
            } else if (mode === "bank_transfer_only") {
              setCashAmount("0");
              setBankAmount(String(targetAmount));
            } else if (mode === "cash_and_bank") {
              setCashAmount(String(targetAmount));
              setBankAmount("0");
            }
          }}
        >
          <SelectTrigger><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="cash_only">Cash Only</SelectItem>
            <SelectItem value="bank_transfer_only">Bank Transfer Only</SelectItem>
            <SelectItem value="cash_and_bank">Cash + Bank Transfer</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {paymentMode !== "bank_transfer_only" && (
        <div className="space-y-2">
          <Label htmlFor="cashAmount">{type === "IN" ? "Cash Amount (₹)" : "Cash Paid (₹)"}</Label>
          <Input
            id="cashAmount"
            type="number"
            min="0"
            step="0.01"
            value={cashAmount}
            readOnly={paymentMode === "cash_only"}
            onChange={(e) => setCashAmount(e.currentTarget.value)}
          />
        </div>
      )}
      {paymentMode !== "cash_only" && (
        <div className="space-y-2">
          <Label htmlFor="bankAmount">{type === "IN" ? "Bank Transfer Amount (₹)" : "Bank Paid (₹)"}</Label>
          <Input
            id="bankAmount"
            type="number"
            min="0"
            step="0.01"
            value={bankAmount}
            readOnly={paymentMode === "bank_transfer_only"}
            onChange={(e) => setBankAmount(e.currentTarget.value)}
          />
        </div>
      )}
      {receivedBank > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label>{type === "IN" ? "Deposit Bank Account *" : "Bank Account *"}</Label>
            <Select value={bankAccountId} onValueChange={handleBankAccountChange}>
              <SelectTrigger>
                <SelectValue placeholder={`Select ${type === "IN" ? "receiving" : "paying"} bank`} />
              </SelectTrigger>
              <SelectContent>
                {bankAccounts.filter((bank) => bank.is_active).map((bank) => (
                  <SelectItem key={bank.id} value={bank.id}>
                    {bank.bank_name} ({bank.account_no})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {bankAccountId && (
            <div className="rounded-md border bg-background/70 p-3 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Available Balance</span>
                <span className="font-semibold">
                  ₹{Number(selectedBankAccount?.current_balance || 0)
                    .toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                </span>
              </div>
              {type === "OUT" && (
                <div className="flex items-center justify-between mt-1">
                  <span className="text-muted-foreground">Balance After Expense</span>
                  <span className="font-semibold text-emerald-400">
                    ₹{(Number(selectedBankAccount?.current_balance || 0) - receivedBank)
                      .toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                  </span>
                </div>
              )}
              {validationError && <p className="text-sm text-rose-400">{validationError}</p>}
            </div>
          )}
          <div className="space-y-2">
            <Label htmlFor="paymentReference">Bank Reference / UTR (Optional)</Label>
            <Input
              id="paymentReference"
              placeholder="e.g. UTR12345678"
              value={paymentReference}
              onChange={(e) => setPaymentReference(e.currentTarget.value)}
            />
          </div>
        </div>
      )}
      <div className={`text-sm font-medium ${Math.abs(receivedBreakdownTotal - targetAmount) <= 0.005 ? "text-emerald-400" : "text-rose-400"}`}>
        Allocated: ₹{receivedBreakdownTotal.toLocaleString("en-IN", { minimumFractionDigits: 2 })} / {type === "IN" ? (isUpfront ? "Received Upfront" : "Received") : (isUpfront ? "Paid Upfront" : "Paid")}: ₹{targetAmount.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
      </div>
    </div>
  );

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-[620px] max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center justify-between pr-6">
            <span>{initialTransaction ? "Edit" : "Quick"} {type === "IN" ? "Income" : "Expense"}</span>
            <span className="text-xs px-2.5 py-1 rounded-full bg-muted font-normal text-muted-foreground">
              {type === "IN" ? "Sales / Cash Receipt" : "Purchase / Bill Payment"}
            </span>
          </DialogTitle>
        </DialogHeader>
        
        <form onSubmit={handleSubmit} className="flex flex-col gap-4 py-2">
          
          {/* Separate Live Cash in Hand & Live Bank Balance Indicators */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="flex flex-col justify-between px-3.5 py-2.5 rounded-lg border border-border/80 bg-muted/30 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-muted-foreground font-medium">
                  <Wallet className="h-3.5 w-3.5 text-emerald-400" />
                  Cash in Hand:
                </span>
                <span
                  className={`font-mono font-bold ${
                    currentCompanyBalance >= 0 ? "text-emerald-400" : "text-rose-400"
                  }`}
                >
                  ₹{currentCompanyBalance.toLocaleString("en-IN", { maximumFractionDigits: 2 })}
                </span>
              </div>
              {receivedCash > 0 ? (
                <div className="flex items-center justify-end gap-1.5 font-mono text-[11px] mt-1 pt-1 border-t border-border/50">
                  <span className={type === "IN" ? "text-emerald-400 font-semibold" : "text-rose-400 font-semibold"}>
                    {type === "IN" ? "+" : "-"}₹{receivedCash.toLocaleString("en-IN", { maximumFractionDigits: 2 })}
                  </span>
                  <span className="text-muted-foreground">→</span>
                  <span className={`font-bold ${projectedCashBalance >= 0 ? "text-foreground" : "text-rose-400"}`}>
                    ₹{projectedCashBalance.toLocaleString("en-IN", { maximumFractionDigits: 2 })}
                  </span>
                </div>
              ) : (
                <div className="text-[10px] text-muted-foreground mt-1">
                  Updates only for Cash payments
                </div>
              )}
            </div>

            <div className="flex flex-col justify-between px-3.5 py-2.5 rounded-lg border border-border/80 bg-muted/30 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-muted-foreground font-medium truncate">
                  <Landmark className="h-3.5 w-3.5 text-blue-400 shrink-0" />
                  <span className="truncate">
                    {selectedBankAccount ? selectedBankAccount.bank_name : `Bank Balance (${bankAccounts.filter((b) => b.is_active).length})`}
                  </span>
                </span>
                <span className="font-mono font-bold text-blue-400 shrink-0">
                  ₹{(selectedBankAccount ? selectedBankLiveBalance : totalBankBalance).toLocaleString("en-IN", { maximumFractionDigits: 2 })}
                </span>
              </div>
              {receivedBank > 0 && selectedBankAccount ? (
                <div className="flex items-center justify-end gap-1.5 font-mono text-[11px] mt-1 pt-1 border-t border-border/50">
                  <span className={type === "IN" ? "text-emerald-400 font-semibold" : "text-rose-400 font-semibold"}>
                    {type === "IN" ? "+" : "-"}₹{receivedBank.toLocaleString("en-IN", { maximumFractionDigits: 2 })}
                  </span>
                  <span className="text-muted-foreground">→</span>
                  <span className={`font-bold ${projectedSelectedBankBalance >= 0 ? "text-foreground" : "text-rose-400"}`}>
                    ₹{projectedSelectedBankBalance.toLocaleString("en-IN", { maximumFractionDigits: 2 })}
                  </span>
                </div>
              ) : (
                <div className="text-[10px] text-muted-foreground mt-1 truncate">
                  {bankAccounts.filter((b) => b.is_active).length > 0
                    ? bankAccounts.filter((b) => b.is_active).map((b) => `${b.bank_name}: ₹${Number(b.current_balance || 0).toLocaleString("en-IN")}`).join(" • ")
                    : "No bank accounts added"}
                </div>
              )}
            </div>
          </div>

          {/* Credit Toggle Pill */}
          <div className="flex items-center justify-between p-3 rounded-lg border bg-muted/40 transition-colors">
            <div className="flex items-center gap-2.5">
              <CreditCard className={`h-5 w-5 ${isCredit ? 'text-primary' : 'text-muted-foreground'}`} />
              <div>
                <p className="text-sm font-semibold leading-none">Credit / Partial Payment</p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {type === "IN" ? "Customer will pay remaining amount later" : "We will pay balance to supplier later"}
                </p>
              </div>
            </div>
            <label className="relative inline-flex items-center cursor-pointer">
              <input 
                type="checkbox" 
                checked={isCredit} 
                onChange={(e) => {
                  const checked = e.target.checked;
                  setIsCredit(checked);
                  if (checked && amount && !totalBillAmount) {
                    setTotalBillAmount(amount);
                    setPaidNowAmount(amount);
                  }
                }}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-zinc-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-primary"></div>
            </label>
          </div>

          {/* Amount Fields */}
          {!isCredit ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="amount">Amount (₹) *</Label>
                  <Input
                    id="amount"
                    type="number"
                    placeholder="0.00"
                    value={amount}
                    onChange={(e) => {
                      const value = e.currentTarget.value;
                      setAmount(value);
                      if (receivedBank <= 0) setCashAmount(value);
                    }}
                    required
                    min="0.01"
                    step="0.01"
                    autoFocus
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="category">Category *</Label>
                  <Select value={categoryId} onValueChange={setCategoryId} required>
                    <SelectTrigger>
                      <SelectValue placeholder="Select category" />
                    </SelectTrigger>
                    <SelectContent>
                      {categories.map(c => (
                        <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              {renderPaymentModeSection(parseFloat(amount) || 0, false)}
            </>
          ) : (
            <div className="p-3.5 rounded-lg border border-primary/30 bg-primary/5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="totalBillAmount" className="text-sm font-semibold">
                    Total Invoice/Bill Amount (₹) *
                  </Label>
                  <Input 
                    id="totalBillAmount" 
                    type="number" 
                    placeholder="e.g. 100000" 
                    value={totalBillAmount}
                    onChange={(e) => setTotalBillAmount(e.currentTarget.value)}
                    required
                    min="0.01"
                    step="0.01"
                    autoFocus
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="paidNowAmount" className="text-sm font-semibold">
                    Amount Paid Upfront (₹) *
                  </Label>
                  <Input 
                    id="paidNowAmount" 
                    type="number" 
                    placeholder="0.00 if fully unpaid" 
                    value={paidNowAmount}
                    onChange={(e) => setPaidNowAmount(e.currentTarget.value)}
                    min="0"
                    step="0.01"
                  />
                </div>
              </div>

              {/* Dynamic Balance Banner */}
              <div className="flex flex-wrap items-center justify-between p-2.5 rounded bg-background/80 border text-xs gap-2">
                <div>
                  <span className="text-muted-foreground">Remaining Credit Due: </span>
                  <span className="font-bold text-sm text-amber-500">
                    ₹{calcBalanceDue.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-muted-foreground">Status:</span>
                  <span className={`px-2 py-0.5 rounded font-medium ${
                    calcBalanceDue === 0 
                      ? 'bg-emerald-500/20 text-emerald-400' 
                      : (calcPaid > 0 ? 'bg-amber-500/20 text-amber-400' : 'bg-rose-500/20 text-rose-400')
                  }`}>
                    {calcBalanceDue === 0 ? 'FULLY PAID' : (calcPaid > 0 ? 'PARTIAL CREDIT' : 'FULL CREDIT')}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="dueDate" className="flex items-center gap-1">
                    <Calendar className="h-3.5 w-3.5 text-muted-foreground" />
                    Expected Due Date (Optional)
                  </Label>
                  <Input 
                    id="dueDate" 
                    type="date" 
                    value={dueDate}
                    onChange={(e) => setDueDate(e.currentTarget.value)}
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="category">Category *</Label>
                  <Select value={categoryId} onValueChange={setCategoryId} required>
                    <SelectTrigger>
                      <SelectValue placeholder="Select category" />
                    </SelectTrigger>
                    <SelectContent>
                      {categories.map(c => (
                        <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {/* Upfront Receipt / Payment Mode for Credit Partial Payments */}
              {calcPaid > 0 ? (
                renderPaymentModeSection(calcPaid, true)
              ) : (
                <div className="rounded-lg border border-dashed border-muted-foreground/30 bg-muted/20 p-3 text-xs text-muted-foreground flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <AlertCircle className="h-4 w-4 text-amber-500" />
                    <span>100% Credit — No upfront {type === "IN" ? "cash or bank received" : "cash or bank paid"}.</span>
                  </div>
                  <span className="font-semibold text-amber-500 font-mono">
                    ₹{calcTotal.toLocaleString("en-IN", { minimumFractionDigits: 2 })} Due
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Bill Number, Brand Filter, Item/Stock & Quantity Block */}
          <div className="rounded-lg border border-border/80 bg-muted/20 p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold flex items-center gap-1.5 text-foreground">
                <Package className="h-3.5 w-3.5 text-sky-400" />
                Bill #, Item, Brand &amp; Quantity
              </span>
              {currentItemStock && (
                <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30">
                  Live Stock: {currentItemStock.display.toLocaleString()} {itemUnit}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="billNumber" className="text-xs">Bill Number / Invoice #</Label>
                <Input
                  id="billNumber"
                  placeholder="e.g. INV-330 or BILL-01"
                  value={billNumber}
                  onChange={(e) => setBillNumber(e.currentTarget.value)}
                  className="h-9 text-xs font-mono"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs">Brand Filter</Label>
                <Select value={brandFilter} onValueChange={(val) => {
                  setBrandFilter(val);
                  if (productId !== "none" && val !== "ALL" && (selectedProductObj?.brand || "").trim() !== val) {
                    setProductId("none");
                    setVariantId("none");
                  }
                }}>
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue placeholder="All Brands" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">All Brands</SelectItem>
                    {distinctBrands.map((b) => (
                      <SelectItem key={b} value={b}>{b}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="qtyInput" className="text-xs">Quantity ({itemUnit})</Label>
                <div className="flex gap-1.5">
                  <Input
                    id="qtyInput"
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="e.g. 50"
                    value={quantity}
                    onChange={(e) => setQuantity(e.currentTarget.value)}
                    className="h-9 text-xs"
                  />
                  <Select value={itemUnit} onValueChange={setItemUnit}>
                    <SelectTrigger className="h-9 w-24 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="pcs">pcs</SelectItem>
                      <SelectItem value="sheets">sheets</SelectItem>
                      <SelectItem value="sqft">sqft</SelectItem>
                      <SelectItem value="kg">kg</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs">Select Item &amp; Stock (Optional)</Label>
                <Select value={productId} onValueChange={(val) => {
                  setProductId(val);
                  setVariantId("none");
                  if (val !== "none") {
                    const prod = products.find((p) => p.id === val);
                    if (prod?.unit) setItemUnit(prod.unit);
                  }
                }}>
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue placeholder="Select product / stock item..." />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">-- No Stock Item --</SelectItem>
                    {filteredProductsForPicker.map((p) => {
                      const stk = getAvailableStockForProduct(p.id);
                      return (
                        <SelectItem key={p.id} value={p.id}>
                          {p.brand ? `[${p.brand}] ` : ""}{p.name} — Stock: {stk.display.toLocaleString()} {p.unit}
                        </SelectItem>
                      );
                    })}
                  </SelectContent>
                </Select>
              </div>

              {productId !== "none" && productVariants.length > 0 && (
                <div className="space-y-1.5">
                  <Label className="text-xs">Size / Thickness Variant</Label>
                  <Select value={variantId} onValueChange={setVariantId}>
                    <SelectTrigger className="h-9 text-xs">
                      <SelectValue placeholder="Select variant..." />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">-- All / Unspecified Variant --</SelectItem>
                      {productVariants.map((v) => {
                        const vStk = getAvailableStockForProduct(productId, v.id);
                        return (
                          <SelectItem key={v.id} value={v.id}>
                            {v.size || "Std"}{v.thickness ? ` · ${v.thickness}mm` : ""} (Stock: {vStk.display.toLocaleString()})
                          </SelectItem>
                        );
                      })}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>

            {!initialTransaction && productId !== "none" && (parseFloat(quantity) || 0) > 0 && (
              <label className="inline-flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
                <input
                  type="checkbox"
                  checked={adjustStockOnSave}
                  onChange={(e) => setAdjustStockOnSave(e.target.checked)}
                  className="rounded border-border accent-sky-500"
                />
                <span>
                  {type === "IN"
                    ? "Automatically deduct this quantity from Stock Balance"
                    : "Automatically add this quantity to Stock Balance (Purchase)"}
                </span>
              </label>
            )}
          </div>

          {/* Date & Entity Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="date">Transaction Date *</Label>
              <Input 
                id="date" 
                type="date" 
                value={date}
                onChange={(e) => setDate(e.currentTarget.value)}
                required
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="entity" className="flex items-center justify-between">
                <span>Entity {isCredit ? <span className="text-rose-400">*</span> : "(Optional)"}</span>
                {isCredit && entityId === "none" && (
                  <span className="text-xs text-rose-400 flex items-center gap-1">
                    <AlertCircle className="h-3 w-3" /> Required for credit
                  </span>
                )}
              </Label>
              <Select value={entityId} onValueChange={handleEntityChange}>
                <SelectTrigger className={isCredit && entityId === "none" ? "border-rose-500" : ""}>
                  <SelectValue placeholder="Select entity" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">-- None --</SelectItem>
                  {entities.map(e => (
                    <SelectItem key={e.id} value={e.id}>
                      {e.name} ({e.type})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {partyWarning && (partyWarning.hasOverdueWarning || partyWarning.exceedsCreditLimit) && (
              <div className="sm:col-span-2 rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200 flex items-start gap-2.5">
                <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <p className="font-semibold text-rose-300">
                    Credit Warning Signal — {partyWarning.partyName}
                  </p>
                  {partyWarning.hasOverdueWarning && (
                    <p>
                      • {partyWarning.overdueCount} unpaid bill(s) exceed {partyWarning.creditPeriodDays}-day credit period (max {partyWarning.maxOverdueDays} days overdue).
                    </p>
                  )}
                  {partyWarning.exceedsCreditLimit && partyWarning.creditLimit != null && (
                    <p>
                      • Open balance ₹{partyWarning.openCreditBalance.toLocaleString("en-IN")} + this bill ₹{calcBalanceDue.toLocaleString("en-IN")} exceeds Credit Limit of ₹{partyWarning.creditLimit.toLocaleString("en-IN")}!
                    </p>
                  )}
                </div>
              </div>
            )}

            {type === "OUT" && !isContractorEntity && !isLabourCategory && (
              <div className="sm:col-span-2 flex items-center justify-between px-3 py-2 rounded-lg border border-border/60 bg-muted/20">
                <span className="text-xs text-muted-foreground flex items-center gap-2">
                  <Users className="h-3.5 w-3.5 text-amber-400" />
                  Paying contractor or staff labour charge?
                </span>
                <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeLabourDetails}
                    onChange={(e) => setIncludeLabourDetails(e.target.checked)}
                    className="rounded border-border accent-amber-500"
                  />
                  <span>Link Staff / Labour Charge</span>
                </label>
              </div>
            )}

            {showLabourChargeSection && (
              <div className="sm:col-span-2 rounded-lg border border-amber-500/35 bg-amber-500/5 p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Users className="h-4 w-4 text-amber-400" />
                    <div>
                      <p className="text-xs font-semibold text-amber-300">
                        Contractor & Staff Labour Charge
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {isContractorEntity
                          ? `Contractor detected (${selectedEntity?.name}) — select staff from DB`
                          : "Select staff member(s) & work type for this labour expense"}
                      </p>
                    </div>
                  </div>
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">
                    {activeEmployees.length} DB Staff
                  </span>
                </div>

                {/* Staff Dropdown (Searchable) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label className="text-xs">Select Staff (from DB)</Label>
                    <Select
                      value={selectedStaffIds[selectedStaffIds.length - 1] || "none"}
                      onValueChange={handlePrimaryStaffDropdown}
                    >
                      <SelectTrigger className="h-9 bg-background/70">
                        <SelectValue placeholder="Choose staff member..." />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">-- Clear / General Contractor --</SelectItem>
                        {activeEmployees.map((emp) => (
                          <SelectItem key={emp.id} value={emp.id}>
                            {emp.name}
                            {emp.designation ? ` — ${emp.designation}` : ""}
                            {emp.monthly_salary > 0 ? ` (₹${Number(emp.monthly_salary).toLocaleString("en-IN")})` : ""}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1.5">
                    <Label className="text-xs">Labour Work / Section</Label>
                    <Select
                      value={selectedLabourType || "none"}
                      onValueChange={(val) => {
                        const nextType = val === "none" ? "" : val;
                        setSelectedLabourType(nextType);
                        syncLabourNotes(selectedStaffIds, nextType, selectedEntity);
                      }}
                    >
                      <SelectTrigger className="h-9 bg-background/70">
                        <SelectValue placeholder="Select work type..." />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">-- Any Work Type --</SelectItem>
                        {LABOUR_WORK_TYPES.map((lt) => (
                          <SelectItem key={lt} value={lt}>{lt}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                {/* Quick Multi-Staff Pills from DB */}
                {activeEmployees.length > 0 ? (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                      <span>Quick Toggle Staff ({selectedStaffMembers.length} selected):</span>
                      {selectedStaffMembers.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedStaffIds([]);
                            syncLabourNotes([], selectedLabourType, selectedEntity);
                          }}
                          className="text-rose-400 hover:underline"
                        >
                          Clear Staff
                        </button>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto pr-1">
                      {activeEmployees.map((emp) => {
                        const isPicked = selectedStaffIds.includes(emp.id);
                        return (
                          <button
                            key={emp.id}
                            type="button"
                            onClick={() => toggleStaffSelection(emp.id)}
                            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium border transition-colors ${
                              isPicked
                                ? "bg-amber-500/20 text-amber-200 border-amber-500/60"
                                : "bg-background/60 text-muted-foreground border-border/70 hover:text-foreground hover:border-border"
                            }`}
                          >
                            {isPicked && <Check className="h-3 w-3 text-amber-400" />}
                            <span>{emp.name}</span>
                            {emp.designation && <span className="opacity-65">({emp.designation})</span>}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <p className="text-[11px] text-amber-300/80 bg-background/50 px-2.5 py-2 rounded border border-amber-500/20">
                    No staff records found in DB yet. Add employees under Payroll / Staff Directory to select them here.
                  </p>
                )}

                {/* One-Click Wage / Daily Labour Sheet Fillers */}
                {(selectedStaffMembers.length > 0 || savedLabourSheet) && (
                  <div className="pt-2 border-t border-amber-500/20 space-y-1.5">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                      Quick Fill Amount
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {selectedStaffMembers.some((s) => s.monthly_salary > 0) && (() => {
                        const totalSalary = selectedStaffMembers.reduce((s, e) => s + (Number(e.monthly_salary) || 0), 0);
                        const dailyRate = Math.round(totalSalary / 26);
                        return (
                          <>
                            <button
                              type="button"
                              onClick={() => applyExpenseAmount(totalSalary)}
                              className="px-2 py-1 rounded bg-background/80 border border-border text-[11px] font-mono hover:border-amber-500/50 transition-colors"
                            >
                              Full Wage/Salary: ₹{totalSalary.toLocaleString("en-IN")}
                            </button>
                            {dailyRate > 0 && (
                              <button
                                type="button"
                                onClick={() => applyExpenseAmount(dailyRate)}
                                className="px-2 py-1 rounded bg-background/80 border border-border text-[11px] font-mono hover:border-amber-500/50 transition-colors"
                              >
                                Daily (÷26): ₹{dailyRate.toLocaleString("en-IN")}
                              </button>
                            )}
                          </>
                        );
                      })()}
                      {savedLabourSheet?.sectionTotals.map((sec) => (
                        <button
                          key={sec.label}
                          type="button"
                          onClick={() => {
                            applyExpenseAmount(sec.amount);
                            if (!selectedLabourType) {
                              setSelectedLabourType(sec.label);
                              syncLabourNotes(selectedStaffIds, sec.label, selectedEntity);
                            }
                          }}
                          className="px-2 py-1 rounded bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-[11px] font-mono hover:bg-emerald-500/20 transition-colors"
                        >
                          Sheet {sec.label}: ₹{sec.amount.toLocaleString("en-IN", { maximumFractionDigits: 2 })}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
            
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="notes">Notes / Bill Reference</Label>
              <Input 
                id="notes" 
                placeholder="e.g. Invoice #2034, Plywood 18mm batch" 
                value={notes}
                onChange={(e) => {
                  setNotes(e.currentTarget.value);
                  setNotesManuallyEdited(true);
                }}
              />
            </div>
          </div>

          {/* Custom Fields Section */}
          {customFields.filter(f => f.apply_to === "BOTH" || f.apply_to === type).length > 0 && (
            <div className="pt-3 border-t space-y-3">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Custom Fields</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {customFields.filter(f => f.apply_to === "BOTH" || f.apply_to === type).map(field => (
                  <div key={field.id} className="space-y-1.5">
                    <Label htmlFor={`custom_${field.id}`}>{field.name}</Label>
                    <Input 
                      id={`custom_${field.id}`}
                      type={field.type === "number" ? "number" : "text"}
                      value={String(customData[field.id] ?? "")}
                      onChange={(e) => setCustomData({ ...customData, [field.id]: e.currentTarget.value })}
                      placeholder={`Enter ${field.name.toLowerCase()}...`}
                    />
                  </div>
                ))}
              </div>
            </div>
          )}
          
          <DialogFooter className="pt-4 border-t flex sm:justify-between items-center gap-2">
            <div className="text-xs text-muted-foreground hidden sm:block">
              {isCredit ? "Will update customer/supplier credit ledger" : "Standard cashflow entry"}
            </div>
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
              <Button 
                type="submit" 
                disabled={loading || !isFormValid()} 
                className={type === "IN" ? "bg-emerald-600 hover:bg-emerald-700 text-white" : "bg-rose-600 hover:bg-rose-700 text-white"}
              >
                {loading ? (
                  <span className="flex items-center gap-1.5">
                    <IosSpinner size="sm" className="text-white" />
                    Saving...
                  </span>
                ) : (
                  `Save ${type === "IN" ? "Income" : "Expense"}`
                )}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
