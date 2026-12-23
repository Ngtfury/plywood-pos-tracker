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
  getTransactions,
  addTransaction, 
  updateTransaction, 
  recordCreditPayment,
  getCustomFields, 
  getCompanyLiveCashBalance,
  Category, 
  Entity, 
  CustomFieldDef, 
  Transaction 
} from "@/lib/db/queries";
import { getBankAccounts, getBusinessEntities } from "@/lib/db/accounting";
import type { BankAccount, BusinessEntity } from "@/lib/db/erp";
import { useStore } from "@/store";
import { CreditCard, Calendar, AlertCircle, Wallet, Landmark } from "lucide-react";
import { IosSpinner } from "@/components/ui/IosSpinner";

interface QuickEntryModalProps {
  type: "IN" | "OUT";
  isOpen: boolean;
  onClose: () => void;
  initialTransaction?: Transaction | null;
}

export function QuickEntryModal({ type, isOpen, onClose, initialTransaction = null }: QuickEntryModalProps) {
  const [entryType, setEntryType] = useState<"IN" | "OUT">(initialTransaction?.type || type);
  const [amount, setAmount] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [entityId, setEntityId] = useState("");
  const [date, setDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [notes, setNotes] = useState("");
  const [customData, setCustomData] = useState<Record<string, string>>({});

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

  const [categories, setCategories] = useState<Category[]>([]);
  const [entities, setEntities] = useState<Entity[]>([]);
  const [businessEntities, setBusinessEntities] = useState<BusinessEntity[]>([]);
  const [txnCompanyId, setTxnCompanyId] = useState<string>("");
  const [bankAccounts, setBankAccounts] = useState<BankAccount[]>([]);
  const [customFields, setCustomFields] = useState<CustomFieldDef[]>([]);
  const [loading, setLoading] = useState(false);

  // Next-day partial credit linking when recording a cash/bank transaction
  const [openBills, setOpenBills] = useState<Transaction[]>([]);
  const [linkCreditBillId, setLinkCreditBillId] = useState<string>("NONE");
  
  const triggerRefresh = useStore(s => s.triggerRefresh);
  const refreshTrigger = useStore(s => s.refreshTrigger);
  const selectedEntityId = useStore(s => s.selectedBusinessEntityId);
  const [currentCompanyBalance, setCurrentCompanyBalance] = useState<number>(0);

  useEffect(() => {
    getCategories(entryType)
      .then((cats) => {
        setCategories(cats);
        // Only clear categoryId if user switched entryType and the current category does not exist in the new list
        if (!initialTransaction) {
          setCategoryId((prev) => (prev && cats.some((c) => c.id === prev) ? prev : ""));
        }
      })
      .catch(console.error);
    getEntities().then(setEntities).catch(console.error);
    getBusinessEntities().then(setBusinessEntities).catch(console.error);
    getCustomFields().then(setCustomFields).catch(console.error);
    getBankAccounts().then(setBankAccounts).catch(console.error);
  }, [entryType, refreshTrigger, initialTransaction]);

  // Load active company's live current balance
  useEffect(() => {
    if (!isOpen) return;
    getCompanyLiveCashBalance(txnCompanyId || selectedEntityId)
      .then((bal) => {
        setCurrentCompanyBalance(bal.currentBalance);
      })
      .catch(console.error);
  }, [isOpen, txnCompanyId, selectedEntityId, refreshTrigger]);

  // Reset form when modal opens
  useEffect(() => {
    if (isOpen) {
      setEntryType(initialTransaction?.type || type);
      setTxnCompanyId(initialTransaction?.business_entity_id || selectedEntityId || "");
      const payment = initialTransaction?.custom_data || {};
      const initialAmount = initialTransaction ? String(initialTransaction.amount) : "";
      setAmount(initialAmount);
      setCategoryId(initialTransaction?.category_id || "");
      setEntityId(initialTransaction?.entity_id || "none");
      setDate(initialTransaction?.date ? initialTransaction.date.slice(0, 10) : new Date().toISOString().split('T')[0]);
      setNotes(initialTransaction?.notes || "");
      setCustomData(initialTransaction?.custom_data || {});
      setIsCredit(false);
      setTotalBillAmount("");
      setPaidNowAmount("");
      setDueDate("");
      setCashAmount(initialTransaction ? String(payment.cash_amount ?? initialTransaction.amount) : "");
      setBankAmount(initialTransaction ? String(payment.bank_amount ?? 0) : "");
      setBankAccountId(payment.bank_account_id || "");
      setPaymentReference(payment.payment_reference || initialTransaction?.reference || "");
      setValidationError("");
      setLinkCreditBillId("NONE");
      if (initialTransaction) {
        const hasPartialAmounts =
          initialTransaction.total_amount != null &&
          initialTransaction.paid_amount != null &&
          Number(initialTransaction.paid_amount) < Number(initialTransaction.total_amount);
        const isCred =
          (initialTransaction.balance_due || 0) > 0 ||
          (initialTransaction.credit_status != null && initialTransaction.credit_status !== "PAID") ||
          hasPartialAmounts;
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
  }, [isOpen, type, refreshTrigger, initialTransaction, selectedEntityId]);

  // Load open credit bills for selected entity (for instant next-day settlement linking)
  useEffect(() => {
    if (!isOpen || initialTransaction || isCredit || !entityId || entityId === "none") {
      setOpenBills([]);
      setLinkCreditBillId("NONE");
      return;
    }
    getTransactions()
      .then((txns) => {
        const matches = txns.filter((t) => {
          if (t.entity_id !== entityId) return false;
          if (t.type !== entryType) return false;
          if (t.custom_data?.is_credit_settlement) return false;
          const total = t.total_amount != null ? Number(t.total_amount) : Number(t.amount);
          const paid = t.paid_amount != null ? Number(t.paid_amount) : Number(t.amount);
          const bal = t.balance_due != null ? Number(t.balance_due) : Math.max(0, total - paid);
          return bal > 0.005;
        });
        setOpenBills(matches);
        setLinkCreditBillId((prev) =>
          prev === "FIFO" || matches.some((m) => m.id === prev) ? prev : "NONE"
        );
      })
      .catch(() => setOpenBills([]));
  }, [isOpen, initialTransaction, isCredit, entityId, entryType, refreshTrigger]);

  useEffect(() => {
    const targetStr = isCredit ? paidNowAmount : amount;
    if (paymentMode === "cash_only") {
      setCashAmount(targetStr);
      setBankAmount("0");
      if (!initialTransaction) {
        setBankAccountId("");
        setPaymentReference("");
      }
    } else if (paymentMode === "bank_transfer_only") {
      setCashAmount("0");
      setBankAmount(targetStr);
    }
  }, [amount, paidNowAmount, isCredit, paymentMode, initialTransaction]);

  const calcTotal = isCredit ? (parseFloat(totalBillAmount) || 0) : (parseFloat(amount) || 0);
  const calcPaid = isCredit ? (parseFloat(paidNowAmount) || 0) : calcTotal;
  const calcBalanceDue = Math.max(0, calcTotal - calcPaid);
  const receivedCash = parseFloat(cashAmount) || 0;
  const receivedBank = parseFloat(bankAmount) || 0;
  const receivedBreakdownTotal = receivedCash + receivedBank;
  const activeAmount = isCredit ? calcPaid : (parseFloat(amount) || 0);
  const selectedBankAccount = bankAccounts.find((bank) => bank.id === bankAccountId);

  // Live balance calculation: ONLY cash portion alters Cash-in-Hand!
  const projectedCashBalance = entryType === "IN"
    ? currentCompanyBalance + receivedCash
    : currentCompanyBalance - receivedCash;
  const totalBankBalance = bankAccounts.filter((b) => b.is_active).reduce((s, b) => s + (Number(b.current_balance) || 0), 0);
  const selectedBankLiveBalance = Number(selectedBankAccount?.current_balance || 0);
  const projectedSelectedBankBalance = entryType === "IN"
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
    if (!categoryId && !initialTransaction) {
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
        alert(`Cash Amount and Bank Transfer Amount must equal Total Amount ${entryType === "IN" ? "Received" : "Paid"} (₹${activeAmount.toLocaleString("en-IN", { minimumFractionDigits: 2 })}).`);
        return;
      }
      if (receivedBank > 0 && !bankAccountId) {
        setValidationError(`Select the ${entryType === "IN" ? "receiving" : "paying"} bank account for the bank transfer.`);
        return;
      }
    }
    
    setLoading(true);
    try {
      if (isCredit) {
        const total = parseFloat(totalBillAmount) || 0;
        const paid = parseFloat(paidNowAmount) || 0;
        const balance = Math.max(0, total - paid);
        const status: 'PAID' | 'PARTIAL' | 'UNPAID' = balance <= 0 ? 'PAID' : (paid > 0 ? 'PARTIAL' : 'UNPAID');

        const transaction = {
          id: initialTransaction?.id,
          type: entryType,
          amount: paid, // actual immediate cashflow
          total_amount: total,
          paid_amount: paid,
          balance_due: balance,
          credit_status: status,
          due_date: dueDate ? dueDate + "T23:59:59Z" : null,
          date: date + "T12:00:00Z",
          category_id: categoryId,
          entity_id: entityId === "none" ? null : entityId,
          business_entity_id: txnCompanyId || selectedEntityId || initialTransaction?.business_entity_id || null,
          product_id: null,
          quantity: null,
          description: null,
          notes,
          custom_data: {
            ...customData,
            payment_method: paid > 0 ? paymentMode : null,
            cash_amount: paid > 0 ? receivedCash : 0,
            bank_amount: paid > 0 ? receivedBank : 0,
            bank_account_id: (paid > 0 && receivedBank > 0) ? bankAccountId : null,
            payment_reference: (paid > 0 && paymentReference) ? paymentReference : null,
          },
        };
        if (initialTransaction) {
          await updateTransaction({ ...initialTransaction, ...transaction } as Transaction);
        } else {
          await addTransaction(transaction);
        }
      } else if (!initialTransaction && entityId !== "none" && linkCreditBillId !== "NONE") {
        // Next-day cash/bank payment linked directly against an open credit bill!
        const amt = parseFloat(amount) || 0;
        await recordCreditPayment({
          entity_id: entityId,
          amount: amt,
          payment_type: entryType,
          transaction_id: linkCreditBillId === "FIFO" ? null : linkCreditBillId,
          payment_date: date + "T12:00:00Z",
          notes: notes || undefined,
          category_id: categoryId || null,
          business_entity_id: txnCompanyId || selectedEntityId || null,
          custom_data: {
            ...customData,
            payment_method: paymentMode,
            cash_amount: receivedCash,
            bank_amount: receivedBank,
            bank_account_id: receivedBank > 0 ? bankAccountId : null,
            payment_reference: paymentReference || null,
          },
        });
      } else {
        const amt = parseFloat(amount) || 0;
        const transaction = {
          id: initialTransaction?.id,
          type: entryType,
          amount: amt,
          total_amount: amt,
          paid_amount: amt,
          balance_due: 0,
          credit_status: 'PAID' as const,
          due_date: null,
          date: date + "T12:00:00Z",
          category_id: categoryId || initialTransaction?.category_id || "",
          entity_id: entityId === "none" ? null : entityId,
          business_entity_id: txnCompanyId || selectedEntityId || initialTransaction?.business_entity_id || null,
          product_id: null,
          quantity: null,
          description: null,
          notes,
          custom_data: {
            ...customData,
            payment_method: paymentMode,
            cash_amount: receivedCash,
            bank_amount: receivedBank,
            bank_account_id: receivedBank > 0 ? bankAccountId : null,
            payment_reference: paymentReference || null,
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
    } catch (error) {
      console.error("Failed to add transaction", error);
    } finally {
      setLoading(false);
    }
  };

  const getValidationHint = (): string | null => {
    if (!categoryId && !initialTransaction) return "Select a category to save.";
    if (isCredit) {
      const total = parseFloat(totalBillAmount) || 0;
      const paid = parseFloat(paidNowAmount) || 0;
      if (total <= 0) return "Enter a valid total bill amount.";
      if (entityId === "none") return "Select an entity for credit tracking.";
      if (paid < 0 || paid > total) return "Paid upfront cannot exceed total bill.";
      if (paid > 0) {
        if (Math.abs(receivedBreakdownTotal - paid) > 0.005) return `Cash + Bank must equal ₹${paid.toLocaleString("en-IN")}.`;
        if (receivedBank > 0 && !bankAccountId) return "Select a bank account for the bank transfer.";
      }
      return null;
    }
    const amt = parseFloat(amount) || 0;
    if (amt <= 0) return "Enter an amount greater than 0.";
    if (Math.abs(receivedBreakdownTotal - amt) > 0.005) return `Cash + Bank must equal ₹${amt.toLocaleString("en-IN")}.`;
    if (receivedBank > 0 && !bankAccountId) return "Select a bank account for the bank transfer.";
    return null;
  };

  const isFormValid = () => getValidationHint() === null;

  const renderPaymentModeSection = (targetAmount: number, isUpfront = false) => (
    <div className={`rounded-lg border p-3.5 space-y-3 ${
      entryType === "IN" 
        ? "border-emerald-500/30 bg-emerald-500/5" 
        : "border-rose-500/30 bg-rose-500/5"
    }`}>
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <Label className="font-semibold">
            {isUpfront 
              ? (entryType === "IN" ? "Upfront Receipt Mode" : "Upfront Payment Mode") 
              : (entryType === "IN" ? "Receipt Mode" : "Payment Mode")}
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
          <Label htmlFor="cashAmount">{entryType === "IN" ? "Cash Amount (₹)" : "Cash Paid (₹)"}</Label>
          <Input
            id="cashAmount"
            type="number"
            min="0"
            step="0.01"
            value={cashAmount}
            onChange={(e) => {
              const val = e.currentTarget.value;
              setCashAmount(val);
              if (paymentMode === "cash_only") {
                if (isCredit) setPaidNowAmount(val);
                else setAmount(val);
              }
            }}
          />
        </div>
      )}
      {paymentMode !== "cash_only" && (
        <div className="space-y-2">
          <Label htmlFor="bankAmount">{entryType === "IN" ? "Bank Transfer Amount (₹)" : "Bank Paid (₹)"}</Label>
          <Input
            id="bankAmount"
            type="number"
            min="0"
            step="0.01"
            value={bankAmount}
            onChange={(e) => {
              const val = e.currentTarget.value;
              setBankAmount(val);
              if (paymentMode === "bank_transfer_only") {
                if (isCredit) setPaidNowAmount(val);
                else setAmount(val);
              }
            }}
          />
        </div>
      )}
      {receivedBank > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label>{entryType === "IN" ? "Deposit Bank Account *" : "Bank Account *"}</Label>
            <Select value={bankAccountId} onValueChange={handleBankAccountChange}>
              <SelectTrigger>
                <SelectValue placeholder={`Select ${entryType === "IN" ? "receiving" : "paying"} bank`} />
              </SelectTrigger>
              <SelectContent>
                {bankAccounts.filter((bank) => bank.is_active).map((bank) => (
                  <SelectItem key={bank.id} value={bank.id}>
                    {bank.bank_name} • A/c: {bank.account_no}{bank.branch_name ? ` (${bank.branch_name})` : ""}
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
              {entryType === "OUT" && (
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
        Allocated: ₹{receivedBreakdownTotal.toLocaleString("en-IN", { minimumFractionDigits: 2 })} / {entryType === "IN" ? (isUpfront ? "Received Upfront" : "Received") : (isUpfront ? "Paid Upfront" : "Paid")}: ₹{targetAmount.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
      </div>
    </div>
  );

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-[620px] max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center justify-between pr-6">
            <span>{initialTransaction ? "Edit" : "Quick"} {entryType === "IN" ? "Income" : "Expense"}</span>
            <span className="text-xs px-2.5 py-1 rounded-full bg-muted font-normal text-muted-foreground">
              {entryType === "IN" ? "Sales / Cash Receipt" : "Purchase / Bill Payment"}
            </span>
          </DialogTitle>
        </DialogHeader>
        
        <form onSubmit={handleSubmit} className="flex flex-col gap-4 py-2">
          {initialTransaction && (
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-muted/60 border border-border">
                <button
                  type="button"
                  onClick={() => setEntryType("IN")}
                  className={`py-1.5 px-3 rounded-md text-xs font-semibold transition-all cursor-pointer ${
                    entryType === "IN"
                      ? "bg-emerald-600 text-white shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Income (IN)
                </button>
                <button
                  type="button"
                  onClick={() => setEntryType("OUT")}
                  className={`py-1.5 px-3 rounded-md text-xs font-semibold transition-all cursor-pointer ${
                    entryType === "OUT"
                      ? "bg-rose-600 text-white shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Expense (OUT)
                </button>
              </div>
              {businessEntities.length > 0 && (
                <div className="space-y-1">
                  <Label className="text-xs text-muted-foreground">Company / Business Entity</Label>
                  <Select value={txnCompanyId} onValueChange={setTxnCompanyId}>
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue placeholder="Select company" />
                    </SelectTrigger>
                    <SelectContent>
                      {businessEntities.filter((b) => b.is_active !== false).map((b) => (
                        <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>
          )}
          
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
                  <span className={entryType === "IN" ? "text-emerald-400 font-semibold" : "text-rose-400 font-semibold"}>
                    {entryType === "IN" ? "+" : "-"}₹{receivedCash.toLocaleString("en-IN", { maximumFractionDigits: 2 })}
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
                    {selectedBankAccount
                      ? `${selectedBankAccount.bank_name} (${selectedBankAccount.account_no})`
                      : `Bank Balance (${bankAccounts.filter((b) => b.is_active).length})`}
                  </span>
                </span>
                <span className="font-mono font-bold text-blue-400 shrink-0">
                  ₹{(selectedBankAccount ? selectedBankLiveBalance : totalBankBalance).toLocaleString("en-IN", { maximumFractionDigits: 2 })}
                </span>
              </div>
              {receivedBank > 0 && selectedBankAccount ? (
                <div className="flex items-center justify-end gap-1.5 font-mono text-[11px] mt-1 pt-1 border-t border-border/50">
                  <span className={entryType === "IN" ? "text-emerald-400 font-semibold" : "text-rose-400 font-semibold"}>
                    {entryType === "IN" ? "+" : "-"}₹{receivedBank.toLocaleString("en-IN", { maximumFractionDigits: 2 })}
                  </span>
                  <span className="text-muted-foreground">→</span>
                  <span className={`font-bold ${projectedSelectedBankBalance >= 0 ? "text-foreground" : "text-rose-400"}`}>
                    ₹{projectedSelectedBankBalance.toLocaleString("en-IN", { maximumFractionDigits: 2 })}
                  </span>
                </div>
              ) : (
                <div className="text-[10px] text-muted-foreground mt-1 truncate">
                  {bankAccounts.filter((b) => b.is_active).length > 0
                    ? bankAccounts.filter((b) => b.is_active).map((b) => `${b.bank_name} (${b.account_no}${b.branch_name ? ` - ${b.branch_name}` : ""}): ₹${Number(b.current_balance || 0).toLocaleString("en-IN")}`).join(" • ")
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
                  {entryType === "IN" ? "Customer will pay remaining amount later" : "We will pay balance to supplier later"}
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
                  <Label htmlFor="category">Category {initialTransaction ? "(Optional)" : "*"}</Label>
                  <Select value={categoryId} onValueChange={setCategoryId}>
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
                  <Label htmlFor="category">Category {initialTransaction ? "(Optional)" : "*"}</Label>
                  <Select value={categoryId} onValueChange={setCategoryId}>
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
                    <span>100% Credit — No upfront {entryType === "IN" ? "cash or bank received" : "cash or bank paid"}.</span>
                  </div>
                  <span className="font-semibold text-amber-500 font-mono">
                    ₹{calcTotal.toLocaleString("en-IN", { minimumFractionDigits: 2 })} Due
                  </span>
                </div>
              )}
            </div>
          )}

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
              <Select value={entityId} onValueChange={setEntityId}>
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
            
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="notes">Notes / Bill Reference</Label>
              <Input 
                id="notes" 
                placeholder="e.g. Invoice #2034, Plywood 18mm batch" 
                value={notes}
                onChange={(e) => setNotes(e.currentTarget.value)}
              />
            </div>
          </div>

          {/* Open Credit Bill Linker for Next-Day Cash / Bank Settlements */}
          {!initialTransaction && !isCredit && openBills.length > 0 && (
            <div className="p-3.5 rounded-lg border border-amber-500/40 bg-amber-500/10 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-amber-300 flex items-center gap-1.5">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  Open Credit Balance Found ({openBills.length} bill{openBills.length === 1 ? "" : "s"})
                </span>
                <span className="font-mono font-bold text-amber-300">
                  Total Due: ₹{openBills.reduce((s, b) => s + (Number(b.balance_due) || 0), 0).toLocaleString("en-IN")}
                </span>
              </div>
              <Select value={linkCreditBillId} onValueChange={setLinkCreditBillId}>
                <SelectTrigger className="h-8 text-xs bg-background border-amber-500/30">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="NONE">Standalone transaction (do not link to credit)</SelectItem>
                  <SelectItem value="FIFO">Auto-settle oldest open bill(s) first (FIFO)</SelectItem>
                  {openBills.map((b) => (
                    <SelectItem key={b.id} value={b.id}>
                      Bill {new Date(b.date).toLocaleDateString()} — Due: ₹{Number(b.balance_due || 0).toLocaleString("en-IN")}{b.notes ? ` (${b.notes.slice(0, 28)})` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {linkCreditBillId !== "NONE" && (
                <p className="text-[11px] text-emerald-300">
                  Saving will reduce the selected bill&apos;s Balance Due and record the installment in Credits automatically.
                </p>
              )}
            </div>
          )}

          {/* Custom Fields Section */}
          {customFields.filter(f => f.apply_to === "BOTH" || f.apply_to === entryType).length > 0 && (
            <div className="pt-3 border-t space-y-3">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Custom Fields</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {customFields.filter(f => f.apply_to === "BOTH" || f.apply_to === entryType).map(field => (
                  <div key={field.id} className="space-y-1.5">
                    <Label htmlFor={`custom_${field.id}`}>{field.name}</Label>
                    <Input 
                      id={`custom_${field.id}`}
                      type={field.type === "number" ? "number" : "text"}
                      value={customData[field.id] || ""}
                      onChange={(e) => setCustomData({ ...customData, [field.id]: e.currentTarget.value })}
                      placeholder={`Enter ${field.name.toLowerCase()}...`}
                    />
                  </div>
                ))}
              </div>
            </div>
          )}
          
          <DialogFooter className="pt-4 border-t flex sm:justify-between items-center gap-2">
            <div className="text-xs text-muted-foreground">
              {getValidationHint() ? (
                <span className="text-amber-400 font-medium">{getValidationHint()}</span>
              ) : isCredit ? (
                "Will update customer/supplier credit ledger"
              ) : linkCreditBillId !== "NONE" ? (
                <span className="text-emerald-400">Will settle linked open credit bill</span>
              ) : (
                "Standard cashflow entry"
              )}
            </div>
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
              <Button 
                type="submit" 
                disabled={loading || !isFormValid()} 
                className={entryType === "IN" ? "bg-emerald-600 hover:bg-emerald-700 text-white" : "bg-rose-600 hover:bg-rose-700 text-white"}
              >
                {loading ? (
                  <span className="flex items-center gap-1.5">
                    <IosSpinner size="sm" className="text-white" />
                    Saving...
                  </span>
                ) : (
                  `Save ${entryType === "IN" ? "Income" : "Expense"}`
                )}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
