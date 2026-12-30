import { localDay } from "@/lib/dates";
import { useState, useEffect } from "react";
import { useStore } from "@/store";
import { IosLoadingView, IosSpinner } from "@/components/ui/IosSpinner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  Users, Landmark, BookOpen, PlusCircle, Lock, Pencil, Scale, Trash2, Search,
} from "lucide-react";
import type { Employee, Partner, BankAccount, Account, BusinessEntity, UnitOfMeasurement } from "@/lib/db/erp";
import {
  getEmployees,
  upsertEmployee,
  deleteEmployee,
  getPartners,
  upsertPartner,
  deletePartner,
  getBankAccounts,
  upsertBankAccount,
  deleteBankAccount,
  getAccounts,
  upsertAccount,
  deleteAccount,
} from "@/lib/db/accounting";
import { 
  getBusinessEntities, 
  getUnitsOfMeasurement, 
  upsertUnitOfMeasurement, 
  deleteUnitOfMeasurement 
} from "@/lib/db/inventory";

type MasterTab = "EMPLOYEES" | "PARTNERS" | "BANKS" | "ACCOUNTS" | "UNITS";

export function Masters() {
  const refreshTrigger = useStore((s) => s.refreshTrigger);
  const triggerRefresh = useStore((s) => s.triggerRefresh);

  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<MasterTab>("EMPLOYEES");
  const [searchQuery, setSearchQuery] = useState("");

  // Data
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [partners, setPartners] = useState<Partner[]>([]);
  const [bankAccounts, setBankAccounts] = useState<BankAccount[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [businessEntities, setBusinessEntities] = useState<BusinessEntity[]>([]);
  const [units, setUnits] = useState<UnitOfMeasurement[]>([]);

  // Employee Dialog
  const [empModalOpen, setEmpModalOpen] = useState(false);
  const [empForm, setEmpForm] = useState<Partial<Employee>>({});
  const [empSaving, setEmpSaving] = useState(false);

  // Partner Dialog
  const [ptrModalOpen, setPtrModalOpen] = useState(false);
  const [ptrForm, setPtrForm] = useState<Partial<Partner>>({});
  const [ptrSaving, setPtrSaving] = useState(false);

  // Bank Dialog
  const [bankModalOpen, setBankModalOpen] = useState(false);
  const [bankForm, setBankForm] = useState<Partial<BankAccount>>({});
  const [bankSaving, setBankSaving] = useState(false);

  // Account Dialog
  const [accModalOpen, setAccModalOpen] = useState(false);
  const [accForm, setAccForm] = useState<Partial<Account>>({});
  const [accSaving, setAccSaving] = useState(false);

  // Unit of Measurement Dialog
  const [unitModalOpen, setUnitModalOpen] = useState(false);
  const [unitForm, setUnitForm] = useState<Partial<UnitOfMeasurement>>({});
  const [unitSaving, setUnitSaving] = useState(false);

  const loadData = () => {
    setLoading(true);
    Promise.all([
      getEmployees(),
      getPartners(),
      getBankAccounts(),
      getAccounts(),
      getBusinessEntities(),
      getUnitsOfMeasurement(),
    ])
      .then(([empList, ptrList, bnkList, accList, beList, unitList]) => {
        setEmployees(empList);
        setPartners(ptrList);
        setBankAccounts(bnkList);
        setAccounts(accList);
        setBusinessEntities(beList);
        setUnits(unitList);
      })
      .catch(console.error)
      .finally(() => setLoading(false));
  };

  useEffect(loadData, [refreshTrigger]);

  // Employee Handlers
  const handleSaveEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!empForm.name?.trim()) return;
    setEmpSaving(true);
    try {
      const existing = employees.find(x => x.id === empForm.id);
      await upsertEmployee(empForm, existing);
      triggerRefresh();
      setEmpModalOpen(false);
    } catch (err: any) {
      alert("Error: " + err.message);
    } finally {
      setEmpSaving(false);
    }
  };

  // Partner Handlers
  const handleSavePartner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ptrForm.name?.trim()) return;
    setPtrSaving(true);
    try {
      const existing = partners.find(x => x.id === ptrForm.id);
      await upsertPartner(ptrForm, existing);
      triggerRefresh();
      setPtrModalOpen(false);
    } catch (err: any) {
      alert("Error: " + err.message);
    } finally {
      setPtrSaving(false);
    }
  };

  // Bank Handlers
  const handleSaveBank = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bankForm.bank_name?.trim() || !bankForm.account_no?.trim()) return;
    setBankSaving(true);
    try {
      const existing = bankAccounts.find(x => x.id === bankForm.id);
      await upsertBankAccount(bankForm, existing);
      const bnkList = await getBankAccounts();
      setBankAccounts(bnkList);
      triggerRefresh();
      setBankModalOpen(false);
    } catch (err: any) {
      alert("Error: " + err.message);
    } finally {
      setBankSaving(false);
    }
  };

  const handleDeleteBank = async (bank: BankAccount) => {
    if (!window.confirm(`Remove bank account "${bank.bank_name} (${bank.account_no})"?`)) {
      return;
    }

    try {
      await deleteBankAccount(bank.id, false);
      const bnkList = await getBankAccounts();
      setBankAccounts(bnkList);
      triggerRefresh();
    } catch (err: any) {
      const force = window.confirm(
        `${err?.message || "This bank account has financial history."}\n\nForce delete this bank account and remove its imported bank statements?`
      );
      if (!force) return;
      try {
        await deleteBankAccount(bank.id, true);
        const bnkList = await getBankAccounts();
        setBankAccounts(bnkList);
        triggerRefresh();
      } catch (forceErr: any) {
        alert("Failed to delete bank account: " + (forceErr?.message || forceErr));
      }
    }
  };

  const handleDeleteEmployee = async (emp: Employee) => {
    if (!window.confirm(`Delete employee "${emp.name}"?`)) return;
    try {
      await deleteEmployee(emp.id);
      setEmployees(await getEmployees());
      triggerRefresh();
    } catch (err: any) {
      alert("Failed to delete employee: " + (err?.message || err));
    }
  };

  const handleDeletePartner = async (ptr: Partner) => {
    if (!window.confirm(`Delete partner "${ptr.name}"?`)) return;
    try {
      await deletePartner(ptr.id);
      setPartners(await getPartners());
      triggerRefresh();
    } catch (err: any) {
      alert("Failed to delete partner: " + (err?.message || err));
    }
  };

  const handleDeleteAccount = async (acc: Account) => {
    if (acc.is_system) {
      alert("Protected core system accounts cannot be deleted.");
      return;
    }
    if (!window.confirm(`Delete ledger account "${acc.name}"?`)) return;
    try {
      await deleteAccount(acc.id);
      setAccounts(await getAccounts());
      triggerRefresh();
    } catch (err: any) {
      alert("Failed to delete account: " + (err?.message || err));
    }
  };

  // Account Handlers
  const handleSaveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accForm.name?.trim() || !accForm.account_type) return;
    setAccSaving(true);
    try {
      const existing = accounts.find(x => x.id === accForm.id);
      await upsertAccount(accForm, existing);
      triggerRefresh();
      setAccModalOpen(false);
    } catch (err: any) {
      alert("Error: " + err.message);
    } finally {
      setAccSaving(false);
    }
  };

  // Unit of Measurement Handlers
  const handleSaveUnit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!unitForm.name?.trim() || !unitForm.abbreviation?.trim()) {
      alert("Unit Name and Abbreviation are required.");
      return;
    }
    const factor = Number(unitForm.conversion_factor);
    if (isNaN(factor) || factor <= 0) {
      alert("Conversion factor must be a positive number.");
      return;
    }

    setUnitSaving(true);
    try {
      const existing = units.find(x => x.id === unitForm.id);
      await upsertUnitOfMeasurement(unitForm, existing);
      triggerRefresh();
      setUnitModalOpen(false);
    } catch (err: any) {
      alert("Error saving unit: " + (err.message || err));
    } finally {
      setUnitSaving(false);
    }
  };

  const handleDeleteUnit = async (id: string, name: string) => {
    if (!window.confirm(`Delete unit "${name}"? Historical transactions will retain their recorded unit text.`)) return;
    try {
      await deleteUnitOfMeasurement(id);
      triggerRefresh();
    } catch (err: any) {
      alert("Error deleting unit: " + (err.message || err));
    }
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <div>
          <h2 className="text-3xl font-bold tracking-tight">Enterprise Masters Setup</h2>
        </div>
        <IosLoadingView text="Loading master configurations..." minHeight="360px" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-3xl font-bold tracking-tight">Enterprise Masters Setup</h2>
          <p className="text-muted-foreground mt-1">
            Maintain employee rosters, partners, bank accounts, Chart of Accounts, and Units of Measurement.
          </p>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b pb-2">
        <Button
          size="sm"
          variant={activeTab === "EMPLOYEES" ? "default" : "outline"}
          onClick={() => setActiveTab("EMPLOYEES")}
          className="h-8 text-xs cursor-pointer font-medium"
        >
          <Users className="h-3.5 w-3.5 mr-1.5" /> Employees &amp; Staff ({employees.length})
        </Button>
        <Button
          size="sm"
          variant={activeTab === "PARTNERS" ? "default" : "outline"}
          onClick={() => setActiveTab("PARTNERS")}
          className="h-8 text-xs cursor-pointer font-medium"
        >
          <Users className="h-3.5 w-3.5 mr-1.5" /> Partners &amp; Directors ({partners.length})
        </Button>
        <Button
          size="sm"
          variant={activeTab === "BANKS" ? "default" : "outline"}
          onClick={() => setActiveTab("BANKS")}
          className="h-8 text-xs cursor-pointer font-medium"
        >
          <Landmark className="h-3.5 w-3.5 mr-1.5" /> Bank Accounts ({bankAccounts.length})
        </Button>
        <Button
          size="sm"
          variant={activeTab === "ACCOUNTS" ? "default" : "outline"}
          onClick={() => setActiveTab("ACCOUNTS")}
          className="h-8 text-xs cursor-pointer font-medium"
        >
          <BookOpen className="h-3.5 w-3.5 mr-1.5" /> Chart of Accounts ({accounts.length})
        </Button>
        <Button
          size="sm"
          variant={activeTab === "UNITS" ? "default" : "outline"}
          onClick={() => setActiveTab("UNITS")}
          className="h-8 text-xs cursor-pointer font-medium"
        >
          <Scale className="h-3.5 w-3.5 mr-1.5" /> Units of Measurement ({units.length})
        </Button>
      </div>

      {/* Search Bar */}
      <div className="relative max-w-md">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search employees, partners, banks, accounts, or units..."
          className="pl-9 h-9 text-sm"
        />
      </div>

      {/* 1. EMPLOYEES TAB */}
      {activeTab === "EMPLOYEES" && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Employee Roster</CardTitle>
              <CardDescription>Salary payees and designations for factory and office payroll.</CardDescription>
            </div>
            <Button
              onClick={() => {
                setEmpForm({ name: "", designation: "", phone: "", monthly_salary: 0, join_date: localDay(), is_active: true });
                setEmpModalOpen(true);
              }}
              className="bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer h-8 text-xs"
            >
              <PlusCircle className="h-3.5 w-3.5 mr-1.5" /> Add Employee
            </Button>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Designation</TableHead>
                  <TableHead>Phone</TableHead>
                  <TableHead>Joining Date</TableHead>
                  <TableHead>Bank Account No</TableHead>
                  <TableHead>IFSC</TableHead>
                  <TableHead className="text-right">Monthly Salary (₹)</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {employees.filter((emp) => {
                  const q = searchQuery.trim().toLowerCase();
                  if (!q) return true;
                  return [emp.name, emp.designation, emp.phone].filter(Boolean).join(" ").toLowerCase().includes(q);
                }).map((emp) => (
                  <TableRow key={emp.id} className="hover:bg-muted/40">
                    <TableCell className="font-semibold text-xs">{emp.name}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{emp.designation || "Staff"}</TableCell>
                    <TableCell className="text-xs">{emp.phone || "—"}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{emp.join_date || "—"}</TableCell>
                    <TableCell className="text-xs font-mono text-muted-foreground">{emp.bank_account_no || "—"}</TableCell>
                    <TableCell className="text-xs font-mono text-muted-foreground">{emp.ifsc || "—"}</TableCell>
                    <TableCell className="text-right text-xs font-bold text-blue-400">
                      ₹{Number(emp.monthly_salary).toLocaleString()}
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className={emp.is_active ? "border-emerald-500 text-emerald-400" : ""}>
                        {emp.is_active ? "ACTIVE" : "INACTIVE"}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => {
                          setEmpForm({ ...emp });
                          setEmpModalOpen(true);
                        }}
                        className="h-7 w-7 text-muted-foreground hover:text-foreground cursor-pointer"
                        title="Edit employee"
                      >
                        <Pencil className="h-3.5 w-3.5 text-blue-400" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handleDeleteEmployee(emp)}
                        className="h-7 w-7 text-muted-foreground hover:text-rose-400 cursor-pointer"
                        title="Delete employee"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* 2. PARTNERS TAB */}
      {activeTab === "PARTNERS" && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Partners &amp; Directors Master</CardTitle>
              <CardDescription>Capital accounts, profit share, remuneration, and partner drawings.</CardDescription>
            </div>
            <Button
              onClick={() => {
                setPtrForm({ name: "", phone: "", address: "", monthly_remun: 0, profit_share_pct: 0, is_active: true });
                setPtrModalOpen(true);
              }}
              className="bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer h-8 text-xs"
            >
              <PlusCircle className="h-3.5 w-3.5 mr-1.5" /> Add Partner
            </Button>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Phone</TableHead>
                  <TableHead className="text-right">Monthly Remun (₹)</TableHead>
                  <TableHead className="text-right">Profit Share (%)</TableHead>
                  <TableHead>Address</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {partners.filter((ptr) => {
                  const q = searchQuery.trim().toLowerCase();
                  if (!q) return true;
                  return [ptr.name, ptr.phone, ptr.address].filter(Boolean).join(" ").toLowerCase().includes(q);
                }).map((ptr) => (
                  <TableRow key={ptr.id} className="hover:bg-muted/40">
                    <TableCell className="font-semibold text-xs">{ptr.name}</TableCell>
                    <TableCell className="text-xs">{ptr.phone || "—"}</TableCell>
                    <TableCell className="text-right text-xs font-semibold text-purple-400">
                      ₹{Number(ptr.monthly_remun || 0).toLocaleString()}
                    </TableCell>
                    <TableCell className="text-right text-xs font-mono">
                      {ptr.profit_share_pct != null ? `${ptr.profit_share_pct}%` : "—"}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">{ptr.address || "—"}</TableCell>
                    <TableCell>
                      <Badge variant="outline" className={ptr.is_active ? "border-purple-500 text-purple-400" : ""}>
                        {ptr.is_active ? "ACTIVE" : "INACTIVE"}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => {
                          setPtrForm({ ...ptr });
                          setPtrModalOpen(true);
                        }}
                        className="h-7 w-7 text-muted-foreground hover:text-foreground cursor-pointer"
                        title="Edit partner"
                      >
                        <Pencil className="h-3.5 w-3.5 text-blue-400" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handleDeletePartner(ptr)}
                        className="h-7 w-7 text-muted-foreground hover:text-rose-400 cursor-pointer"
                        title="Delete partner"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* 3. BANK ACCOUNTS TAB */}
      {activeTab === "BANKS" && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Commercial Bank Accounts</CardTitle>
              <CardDescription>Accounts linked to business entities for statement reconciliation.</CardDescription>
            </div>
            <Button
              onClick={() => {
                setBankForm({
                  bank_name: "",
                  account_no: "",
                  ifsc: "",
                  branch_name: "",
                  opening_balance: 0,
                  business_entity_id: businessEntities[0]?.id || null,
                  is_active: true,
                });
                setBankModalOpen(true);
              }}
              className="bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer h-8 text-xs"
            >
              <PlusCircle className="h-3.5 w-3.5 mr-1.5" /> Add Bank Account
            </Button>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Bank Name</TableHead>
                  <TableHead>Account Number</TableHead>
                  <TableHead>IFSC Code</TableHead>
                  <TableHead>Branch</TableHead>
                  <TableHead>Operating Entity</TableHead>
                  <TableHead className="text-right">Opening Balance (₹)</TableHead>
                  <TableHead className="text-right">Current Balance (₹)</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {bankAccounts.filter((b) => {
                  const q = searchQuery.trim().toLowerCase();
                  if (!q) return true;
                  return [b.bank_name, b.account_no, b.ifsc, b.branch_name].filter(Boolean).join(" ").toLowerCase().includes(q);
                }).map((b) => (
                  <TableRow key={b.id} className="hover:bg-muted/40">
                    <TableCell className="font-semibold text-xs">{b.bank_name}</TableCell>
                    <TableCell className="font-mono text-xs">{b.account_no}</TableCell>
                    <TableCell className="font-mono text-xs text-muted-foreground">{b.ifsc || "—"}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{b.branch_name || "—"}</TableCell>
                    <TableCell className="text-xs">{b.business_entity_name || "All Entities"}</TableCell>
                    <TableCell className="text-right text-xs font-bold text-emerald-400">
                      ₹{Number(b.opening_balance).toLocaleString()}
                    </TableCell>
                    <TableCell className="text-right text-xs font-bold text-blue-400">
                      ₹{Number(b.current_balance).toLocaleString()}
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className={b.is_active ? "border-emerald-500 text-emerald-400" : ""}>
                        {b.is_active ? "ACTIVE" : "INACTIVE"}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => {
                          setBankForm({ ...b });
                          setBankModalOpen(true);
                        }}
                        className="h-7 w-7 text-muted-foreground hover:text-foreground cursor-pointer"
                        title="Edit bank account"
                      >
                        <Pencil className="h-3.5 w-3.5 text-blue-400" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handleDeleteBank(b)}
                        className="h-7 w-7 text-muted-foreground hover:text-rose-400 cursor-pointer"
                        title="Remove bank account"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* 4. CHART OF ACCOUNTS TAB */}
      {activeTab === "ACCOUNTS" && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Chart of Accounts (General Ledger)</CardTitle>
              <CardDescription>Asset, Liability, Equity, Income, and Expense classifications.</CardDescription>
            </div>
            <Button
              onClick={() => {
                setAccForm({ name: "", account_type: "expense", sub_type: "opex", is_active: true, is_system: false });
                setAccModalOpen(true);
              }}
              className="bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer h-8 text-xs"
            >
              <PlusCircle className="h-3.5 w-3.5 mr-1.5" /> Add Account
            </Button>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Account Name</TableHead>
                  <TableHead>Category / Type</TableHead>
                  <TableHead>Sub-Type</TableHead>
                  <TableHead>System Account</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {accounts.filter((acc) => {
                  const q = searchQuery.trim().toLowerCase();
                  if (!q) return true;
                  return [acc.name, acc.account_type, acc.sub_type].filter(Boolean).join(" ").toLowerCase().includes(q);
                }).map((acc) => (
                  <TableRow key={acc.id} className="hover:bg-muted/40">
                    <TableCell className="font-semibold text-xs flex items-center gap-2">
                      {acc.is_system && <Lock className="h-3 w-3 text-muted-foreground" />}
                      <span>{acc.name}</span>
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant="outline"
                        className={
                          acc.account_type === "asset"
                            ? "border-blue-500 text-blue-400"
                            : acc.account_type === "liability"
                            ? "border-rose-500 text-rose-400"
                            : acc.account_type === "income"
                            ? "border-emerald-500 text-emerald-400"
                            : "border-amber-500 text-amber-400"
                        }
                      >
                        {acc.account_type.toUpperCase()}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground font-mono">{acc.sub_type || "—"}</TableCell>
                    <TableCell>
                      {acc.is_system ? (
                        <span className="text-[10px] text-muted-foreground">Protected Core</span>
                      ) : (
                        <span className="text-[10px] text-emerald-400">Custom Account</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className={acc.is_active ? "border-emerald-500 text-emerald-400" : ""}>
                        {acc.is_active ? "ACTIVE" : "INACTIVE"}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => {
                          setAccForm({ ...acc });
                          setAccModalOpen(true);
                        }}
                        className="h-7 w-7 text-muted-foreground hover:text-foreground cursor-pointer"
                        title="Edit account details"
                      >
                        <Pencil className="h-3.5 w-3.5 text-blue-400" />
                      </Button>
                      {!acc.is_system && (
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => handleDeleteAccount(acc)}
                          className="h-7 w-7 text-muted-foreground hover:text-rose-400 cursor-pointer"
                          title="Delete custom account"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* 5. UNITS OF MEASUREMENT TAB */}
      {activeTab === "UNITS" && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Units of Measurement Master</CardTitle>
              <CardDescription>
                Configure standard trade units (sheets, sqft, sqm, pieces, kg, litres) and conversion factors.
              </CardDescription>
            </div>
            <Button
              onClick={() => {
                setUnitForm({
                  name: "",
                  abbreviation: "",
                  conversion_factor: 1.0,
                  base_unit: "pieces",
                  description: "",
                  is_active: true,
                });
                setUnitModalOpen(true);
              }}
              className="bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer h-8 text-xs"
            >
              <PlusCircle className="h-3.5 w-3.5 mr-1.5" /> Add Unit
            </Button>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="p-3 rounded-lg border border-blue-900/40 bg-blue-950/20 text-xs text-blue-300">
              <span className="font-semibold">Financial &amp; Quantity Protection: </span>
              Modifying conversion factors updates the master configuration for future operations and does not silently rewrite historical invoice lines or posted stock transactions.
            </div>

            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Unit Name</TableHead>
                  <TableHead>Abbreviation</TableHead>
                  <TableHead className="text-right">Conversion Factor</TableHead>
                  <TableHead>Base Comparison Unit</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {units.filter((u) => {
                  const q = searchQuery.trim().toLowerCase();
                  if (!q) return true;
                  return [u.name, u.abbreviation, u.base_unit, u.description].filter(Boolean).join(" ").toLowerCase().includes(q);
                }).map((u) => (
                  <TableRow key={u.id} className="hover:bg-muted/40">
                    <TableCell className="font-semibold text-xs">{u.name}</TableCell>
                    <TableCell className="font-mono text-xs">{u.abbreviation}</TableCell>
                    <TableCell className="text-right font-mono text-xs font-semibold text-emerald-400">
                      {Number(u.conversion_factor).toFixed(4)}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">{u.base_unit || "—"}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{u.description || "—"}</TableCell>
                    <TableCell>
                      <Badge variant="outline" className={u.is_active ? "border-emerald-500 text-emerald-400" : ""}>
                        {u.is_active ? "ACTIVE" : "INACTIVE"}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => {
                            setUnitForm({ ...u });
                            setUnitModalOpen(true);
                          }}
                          className="h-7 w-7 text-muted-foreground hover:text-foreground cursor-pointer"
                          title="Edit unit configuration"
                        >
                          <Pencil className="h-3.5 w-3.5 text-blue-400" />
                        </Button>
                        {!["uom_sheets", "uom_pieces", "uom_sqft"].includes(u.id) && (
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => handleDeleteUnit(u.id, u.name)}
                            className="h-7 w-7 text-muted-foreground hover:text-destructive cursor-pointer"
                            title="Delete custom unit"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* Employee Modal */}
      <Dialog open={empModalOpen} onOpenChange={setEmpModalOpen}>
        <DialogContent className="sm:max-w-[480px]">
          <form onSubmit={handleSaveEmployee}>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Pencil className="h-5 w-5 text-emerald-400" />
                {empForm.id ? `Edit Employee: ${empForm.name}` : "Add Employee"}
              </DialogTitle>
              <DialogDescription>
                Maintain designations, joining dates, and payroll account credentials.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3 py-3 text-xs">
              <div className="space-y-1">
                <Label className="text-xs">Full Name *</Label>
                <Input
                  value={empForm.name || ""}
                  onChange={(e) => setEmpForm({ ...empForm, name: e.target.value })}
                  required
                  className="h-8 text-xs"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">Designation</Label>
                  <Input
                    placeholder="e.g. Press Operator"
                    value={empForm.designation || ""}
                    onChange={(e) => setEmpForm({ ...empForm, designation: e.target.value })}
                    className="h-8 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Phone</Label>
                  <Input
                    value={empForm.phone || ""}
                    onChange={(e) => setEmpForm({ ...empForm, phone: e.target.value })}
                    className="h-8 text-xs"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">Salary (₹)</Label>
                  <Input
                    type="number"
                    value={empForm.monthly_salary ?? ""}
                    onChange={(e) => setEmpForm({ ...empForm, monthly_salary: parseFloat(e.target.value) || 0 })}
                    className="h-8 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Date of Joining</Label>
                  <Input
                    type="date"
                    value={empForm.join_date || ""}
                    onChange={(e) => setEmpForm({ ...empForm, join_date: e.target.value })}
                    className="h-8 text-xs"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">Bank Account #</Label>
                  <Input
                    value={empForm.bank_account_no || ""}
                    onChange={(e) => setEmpForm({ ...empForm, bank_account_no: e.target.value })}
                    className="h-8 text-xs font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">IFSC Code</Label>
                  <Input
                    value={empForm.ifsc || ""}
                    onChange={(e) => setEmpForm({ ...empForm, ifsc: e.target.value.toUpperCase() })}
                    className="h-8 text-xs font-mono uppercase"
                  />
                </div>
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEmpModalOpen(false)} className="h-8 text-xs">
                Cancel
              </Button>
              <Button type="submit" disabled={empSaving || !empForm.name?.trim()} className="bg-emerald-600 hover:bg-emerald-500 text-white h-8 text-xs cursor-pointer">
                {empSaving ? "Saving..." : "Save Employee"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Partner Modal */}
      <Dialog open={ptrModalOpen} onOpenChange={setPtrModalOpen}>
        <DialogContent className="sm:max-w-[460px]">
          <form onSubmit={handleSavePartner}>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Pencil className="h-5 w-5 text-emerald-400" />
                {ptrForm.id ? `Edit Partner: ${ptrForm.name}` : "Add Partner"}
              </DialogTitle>
              <DialogDescription>
                Configure remuneration entitlement, drawings, and profit distribution share.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3 py-3 text-xs">
              <div className="space-y-1">
                <Label className="text-xs">Partner Name *</Label>
                <Input
                  value={ptrForm.name || ""}
                  onChange={(e) => setPtrForm({ ...ptrForm, name: e.target.value })}
                  required
                  className="h-8 text-xs"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">Monthly Remuneration (₹)</Label>
                  <Input
                    type="number"
                    value={ptrForm.monthly_remun ?? ""}
                    onChange={(e) => setPtrForm({ ...ptrForm, monthly_remun: parseFloat(e.target.value) || 0 })}
                    className="h-8 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Profit Share Percentage (%)</Label>
                  <Input
                    type="number"
                    step="0.01"
                    placeholder="e.g. 50"
                    value={ptrForm.profit_share_pct ?? ""}
                    onChange={(e) => setPtrForm({ ...ptrForm, profit_share_pct: parseFloat(e.target.value) || 0 })}
                    className="h-8 text-xs font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">Phone</Label>
                  <Input
                    value={ptrForm.phone || ""}
                    onChange={(e) => setPtrForm({ ...ptrForm, phone: e.target.value })}
                    className="h-8 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Address</Label>
                  <Input
                    value={ptrForm.address || ""}
                    onChange={(e) => setPtrForm({ ...ptrForm, address: e.target.value })}
                    className="h-8 text-xs"
                  />
                </div>
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setPtrModalOpen(false)} className="h-8 text-xs">
                Cancel
              </Button>
              <Button type="submit" disabled={ptrSaving || !ptrForm.name?.trim()} className="bg-emerald-600 hover:bg-emerald-500 text-white h-8 text-xs cursor-pointer">
                {ptrSaving ? "Saving..." : "Save Partner"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Bank Account Modal */}
      <Dialog open={bankModalOpen} onOpenChange={setBankModalOpen}>
        <DialogContent className="sm:max-w-[460px]">
          <form onSubmit={handleSaveBank}>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Pencil className="h-5 w-5 text-emerald-400" />
                {bankForm.id ? `Edit Bank Account: ${bankForm.bank_name}` : "Add Bank Account"}
              </DialogTitle>
              <DialogDescription>
                Commercial bank accounts linked to operating companies for reconciliation.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3 py-3 text-xs">
              <div className="space-y-1">
                <Label className="text-xs">Operating Entity</Label>
                <Select
                  value={bankForm.business_entity_id || "none"}
                  onValueChange={(val) => setBankForm({ ...bankForm, business_entity_id: val === "none" ? null : val })}
                >
                  <SelectTrigger className="h-8 text-xs">
                    <SelectValue placeholder="Select Entity (Optional)" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">-- General / All Entities --</SelectItem>
                    {businessEntities.map((be) => (
                      <SelectItem key={be.id} value={be.id}>
                        {be.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">Bank Name *</Label>
                  <Input
                    placeholder="e.g. HDFC Bank"
                    value={bankForm.bank_name || ""}
                    onChange={(e) => setBankForm({ ...bankForm, bank_name: e.target.value })}
                    required
                    className="h-8 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Account No *</Label>
                  <Input
                    value={bankForm.account_no || ""}
                    onChange={(e) => setBankForm({ ...bankForm, account_no: e.target.value })}
                    required
                    className="h-8 text-xs font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">IFSC Code</Label>
                  <Input
                    value={bankForm.ifsc || ""}
                    onChange={(e) => setBankForm({ ...bankForm, ifsc: e.target.value.toUpperCase() })}
                    className="h-8 text-xs font-mono uppercase"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Branch Name</Label>
                  <Input
                    value={bankForm.branch_name || ""}
                    onChange={(e) => setBankForm({ ...bankForm, branch_name: e.target.value })}
                    className="h-8 text-xs"
                  />
                </div>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Opening Balance (₹)</Label>
                <Input
                  type="number"
                  value={bankForm.opening_balance ?? ""}
                  onChange={(e) => setBankForm({ ...bankForm, opening_balance: parseFloat(e.target.value) || 0 })}
                  className="h-8 text-xs font-bold text-emerald-400"
                />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setBankModalOpen(false)} className="h-8 text-xs">
                Cancel
              </Button>
              <Button type="submit" disabled={bankSaving || !bankForm.bank_name?.trim() || !bankForm.account_no?.trim()} className="bg-emerald-600 hover:bg-emerald-500 text-white h-8 text-xs cursor-pointer">
                {bankSaving ? (
                  <span className="flex items-center gap-1.5">
                    <IosSpinner size="sm" className="text-white" />
                    Saving...
                  </span>
                ) : (
                  bankForm.id ? "Save Changes" : "Save Bank Account"
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Account Modal */}
      <Dialog open={accModalOpen} onOpenChange={setAccModalOpen}>
        <DialogContent className="sm:max-w-[440px]">
          <form onSubmit={handleSaveAccount}>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Pencil className="h-5 w-5 text-emerald-400" />
                {accForm.id ? `Edit Account: ${accForm.name}` : "Add Ledger Account"}
              </DialogTitle>
              <DialogDescription>
                {accForm.is_system 
                  ? "Core system accounts are protected. You can customize the account label and active status."
                  : "General ledger account classifications for double-entry bookkeeping."}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3 py-3 text-xs">
              <div className="space-y-1">
                <Label className="text-xs">Account Name *</Label>
                <Input
                  placeholder="e.g. Factory Boiler Fuel"
                  value={accForm.name || ""}
                  onChange={(e) => setAccForm({ ...accForm, name: e.target.value })}
                  required
                  className="h-8 text-xs"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">Account Type *</Label>
                  <Select
                    value={accForm.account_type || "expense"}
                    onValueChange={(val: any) => setAccForm({ ...accForm, account_type: val })}
                    disabled={accForm.is_system}
                  >
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="asset">Asset</SelectItem>
                      <SelectItem value="liability">Liability</SelectItem>
                      <SelectItem value="income">Income</SelectItem>
                      <SelectItem value="expense">Expense</SelectItem>
                      <SelectItem value="equity">Equity</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Sub-Type Tag</Label>
                  <Input
                    placeholder="e.g. opex, cogs"
                    value={accForm.sub_type || ""}
                    onChange={(e) => setAccForm({ ...accForm, sub_type: e.target.value })}
                    className="h-8 text-xs font-mono"
                  />
                </div>
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setAccModalOpen(false)} className="h-8 text-xs">
                Cancel
              </Button>
              <Button type="submit" disabled={accSaving || !accForm.name?.trim()} className="bg-emerald-600 hover:bg-emerald-500 text-white h-8 text-xs cursor-pointer">
                {accSaving ? (
                  <span className="flex items-center gap-1.5">
                    <IosSpinner size="sm" className="text-white" />
                    Saving...
                  </span>
                ) : (
                  accForm.id ? "Save Changes" : "Save Account"
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Unit of Measurement Modal */}
      <Dialog open={unitModalOpen} onOpenChange={setUnitModalOpen}>
        <DialogContent className="sm:max-w-[460px]">
          <form onSubmit={handleSaveUnit}>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Pencil className="h-5 w-5 text-emerald-400" />
                {unitForm.id ? `Edit Unit: ${unitForm.name}` : "Add Unit of Measurement"}
              </DialogTitle>
              <DialogDescription>
                Define conversion ratios and unit abbreviations. Changes update configuration only and preserve historical transaction quantities.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3 py-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">Unit Name *</Label>
                  <Input
                    placeholder="e.g. Square Meters"
                    value={unitForm.name || ""}
                    onChange={(e) => setUnitForm({ ...unitForm, name: e.target.value })}
                    required
                    className="h-8 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Abbreviation / Symbol *</Label>
                  <Input
                    placeholder="e.g. sqm or sqft"
                    value={unitForm.abbreviation || ""}
                    onChange={(e) => setUnitForm({ ...unitForm, abbreviation: e.target.value.toLowerCase() })}
                    required
                    className="h-8 text-xs font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">Conversion Factor *</Label>
                  <Input
                    type="number"
                    step="0.0001"
                    placeholder="e.g. 0.0929"
                    value={unitForm.conversion_factor ?? ""}
                    onChange={(e) => setUnitForm({ ...unitForm, conversion_factor: parseFloat(e.target.value) || 0 })}
                    required
                    min="0.000001"
                    className="h-8 text-xs font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Base Unit</Label>
                  <Input
                    placeholder="e.g. sqft or pieces"
                    value={unitForm.base_unit || ""}
                    onChange={(e) => setUnitForm({ ...unitForm, base_unit: e.target.value })}
                    className="h-8 text-xs font-mono"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <Label className="text-xs">Description / Usage</Label>
                <Input
                  placeholder="e.g. Standard billing unit for export veneer"
                  value={unitForm.description || ""}
                  onChange={(e) => setUnitForm({ ...unitForm, description: e.target.value })}
                  className="h-8 text-xs"
                />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setUnitModalOpen(false)} className="h-8 text-xs">
                Cancel
              </Button>
              <Button 
                type="submit" 
                disabled={unitSaving || !unitForm.name?.trim() || !unitForm.abbreviation?.trim()}
                className="bg-emerald-600 hover:bg-emerald-500 text-white h-8 text-xs cursor-pointer"
              >
                {unitSaving ? (
                  <span className="flex items-center gap-1.5">
                    <IosSpinner size="sm" className="text-white" />
                    Saving...
                  </span>
                ) : (
                  unitForm.id ? "Save Changes" : "Create Unit"
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
