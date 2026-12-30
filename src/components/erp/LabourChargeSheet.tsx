import { localDay } from "@/lib/dates";
import { useState, useEffect, useMemo } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { PlusCircle, Trash2, Save, Printer, CheckCircle2 } from "lucide-react";
import { getErpSettings, saveErpSetting } from "@/lib/db/inventory";

const PRESS_RATE_MAP: Record<string, number> = {
  "12MM": 1.25,
  "12MMCHEQ": 1.33,
  "16MM": 1.28,
  "38KG": 1.33,
  "46KG": 1.37,
  "18MM": 1.37,
  "19MM": 1.4,
  "18MMCHEQ": 1.4,
  "46KGCHEQ": 1.4,
};

const CORE_RATE_MAP: Record<string, number> = {
  "12MM": 0.25,
  "12MMCHEQ": 0.25,
  "38KG": 0.25,
  "16MM": 0.27,
  "18MM": 0.27,
  "19MM": 0.27,
  "46KGCHEQ": 0.27,
};

const FINISHING_RATE_MAP: Record<string, number> = {
  "12MM": 0.5,
  "12MMCHEQ": 0.5,
  "16MM": 0.5,
  "38KG": 0.5,
  "18MM": 0.52,
  "19MM": 0.52,
  "46KGCHEQ": 0.52,
};

interface PressRow {
  id: string;
  cluster: "MYNA DAY" | "MYNA NIGHT" | "JITHU";
  item: string;
  boards: number;
  rate: number;
}

interface StaffRow {
  id: string;
  name: string;
  stdRate: number;
  otHours: number;
}

interface LabourSheetState {
  indoPeelingTon: number;
  indoOpenTon: number;
  indoCloseTon: number;
  indoUnsizeTon: number;
  sansPeelingTon: number;
  sansOpenTon: number;
  sansCloseTon: number;
  pressRows: PressRow[];
  coreFilmDay: number;
  coreFilmNight: number;
  coreFilmNew: number;
  loadingQty: number;
  loadingRate: number;
  ibrSteamLoad: number;
  ibrNoSteamLoad: number;
  ibrExtra: number;
  dryerCleaning: number;
  wasteAmount: number;
  unloadingAmount: number;
  staffRows: StaffRow[];
}

function defaultState(): LabourSheetState {
  return {
    indoPeelingTon: 0,
    indoOpenTon: 0,
    indoCloseTon: 0,
    indoUnsizeTon: 0,
    sansPeelingTon: 0,
    sansOpenTon: 0,
    sansCloseTon: 0,
    pressRows: [
      { id: "pr_1", cluster: "MYNA DAY", item: "12MM", boards: 0, rate: 1.25 },
      { id: "pr_2", cluster: "MYNA DAY", item: "12MMCHEQ", boards: 0, rate: 1.33 },
      { id: "pr_3", cluster: "MYNA DAY", item: "38KG", boards: 0, rate: 1.33 },
      { id: "pr_4", cluster: "JITHU", item: "12MM", boards: 0, rate: 1.25 },
    ],
    coreFilmDay: 0,
    coreFilmNight: 0,
    coreFilmNew: 0,
    loadingQty: 0,
    loadingRate: 110,
    ibrSteamLoad: 0,
    ibrNoSteamLoad: 0,
    ibrExtra: 0,
    dryerCleaning: 2500,
    wasteAmount: 0,
    unloadingAmount: 0,
    staffRows: [
      { id: "st_1", name: "BABU", stdRate: 7100, otHours: 0 },
      { id: "st_2", name: "RANJAN", stdRate: 7300, otHours: 0 },
      { id: "st_3", name: "CHKRA", stdRate: 7300, otHours: 0 },
      { id: "st_4", name: "SILLU", stdRate: 5000, otHours: 0 },
      { id: "st_5", name: "RAMESH", stdRate: 7100, otHours: 0 },
      { id: "st_6", name: "OP 2", stdRate: 20100, otHours: 0 },
      { id: "st_7", name: "MONTU", stdRate: 6100, otHours: 0 },
      { id: "st_8", name: "ANIL", stdRate: 6300, otHours: 0 },
      { id: "st_9", name: "LOTON", stdRate: 7000, otHours: 0 },
    ],
  };
}

