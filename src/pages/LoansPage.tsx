// 📁 safesight/src/pages/LoansPage.tsx
// Loans: money lent to / borrowed from people and companies. Each entry is a row in the money
// ledger (cash_transactions, source loan), so it shows in Cashflow too.
import { useState, useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { useCachedState } from "@/hooks/useCachedState";
import { usePermissions } from "@/hooks/usePermissions";
import {
  addLoanParty, addLoanTxn, deleteLoanParty, deleteMoney, loadLoanParties, loadLoanTxns,
  type LoanParty, type LoanTxn as LedgerTxn,
} from "@/lib/moneyData";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "@/hooks/use-toast";
import {
  ArrowLeft, Plus, Trash2, Building2, Lock, User, Users,
  ArrowDownLeft, ArrowUpRight, Wallet, FileSpreadsheet,
} from "lucide-react";

type Direction = "taken" | "given";
type Mode = "Cash" | "GPay";
type PartyType = "person" | "company";

type PartyBalance = LoanParty;
type LoanTxn = LedgerTxn;

const toDateInputValue = (d: Date) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};
const getToday = () => toDateInputValue(new Date());

const inr = (n: number) =>
  `₹${Math.abs(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** How to describe a party balance in words + colour */
const balanceInfo = (b: number) => {
  if (b > 0.004) return { label: "Owes us", cls: "text-green-600", chip: "border-green-200 bg-green-50 text-green-700" };
  if (b < -0.004) return { label: "We owe", cls: "text-red-600", chip: "border-red-200 bg-red-50 text-red-700" };
  return { label: "Settled", cls: "text-gray-500", chip: "border-gray-200 bg-gray-50 text-gray-600" };
};

const emptyPartyForm = () => ({ name: "", type: "person" as PartyType, phone: "", notes: "" });
const emptyTxnForm = () => ({ date: getToday(), amount: "", mode: "" as Mode | "", note: "" });

const Loans = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const perms = usePermissions();
  const roleLoading = perms.loading;
  const isAdmin = perms.has("loans"); // owner, admin, or custom role with Loans

  const [parties, setParties, hasParties] = useCachedState<PartyBalance[]>("loan-parties", []);
  const [partiesLoading, setPartiesLoading] = useState(false);
  const [partySearch, setPartySearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [txns, setTxns] = useState<LoanTxn[]>([]);
  const [txnsLoading, setTxnsLoading] = useState(false);

  const [showParty, setShowParty] = useState(false);
  const [partyForm, setPartyForm] = useState(emptyPartyForm());

  const [showTxn, setShowTxn] = useState(false);
  const [direction, setDirection] = useState<Direction>("taken");
  const [txnForm, setTxnForm] = useState(emptyTxnForm());

  const [saving, setSaving] = useState(false);

  const selected = parties.find((p) => p.party_id === selectedId) ?? null;

  // ── Fetch parties with balances ──
  const fetchParties = async () => {
    setPartiesLoading(true);
    try {
      setParties(await loadLoanParties());
    } catch {
      toast({ title: "Error", description: "Failed to load parties.", variant: "destructive" });
    }
    setPartiesLoading(false);
  };

  // ── Fetch ledger of the selected party ──
  const fetchTxns = async (partyId: string) => {
    setTxnsLoading(true);
    try {
      setTxns(await loadLoanTxns(partyId));
    } catch {
      toast({ title: "Error", description: "Failed to load transactions.", variant: "destructive" });
    }
    setTxnsLoading(false);
  };

  useEffect(() => { if (isAdmin && user) fetchParties(); }, [isAdmin, user]);
  useEffect(() => { if (selectedId) fetchTxns(selectedId); else setTxns([]); }, [selectedId]);

  // ── Derived ──
  const filteredParties = useMemo(() => {
    const q = partySearch.trim().toLowerCase();
    return q ? parties.filter((p) => `${p.name} ${p.phone ?? ""}`.toLowerCase().includes(q)) : parties;
  }, [parties, partySearch]);

  const summary = useMemo(() => {
    let owedToUs = 0, weOwe = 0;
    for (const p of parties) {
      if (p.balance > 0) owedToUs += p.balance;
      else weOwe += -p.balance;
    }
    return { owedToUs, weOwe, net: owedToUs - weOwe };
  }, [parties]);

  // Running balance (given − taken) after each transaction, oldest → newest
  const runningById = useMemo(() => {
    const map = new Map<string, number>();
    let run = 0;
    for (let i = txns.length - 1; i >= 0; i--) {
      const t = txns[i];
      run += t.direction === "given" ? t.amount : -t.amount;
      run = Math.round(run * 100) / 100;
      map.set(t.id, run);
    }
    return map;
  }, [txns]);

  // ── Party actions ──
  const closeParty = () => { setShowParty(false); setPartyForm(emptyPartyForm()); };

  const handleAddParty = async () => {
    if (!user) return;
    const name = partyForm.name.trim();
    if (!name) {
      toast({ title: "Name required", description: "Enter the person or company name.", variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      const id = await addLoanParty({ name, type: partyForm.type, phone: partyForm.phone, notes: partyForm.notes });
      toast({ title: "Added", description: `${name} added.` });
      closeParty();
      await fetchParties();
      setSelectedId(id);
    } catch (err: any) {
      toast({ title: "Couldn't add", description: err?.message || "Failed to add party.", variant: "destructive" });
    }
    setSaving(false);
  };

  const handleDeleteParty = async (p: PartyBalance) => {
    if (p.txn_count > 0) {
      toast({
        title: "Can't delete yet",
        description: "Delete this party's transactions first.",
        variant: "destructive",
      });
      return;
    }
    if (!window.confirm(`Delete ${p.name}?`)) return;
    try {
      await deleteLoanParty(p.party_id);
      if (selectedId === p.party_id) setSelectedId(null);
      setParties((prev) => prev.filter((x) => x.party_id !== p.party_id));
      toast({ title: "Deleted", description: `${p.name} removed.` });
    } catch {
      toast({ title: "Error", description: "Failed to delete party.", variant: "destructive" });
    }
  };

  // ── Transaction actions ──
  const openTxn = (d: Direction) => { setDirection(d); setTxnForm(emptyTxnForm()); setShowTxn(true); };
  const closeTxn = () => { setShowTxn(false); setTxnForm(emptyTxnForm()); };

  const handleAddTxn = async () => {
    if (!user || !selected) return;
    const amount = parseFloat(txnForm.amount);
    if (isNaN(amount) || amount <= 0) {
      toast({ title: "Invalid amount", description: "Enter an amount greater than 0.", variant: "destructive" });
      return;
    }
    if (!txnForm.mode) {
      toast({ title: "Payment mode required", description: "Choose Cash or GPay.", variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      await addLoanTxn({
        partyId: selected.party_id, partyName: selected.name, direction,
        date: txnForm.date, amount, mode: txnForm.mode as "Cash" | "GPay", note: txnForm.note,
      });
      toast({
        title: direction === "taken" ? "Money taken recorded" : "Money given recorded",
        description: `${inr(amount)} ${direction === "taken" ? "from" : "to"} ${selected.name}. Added to cashflow.`,
      });
      closeTxn();
      await Promise.all([fetchTxns(selected.party_id), fetchParties()]);
    } catch {
      toast({ title: "Error", description: "Failed to save transaction.", variant: "destructive" });
    }
    setSaving(false);
  };

  const handleDeleteTxn = async (t: LoanTxn) => {
    if (!window.confirm("Delete this transaction? Its cashflow entry will be removed too.")) return;
    try {
      await deleteMoney(t.id);
      setTxns((prev) => prev.filter((x) => x.id !== t.id));
      fetchParties();
      toast({ title: "Deleted", description: "Transaction removed." });
    } catch (err: any) {
      toast({ title: "Couldn't delete", description: err?.message || "Failed to delete transaction.", variant: "destructive" });
    }
  };

  // ── CSV of the selected party's ledger ──
  const exportLedger = () => {
    if (!selected || txns.length === 0) {
      toast({ title: "Nothing to export", description: "No transactions for this party.", variant: "destructive" });
      return;
    }
    const esc = (v: string | number) => {
      const s = String(v ?? "");
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const headers = ["Date", "Type", "Note", "Payment Mode", "Amount", "Balance (+ owes us / − we owe)", "Added By"];
    const rows = txns.map((t) => [
      t.txn_date,
      t.direction === "taken" ? "Taken (credit)" : "Given (debit)",
      t.note ?? "",
      t.payment_mode,
      (t.direction === "taken" ? t.amount : -t.amount).toFixed(2),
      (runningById.get(t.id) ?? 0).toFixed(2),
      t.created_by ?? "",
    ]);
    const csv = [headers, ...rows].map((r) => r.map(esc).join(",")).join("\n");
    const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `loan_ledger_${selected.name.replace(/[^a-z0-9]+/gi, "_")}.csv`;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  // ── Guards ──
  if (roleLoading) return null;

  if (!isAdmin) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-green-50 via-white to-purple-50">
        <div className="flex flex-col items-center justify-center px-4 py-32 text-center">
          <Lock className="mb-3 h-10 w-10 text-gray-300" />
          <h1 className="text-xl font-semibold text-gray-800">No access</h1>
          <p className="mb-5 mt-1 text-sm text-gray-500">Ask the business owner to give you Loans access.</p>
          <Button variant="outline" className="h-11" onClick={() => navigate("/")}>
            <ArrowLeft className="mr-2 h-4 w-4" /> Dashboard
          </Button>
        </div>
      </div>
    );
  }

  const selInfo = selected ? balanceInfo(selected.balance) : null;

  return (
    <div className="min-h-screen bg-gradient-to-br from-green-50 via-white to-purple-50">
      <div className="w-full px-4 py-5 sm:px-6 sm:py-8 lg:px-10">

        {/* ── Header ── */}
        <div className="mb-5 sm:mb-8">
          <Button onClick={() => navigate("/cashflow")} variant="ghost" size="sm" className="-ml-2 mb-1 h-9 px-2 text-gray-600">
            <ArrowLeft className="mr-1 h-4 w-4" /> Cashflow
          </Button>
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h1 className="text-2xl font-bold text-gray-900 sm:text-3xl">Loans &amp; Borrowings</h1>
              <p className="text-sm text-gray-500 sm:text-base">
                Money taken shows as credit in cashflow, money given shows as debit.
              </p>
            </div>
            <Button onClick={() => setShowParty(true)} className="h-11 bg-green-600 text-white hover:bg-green-700">
              <Plus className="mr-1.5 h-4 w-4" /> Add person / company
            </Button>
          </div>
        </div>

        {/* ── Summary ── */}
        <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-3 lg:gap-4">
          <Card className="rounded-xl shadow-sm">
            <CardContent className="p-3 sm:p-4">
              <p className="text-xs text-gray-500">Others owe us</p>
              <p className="truncate text-lg font-bold text-green-600 sm:text-xl">{inr(summary.owedToUs)}</p>
            </CardContent>
          </Card>
          <Card className="rounded-xl shadow-sm">
            <CardContent className="p-3 sm:p-4">
              <p className="text-xs text-gray-500">We owe others</p>
              <p className="truncate text-lg font-bold text-red-600 sm:text-xl">{inr(summary.weOwe)}</p>
            </CardContent>
          </Card>
          <Card className="col-span-2 rounded-xl shadow-sm lg:col-span-1">
            <CardContent className="p-3 sm:p-4">
              <p className="text-xs text-gray-500">Net position</p>
              <p className={`truncate text-lg font-bold sm:text-xl ${balanceInfo(summary.net).cls}`}>
                {summary.net < 0 ? "−" : ""}{inr(summary.net)}
              </p>
            </CardContent>
          </Card>
        </div>

        <div className="grid gap-5 lg:grid-cols-[380px_1fr]">

          {/* ── Parties ── */}
          <Card className="rounded-xl shadow-sm">
            <CardHeader className="px-4 pb-3 sm:px-5">
              <CardTitle className="flex items-center gap-2"><Users className="h-5 w-5" /> People &amp; companies</CardTitle>
              <CardDescription>{parties.length} total</CardDescription>
              <input
                type="search"
                placeholder="Search by name or phone"
                className="mt-2 h-10 w-full rounded-md border px-3 text-base focus:ring-2 focus:ring-green-500 sm:text-sm"
                value={partySearch}
                onChange={(e) => setPartySearch(e.target.value)}
              />
            </CardHeader>
            <CardContent className="px-2 sm:px-3">
              {partiesLoading && !hasParties ? (
                <p className="py-10 text-center text-sm text-gray-400">Loading...</p>
              ) : filteredParties.length === 0 ? (
                <p className="py-10 text-center text-sm text-gray-400">
                  {parties.length === 0 ? "No one added yet. Add a person or company to start." : "No match."}
                </p>
              ) : (
                <ul className="max-h-[60vh] space-y-1 overflow-y-auto">
                  {filteredParties.map((p) => {
                    const info = balanceInfo(p.balance);
                    const active = p.party_id === selectedId;
                    return (
                      <li key={p.party_id}>
                        <button
                          onClick={() => setSelectedId(p.party_id)}
                          className={`flex w-full items-center gap-3 rounded-lg px-3 py-3 text-left transition ${
                            active ? "bg-green-50 ring-1 ring-green-300" : "hover:bg-gray-50"
                          }`}
                        >
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gray-100 text-gray-600">
                            {p.party_type === "company" ? <Building2 className="h-4 w-4" /> : <User className="h-4 w-4" />}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium text-gray-800">{p.name}</p>
                            <p className="truncate text-xs text-gray-500">
                              {p.party_type === "company" ? "Company" : "Person"}
                              {p.phone ? ` · ${p.phone}` : ""}
                            </p>
                          </div>
                          <div className="shrink-0 text-right">
                            <p className={`text-sm font-bold ${info.cls}`}>{inr(p.balance)}</p>
                            <p className={`text-[11px] ${info.cls}`}>{info.label}</p>
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </CardContent>
          </Card>

          {/* ── Ledger ── */}
          <Card className="rounded-xl shadow-sm">
            {!selected ? (
              <CardContent className="flex flex-col items-center justify-center py-20 text-center">
                <Wallet className="mb-3 h-10 w-10 text-gray-300" />
                <p className="text-sm text-gray-500">Pick a person or company to see their balance and transactions.</p>
              </CardContent>
            ) : (
              <>
                <CardHeader className="px-4 sm:px-6">
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <CardTitle className="flex items-center gap-2 truncate">
                        {selected.party_type === "company" ? <Building2 className="h-5 w-5" /> : <User className="h-5 w-5" />}
                        {selected.name}
                      </CardTitle>
                      <CardDescription>
                        {selected.phone ? `${selected.phone} · ` : ""}{selected.txn_count} transaction{selected.txn_count === 1 ? "" : "s"}
                        {selected.notes ? ` · ${selected.notes}` : ""}
                      </CardDescription>
                    </div>
                    <div className={`shrink-0 rounded-xl border px-4 py-2 text-right ${selInfo!.chip}`}>
                      <p className="text-xs">{selInfo!.label}</p>
                      <p className="text-xl font-bold">{inr(selected.balance)}</p>
                    </div>
                  </div>

                  <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
                    <div className="rounded-lg bg-gray-50 px-3 py-2">
                      <p className="text-xs text-gray-500">Total taken from them</p>
                      <p className="font-semibold text-green-700">{inr(selected.total_taken)}</p>
                    </div>
                    <div className="rounded-lg bg-gray-50 px-3 py-2">
                      <p className="text-xs text-gray-500">Total given to them</p>
                      <p className="font-semibold text-red-700">{inr(selected.total_given)}</p>
                    </div>
                  </div>

                  <div className="mt-3 grid grid-cols-2 gap-2 sm:flex">
                    <Button onClick={() => openTxn("taken")} className="h-11 bg-green-600 text-white hover:bg-green-700">
                      <ArrowDownLeft className="mr-1.5 h-4 w-4" /> Taken
                    </Button>
                    <Button onClick={() => openTxn("given")} className="h-11 bg-red-600 text-white hover:bg-red-700">
                      <ArrowUpRight className="mr-1.5 h-4 w-4" /> Given
                    </Button>
                    <Button onClick={exportLedger} variant="outline" className="h-11">
                      <FileSpreadsheet className="mr-1.5 h-4 w-4" /> Export
                    </Button>
                    <Button
                      onClick={() => handleDeleteParty(selected)}
                      variant="ghost"
                      className="h-11 text-red-500 hover:text-red-700"
                      title={selected.txn_count > 0 ? "Delete transactions first" : "Delete party"}
                    >
                      <Trash2 className="mr-1.5 h-4 w-4" /> Delete
                    </Button>
                  </div>
                </CardHeader>

                <CardContent className="px-4 sm:px-6">
                  {/* Mobile list */}
                  <div className="md:hidden">
                    {txnsLoading ? (
                      <p className="py-10 text-center text-sm text-gray-400">Loading...</p>
                    ) : txns.length === 0 ? (
                      <p className="py-10 text-center text-sm text-gray-400">No transactions yet.</p>
                    ) : (
                      <ul className="divide-y">
                        {txns.map((t) => {
                          const isTaken = t.direction === "taken";
                          const bal = runningById.get(t.id) ?? 0;
                          const bi = balanceInfo(bal);
                          return (
                            <li key={t.id} className="flex items-start justify-between gap-3 py-3">
                              <div className="min-w-0 flex-1">
                                <p className="text-sm font-medium text-gray-800">
                                  {isTaken ? "Taken" : "Given"}
                                  <span className="ml-1.5 text-xs font-normal text-gray-500">· {t.payment_mode}</span>
                                </p>
                                <p className="text-xs text-gray-500">{t.txn_date}{t.note ? ` · ${t.note}` : ""}</p>
                              </div>
                              <div className="shrink-0 text-right">
                                <p className={`text-base font-bold ${isTaken ? "text-green-600" : "text-red-600"}`}>
                                  {isTaken ? "+" : "−"}{inr(t.amount)}
                                </p>
                                <p className={`text-[11px] ${bi.cls}`}>{bi.label}: {inr(bal)}</p>
                              </div>
                              <Button
                                size="sm" variant="ghost" aria-label="Delete transaction"
                                className="h-9 w-9 shrink-0 p-0 text-red-500"
                                onClick={() => handleDeleteTxn(t)}
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>

                  {/* Desktop table */}
                  <div className="hidden overflow-x-auto md:block">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Date</TableHead>
                          <TableHead>Type</TableHead>
                          <TableHead>Note</TableHead>
                          <TableHead>Mode</TableHead>
                          <TableHead className="text-right">Amount</TableHead>
                          <TableHead className="text-right">Balance</TableHead>
                          <TableHead>Added by</TableHead>
                          <TableHead className="w-[60px]" />
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {txnsLoading ? (
                          <TableRow><TableCell colSpan={8} className="py-12 text-center text-gray-400">Loading...</TableCell></TableRow>
                        ) : txns.length === 0 ? (
                          <TableRow><TableCell colSpan={8} className="py-12 text-center text-gray-400">No transactions yet.</TableCell></TableRow>
                        ) : (
                          txns.map((t) => {
                            const isTaken = t.direction === "taken";
                            const bal = runningById.get(t.id) ?? 0;
                            const bi = balanceInfo(bal);
                            return (
                              <TableRow key={t.id} className="transition hover:bg-gray-50">
                                <TableCell className="whitespace-nowrap">{t.txn_date}</TableCell>
                                <TableCell>
                                  <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs ${
                                    isTaken ? "border-green-200 bg-green-50 text-green-700" : "border-red-200 bg-red-50 text-red-700"
                                  }`}>
                                    {isTaken ? <ArrowDownLeft className="h-3 w-3" /> : <ArrowUpRight className="h-3 w-3" />}
                                    {isTaken ? "Taken (credit)" : "Given (debit)"}
                                  </span>
                                </TableCell>
                                <TableCell className="max-w-[260px] whitespace-normal break-words text-sm text-gray-700">{t.note || "—"}</TableCell>
                                <TableCell>
                                  <span className={`rounded-full border px-2 py-0.5 text-xs ${
                                    t.payment_mode === "Cash"
                                      ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                      : "border-blue-200 bg-blue-50 text-blue-700"
                                  }`}>{t.payment_mode}</span>
                                </TableCell>
                                <TableCell className={`whitespace-nowrap text-right font-semibold ${isTaken ? "text-green-600" : "text-red-600"}`}>
                                  {isTaken ? "+" : "−"}{inr(t.amount)}
                                </TableCell>
                                <TableCell className={`whitespace-nowrap text-right text-sm ${bi.cls}`}>
                                  {inr(bal)} <span className="text-[11px]">({bi.label})</span>
                                </TableCell>
                                <TableCell className="text-xs text-gray-500">{t.created_by || "—"}</TableCell>
                                <TableCell className="text-right">
                                  <Button size="sm" variant="ghost" className="text-red-500 hover:text-red-700" onClick={() => handleDeleteTxn(t)} title="Delete">
                                    <Trash2 className="h-4 w-4" />
                                  </Button>
                                </TableCell>
                              </TableRow>
                            );
                          })
                        )}
                      </TableBody>
                    </Table>
                  </div>
                </CardContent>
              </>
            )}
          </Card>
        </div>

        {/* ── Add party dialog ── */}
        <Dialog open={showParty} onOpenChange={(o) => { if (!o && !saving) closeParty(); }}>
          <DialogContent className="max-h-[90vh] w-[calc(100%-1.5rem)] max-w-md overflow-y-auto rounded-2xl">
            <DialogHeader><DialogTitle>Add person or company</DialogTitle></DialogHeader>
            <div className="space-y-4">
              <div>
                <Label className="mb-1 block text-xs text-gray-500">Type</Label>
                <div className="grid grid-cols-2 gap-2">
                  {(["person", "company"] as PartyType[]).map((t) => (
                    <Button
                      key={t}
                      type="button"
                      variant={partyForm.type === t ? "default" : "outline"}
                      className="h-11"
                      onClick={() => setPartyForm((f) => ({ ...f, type: t }))}
                    >
                      {t === "person" ? <User className="mr-1.5 h-4 w-4" /> : <Building2 className="mr-1.5 h-4 w-4" />}
                      {t === "person" ? "Person" : "Company"}
                    </Button>
                  ))}
                </div>
              </div>
              <div>
                <Label className="mb-1 block text-xs text-gray-500">Name <span className="text-red-500">*</span></Label>
                <Input
                  className="h-11"
                  placeholder={partyForm.type === "company" ? "e.g. Sri Lakshmi Traders" : "e.g. Ravi Kumar"}
                  value={partyForm.name}
                  onChange={(e) => setPartyForm((f) => ({ ...f, name: e.target.value }))}
                />
              </div>
              <div>
                <Label className="mb-1 block text-xs text-gray-500">Phone</Label>
                <Input
                  className="h-11" type="tel" inputMode="tel" placeholder="Optional"
                  value={partyForm.phone}
                  onChange={(e) => setPartyForm((f) => ({ ...f, phone: e.target.value }))}
                />
              </div>
              <div>
                <Label className="mb-1 block text-xs text-gray-500">Notes</Label>
                <Input
                  className="h-11" placeholder="Optional"
                  value={partyForm.notes}
                  onChange={(e) => setPartyForm((f) => ({ ...f, notes: e.target.value }))}
                />
              </div>
              <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
                <Button variant="outline" className="h-11" onClick={closeParty} disabled={saving}>Cancel</Button>
                <Button onClick={handleAddParty} disabled={saving} className="h-11 bg-green-600 text-white hover:bg-green-700">
                  {saving ? "Saving..." : "Add"}
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>

        {/* ── Add transaction dialog ── */}
        <Dialog open={showTxn} onOpenChange={(o) => { if (!o && !saving) closeTxn(); }}>
          <DialogContent className="max-h-[90vh] w-[calc(100%-1.5rem)] max-w-md overflow-y-auto rounded-2xl">
            <DialogHeader>
              <DialogTitle>
                {direction === "taken" ? "Money taken from" : "Money given to"} {selected?.name}
              </DialogTitle>
            </DialogHeader>
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-2">
                <Button
                  type="button"
                  variant={direction === "taken" ? "default" : "outline"}
                  className={`h-11 ${direction === "taken" ? "bg-green-600 text-white hover:bg-green-700" : ""}`}
                  onClick={() => setDirection("taken")}
                >
                  <ArrowDownLeft className="mr-1.5 h-4 w-4" /> Taken
                </Button>
                <Button
                  type="button"
                  variant={direction === "given" ? "default" : "outline"}
                  className={`h-11 ${direction === "given" ? "bg-red-600 text-white hover:bg-red-700" : ""}`}
                  onClick={() => setDirection("given")}
                >
                  <ArrowUpRight className="mr-1.5 h-4 w-4" /> Given
                </Button>
              </div>
              <p className="rounded-lg bg-gray-50 px-3 py-2 text-xs text-gray-600">
                {direction === "taken"
                  ? "Use for money borrowed from them, or money they paid back to us. Goes to cashflow as credit (money in)."
                  : "Use for money lent to them, or money we paid back to them. Goes to cashflow as debit (money out)."}
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <Label className="mb-1 block text-xs text-gray-500">Date</Label>
                  <Input className="h-11" type="date" value={txnForm.date} onChange={(e) => setTxnForm((f) => ({ ...f, date: e.target.value }))} />
                </div>
                <div>
                  <Label className="mb-1 block text-xs text-gray-500">Amount (₹) <span className="text-red-500">*</span></Label>
                  <Input
                    className="h-11" type="number" inputMode="decimal" min={0} placeholder="0.00"
                    value={txnForm.amount}
                    onChange={(e) => setTxnForm((f) => ({ ...f, amount: e.target.value }))}
                  />
                </div>
              </div>
              <div>
                <Label className="mb-1 block text-xs text-gray-500">{direction === "taken" ? "Received via" : "Paid via"} <span className="text-red-500">*</span></Label>
                <Select value={txnForm.mode} onValueChange={(v) => setTxnForm((f) => ({ ...f, mode: v as Mode }))}>
                  <SelectTrigger className="h-11"><SelectValue placeholder="Select mode" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Cash">Cash</SelectItem>
                    <SelectItem value="GPay">GPay</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="mb-1 block text-xs text-gray-500">Note</Label>
                <Input
                  className="h-11"
                  placeholder={direction === "taken" ? "e.g. Short-term loan for stock" : "e.g. Repayment of March loan"}
                  value={txnForm.note}
                  onChange={(e) => setTxnForm((f) => ({ ...f, note: e.target.value }))}
                />
              </div>
              <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
                <Button variant="outline" className="h-11" onClick={closeTxn} disabled={saving}>Cancel</Button>
                <Button
                  onClick={handleAddTxn}
                  disabled={saving}
                  className={`h-11 text-white ${direction === "taken" ? "bg-green-600 hover:bg-green-700" : "bg-red-600 hover:bg-red-700"}`}
                >
                  {saving ? "Saving..." : direction === "taken" ? "Save money taken" : "Save money given"}
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      </div>
    </div>
  );
};

export default Loans;