export function LabourChargeSheet() {
  const [sheetDate, setSheetDate] = useState(() => localDay());
  const [data, setData] = useState<LabourSheetState>(defaultState);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState("");

  useEffect(() => {
    getErpSettings()
      .then((settings) => {
        const raw = settings[`labour_sheet_${sheetDate}`];
        if (raw) {
          try {
            setData({ ...defaultState(), ...JSON.parse(raw) });
          } catch {
            setData(defaultState());
          }
        } else {
          setData(defaultState());
        }
      })
      .catch(console.error);
  }, [sheetDate]);

  const totals = useMemo(() => {
    const indoNetTon = Math.max(0, data.indoPeelingTon + data.indoOpenTon - data.indoCloseTon);
    const peelingTotal = indoNetTon * 560 + data.indoUnsizeTon * 660;

    const sansNetTon = Math.max(0, data.sansPeelingTon + data.sansOpenTon - data.sansCloseTon);
    const sansTotal = sansNetTon * 600;

    let pressMynaTotal = 0;
    let pressJithuTotal = 0;
    let coreCuttingTotal = (data.coreFilmDay + data.coreFilmNight + data.coreFilmNew) * 90;
    let finishingTotal = data.loadingQty * data.loadingRate;

    for (const r of data.pressRows) {
      const sqft = (Number(r.boards) || 0) * 32;
      const amt = sqft * (Number(r.rate) || 0);
      if (r.cluster === "JITHU") pressJithuTotal += amt;
      else pressMynaTotal += amt;

      const cRate = CORE_RATE_MAP[r.item] ?? 0.25;
      coreCuttingTotal += sqft * cRate;

      const fRate = FINISHING_RATE_MAP[r.item] ?? 0.5;
      finishingTotal += sqft * fRate;
    }

    const ibrTotal = data.ibrSteamLoad * 105 + data.ibrNoSteamLoad * 50 + data.ibrExtra;
    const dryerTotal = data.dryerCleaning;

    const staffTotal = data.staffRows.reduce((s, st) => {
      const hrRate = st.stdRate / 6 / 12;
      return s + st.stdRate + (st.otHours || 0) * hrRate;
    }, 0);

    const grandTotal =
      peelingTotal +
      pressMynaTotal +
      pressJithuTotal +
      coreCuttingTotal +
      finishingTotal +
      dryerTotal +
      staffTotal +
      sansTotal +
      ibrTotal +
      data.wasteAmount +
      data.unloadingAmount;

    return {
      indoNetTon,
      sansNetTon,
      peelingTotal,
      pressMynaTotal,
      pressJithuTotal,
      coreCuttingTotal,
      finishingTotal,
      dryerTotal,
      staffTotal,
      sansTotal,
      ibrTotal,
      grandTotal,
    };
  }, [data]);

  const handleSave = async () => {
    setSaving(true);
    setSavedMsg("");
    try {
      await saveErpSetting(`labour_sheet_${sheetDate}`, JSON.stringify(data));
      setSavedMsg(`Saved labour sheet for ${sheetDate}`);
    } catch (err: any) {
      alert("Failed to save labour sheet: " + (err?.message || err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="print-report space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Label className="text-xs font-semibold">Sheet Date:</Label>
          <Input
            type="date"
            value={sheetDate}
            onChange={(e) => setSheetDate(e.target.value)}
            className="h-8 w-40 text-xs"
          />
          {savedMsg && (
            <span className="text-xs text-emerald-400 flex items-center gap-1">
              <CheckCircle2 className="h-3.5 w-3.5" /> {savedMsg}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => window.print()} className="h-8 text-xs cursor-pointer">
            <Printer className="h-3.5 w-3.5 mr-1.5" /> Print Sheet
          </Button>
          <Button
            size="sm"
            disabled={saving}
            onClick={handleSave}
            className="bg-emerald-600 hover:bg-emerald-500 text-white h-8 text-xs cursor-pointer"
          >
            <Save className="h-3.5 w-3.5 mr-1.5" /> {saving ? "Saving..." : "Save Labour Sheet"}
          </Button>
        </div>
      </div>

      {/* Sheet2 Summary Cards */}
      <Card className="border-amber-500/30 bg-amber-950/10">
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Total Labour Summary (Sheet 2)</CardTitle>
          <CardDescription>Auto-calculated from Peeling, Press (Myna &amp; Jithu), Core Cutting, Finishing, Dryer, IBR, and Staff OT.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3 text-xs">
            {[
              ["PEELING", totals.peelingTotal],
              ["PRESS MYNA", totals.pressMynaTotal],
              ["PRESS JITHU", totals.pressJithuTotal],
              ["CORE CUTTING", totals.coreCuttingTotal],
              ["FINISHING", totals.finishingTotal],
              ["DRYER", totals.dryerTotal],
              ["STAFF", totals.staffTotal],
              ["SANS PEELING", totals.sansTotal],
              ["IBR / BOILER", totals.ibrTotal],
              ["WASTE", data.wasteAmount],
              ["UNLOADING", data.unloadingAmount],
            ].map(([label, val]) => (
              <div key={String(label)} className="p-2.5 rounded-lg border bg-background/70">
                <div className="text-[10px] text-muted-foreground">{label}</div>
                <div className="font-mono font-bold text-sm mt-0.5">
                  ₹{Number(val).toLocaleString("en-IN", { maximumFractionDigits: 2 })}
                </div>
              </div>
            ))}
            <div className="p-2.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10">
              <div className="text-[10px] text-emerald-400 font-semibold">GRAND TOTAL LABOUR</div>
              <div className="font-mono font-black text-base text-emerald-400 mt-0.5">
                ₹{totals.grandTotal.toLocaleString("en-IN", { maximumFractionDigits: 2 })}
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Press Section (Myna Day/Night & Jithu) */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between pb-2">
          <div>
            <CardTitle className="text-sm">Press Production &amp; Labour (Myna &amp; Jithu)</CardTitle>
            <CardDescription className="text-xs">Boards × 32 Sq.Ft × Item Rate (also drives Core Cutting &amp; Finishing labour)</CardDescription>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              setData((prev) => ({
                ...prev,
                pressRows: [
                  ...prev.pressRows,
                  { id: `pr_${Date.now()}`, cluster: "MYNA DAY", item: "12MM", boards: 0, rate: 1.25 },
                ],
              }))
            }
            className="h-7 text-xs cursor-pointer"
          >
            <PlusCircle className="h-3.5 w-3.5 mr-1" /> Add Press Row
          </Button>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Cluster / Bank</TableHead>
                <TableHead>Item / Spec</TableHead>
                <TableHead className="text-right">Boards (Pcs)</TableHead>
                <TableHead className="text-right">Sq. Feet</TableHead>
                <TableHead className="text-right">Press Rate</TableHead>
                <TableHead className="text-right">Press Total (₹)</TableHead>
                <TableHead className="w-10"></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.pressRows.map((row) => {
                const sqft = (Number(row.boards) || 0) * 32;
                const total = sqft * (Number(row.rate) || 0);
                return (
                  <TableRow key={row.id}>
                    <TableCell>
                      <select
                        value={row.cluster}
                        onChange={(e) =>
                          setData((prev) => ({
                            ...prev,
                            pressRows: prev.pressRows.map((r) =>
                              r.id === row.id ? { ...r, cluster: e.target.value as PressRow["cluster"] } : r
                            ),
                          }))
                        }
                        className="h-8 rounded border bg-background px-2 text-xs"
                      >
                        <option value="MYNA DAY">MYNA DAY</option>
                        <option value="MYNA NIGHT">MYNA NIGHT</option>
                        <option value="JITHU">JITHU</option>
                      </select>
                    </TableCell>
                    <TableCell>
                      <select
                        value={row.item}
                        onChange={(e) => {
                          const it = e.target.value;
                          const rt = PRESS_RATE_MAP[it] ?? 1.25;
                          setData((prev) => ({
                            ...prev,
                            pressRows: prev.pressRows.map((r) =>
                              r.id === row.id ? { ...r, item: it, rate: rt } : r
                            ),
                          }));
                        }}
                        className="h-8 rounded border bg-background px-2 text-xs font-mono"
                      >
                        {Object.keys(PRESS_RATE_MAP).map((k) => (
                          <option key={k} value={k}>{k}</option>
                        ))}
                      </select>
                    </TableCell>
                    <TableCell className="text-right">
                      <Input
                        type="number"
                        value={row.boards || ""}
                        onChange={(e) => {
                          const val = parseFloat(e.target.value) || 0;
                          setData((prev) => ({
                            ...prev,
                            pressRows: prev.pressRows.map((r) => (r.id === row.id ? { ...r, boards: val } : r)),
                          }));
                        }}
                        className="h-8 w-24 text-right text-xs font-mono ml-auto"
                      />
                    </TableCell>
                    <TableCell className="text-right font-mono text-xs">{sqft.toLocaleString()}</TableCell>
                    <TableCell className="text-right">
                      <Input
                        type="number"
                        step="0.01"
                        value={row.rate}
                        onChange={(e) => {
                          const val = parseFloat(e.target.value) || 0;
                          setData((prev) => ({
                            ...prev,
                            pressRows: prev.pressRows.map((r) => (r.id === row.id ? { ...r, rate: val } : r)),
                          }));
                        }}
                        className="h-8 w-20 text-right text-xs font-mono ml-auto"
                      />
                    </TableCell>
                    <TableCell className="text-right font-mono font-bold text-xs text-emerald-400">
                      ₹{total.toLocaleString("en-IN", { maximumFractionDigits: 2 })}
                    </TableCell>
                    <TableCell>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-rose-400"
                        onClick={() =>
                          setData((prev) => ({
                            ...prev,
                            pressRows: prev.pressRows.filter((r) => r.id !== row.id),
                          }))
                        }
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Peeling, IBR, Core Film, Loading, Dryer, Waste */}
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Peeling (Indo &amp; Sans) &amp; Extras</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-3 text-xs">
            <div className="space-y-1">
              <Label className="text-[11px]">Indo Peeling (Ton)</Label>
              <Input type="number" step="0.01" value={data.indoPeelingTon || ""} onChange={(e) => setData({ ...data, indoPeelingTon: parseFloat(e.target.value) || 0 })} className="h-8 text-xs" />
            </div>
            <div className="space-y-1">
              <Label className="text-[11px]">Indo Open / Close (Ton)</Label>
              <div className="flex gap-1.5">
                <Input placeholder="Open" type="number" step="0.01" value={data.indoOpenTon || ""} onChange={(e) => setData({ ...data, indoOpenTon: parseFloat(e.target.value) || 0 })} className="h-8 text-xs" />
                <Input placeholder="Close" type="number" step="0.01" value={data.indoCloseTon || ""} onChange={(e) => setData({ ...data, indoCloseTon: parseFloat(e.target.value) || 0 })} className="h-8 text-xs" />
              </div>
            </div>
            <div className="space-y-1">
              <Label className="text-[11px]">Sans Peeling (Ton @ ₹600)</Label>
              <Input type="number" step="0.01" value={data.sansPeelingTon || ""} onChange={(e) => setData({ ...data, sansPeelingTon: parseFloat(e.target.value) || 0 })} className="h-8 text-xs" />
            </div>
            <div className="space-y-1">
              <Label className="text-[11px]">Core Film Qty (Day / Night / New @ ₹90)</Label>
              <div className="flex gap-1">
                <Input type="number" placeholder="D" value={data.coreFilmDay || ""} onChange={(e) => setData({ ...data, coreFilmDay: parseFloat(e.target.value) || 0 })} className="h-8 text-xs" />
                <Input type="number" placeholder="N" value={data.coreFilmNight || ""} onChange={(e) => setData({ ...data, coreFilmNight: parseFloat(e.target.value) || 0 })} className="h-8 text-xs" />
                <Input type="number" placeholder="New" value={data.coreFilmNew || ""} onChange={(e) => setData({ ...data, coreFilmNew: parseFloat(e.target.value) || 0 })} className="h-8 text-xs" />
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">IBR Boiler, Finishing Loading, Dryer &amp; Waste</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-3 text-xs">
            <div className="space-y-1">
              <Label className="text-[11px]">IBR Steam / No-Steam Loads</Label>
              <div className="flex gap-1.5">
                <Input placeholder="Steam" type="number" value={data.ibrSteamLoad || ""} onChange={(e) => setData({ ...data, ibrSteamLoad: parseFloat(e.target.value) || 0 })} className="h-8 text-xs" />
                <Input placeholder="NoStm" type="number" value={data.ibrNoSteamLoad || ""} onChange={(e) => setData({ ...data, ibrNoSteamLoad: parseFloat(e.target.value) || 0 })} className="h-8 text-xs" />
              </div>
            </div>
            <div className="space-y-1">
              <Label className="text-[11px]">IBR Extra + Dryer Cleaning (₹)</Label>
              <div className="flex gap-1.5">
                <Input placeholder="IBR Ext" type="number" value={data.ibrExtra || ""} onChange={(e) => setData({ ...data, ibrExtra: parseFloat(e.target.value) || 0 })} className="h-8 text-xs" />
                <Input placeholder="Dryer" type="number" value={data.dryerCleaning || ""} onChange={(e) => setData({ ...data, dryerCleaning: parseFloat(e.target.value) || 0 })} className="h-8 text-xs" />
              </div>
            </div>
            <div className="space-y-1">
              <Label className="text-[11px]">Finishing Loading Qty (@ ₹110)</Label>
              <Input type="number" step="0.01" value={data.loadingQty || ""} onChange={(e) => setData({ ...data, loadingQty: parseFloat(e.target.value) || 0 })} className="h-8 text-xs" />
            </div>
            <div className="space-y-1">
              <Label className="text-[11px]">Waste / Unloading (₹)</Label>
              <div className="flex gap-1.5">
                <Input placeholder="Waste" type="number" value={data.wasteAmount || ""} onChange={(e) => setData({ ...data, wasteAmount: parseFloat(e.target.value) || 0 })} className="h-8 text-xs" />
                <Input placeholder="Unload" type="number" value={data.unloadingAmount || ""} onChange={(e) => setData({ ...data, unloadingAmount: parseFloat(e.target.value) || 0 })} className="h-8 text-xs" />
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Staff Attendance & OT */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between pb-2">
          <CardTitle className="text-sm">Staff Wages &amp; OT Hours</CardTitle>
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              setData((prev) => ({
                ...prev,
                staffRows: [...prev.staffRows, { id: `st_${Date.now()}`, name: "", stdRate: 0, otHours: 0 }],
              }))
            }
            className="h-7 text-xs cursor-pointer"
          >
            <PlusCircle className="h-3.5 w-3.5 mr-1" /> Add Staff
          </Button>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead className="text-right">Std Rate (₹)</TableHead>
                <TableHead className="text-right">OT Hours</TableHead>
                <TableHead className="text-right">OT Rate / Hr</TableHead>
                <TableHead className="text-right">Total (₹)</TableHead>
                <TableHead className="w-10"></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.staffRows.map((st) => {
                const hrRate = st.stdRate / 6 / 12;
                const total = st.stdRate + (st.otHours || 0) * hrRate;
                return (
                  <TableRow key={st.id}>
                    <TableCell>
                      <Input
                        value={st.name}
                        onChange={(e) =>
                          setData((prev) => ({
                            ...prev,
                            staffRows: prev.staffRows.map((r) => (r.id === st.id ? { ...r, name: e.target.value } : r)),
                          }))
                        }
                        className="h-7 text-xs w-36"
                      />
                    </TableCell>
                    <TableCell className="text-right">
                      <Input
                        type="number"
                        value={st.stdRate || ""}
                        onChange={(e) => {
                          const val = parseFloat(e.target.value) || 0;
                          setData((prev) => ({
                            ...prev,
                            staffRows: prev.staffRows.map((r) => (r.id === st.id ? { ...r, stdRate: val } : r)),
                          }));
                        }}
                        className="h-7 w-24 text-right text-xs font-mono ml-auto"
                      />
                    </TableCell>
                    <TableCell className="text-right">
                      <Input
                        type="number"
                        value={st.otHours || ""}
                        onChange={(e) => {
                          const val = parseFloat(e.target.value) || 0;
                          setData((prev) => ({
                            ...prev,
                            staffRows: prev.staffRows.map((r) => (r.id === st.id ? { ...r, otHours: val } : r)),
                          }));
                        }}
                        className="h-7 w-20 text-right text-xs font-mono ml-auto"
                      />
                    </TableCell>
                    <TableCell className="text-right font-mono text-xs text-muted-foreground">
                      ₹{hrRate.toFixed(2)}
                    </TableCell>
                    <TableCell className="text-right font-mono font-bold text-xs text-emerald-400">
                      ₹{total.toLocaleString("en-IN", { maximumFractionDigits: 2 })}
                    </TableCell>
                    <TableCell>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-rose-400"
                        onClick={() =>
                          setData((prev) => ({
                            ...prev,
                            staffRows: prev.staffRows.filter((r) => r.id !== st.id),
                          }))
                        }
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
