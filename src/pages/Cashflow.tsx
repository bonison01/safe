// 📁 safesight/src/pages/Cashflow.tsx
// Cashflow: every rupee in and out (the money ledger, cash_transactions): invoice payments,
// purchase payments, loans and typed-in entries. Cash vs GPay (UPI, bank, card… count as GPay).
// By location: everyone picks from the locations they can access; owner and admins can see all together.
import { useState, useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { useCachedState } from "@/hooks/useCachedState";
import { usePermissions } from "@/hooks/usePermissions";
import { useMe } from "@/hooks/useMe";
import { useMyLocations } from "@/hooks/useMyLocations";
import {
  addLoanParty, addLoanTxn, addMoney, deleteMoney, loadLoanParties, loadMoney, methodOfMode, modeOfMethod, setMoneyLocation, type MoneyRow,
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
  ArrowLeft, MapPin, Plus, Trash2, FileSpreadsheet, Building2, Lock,
  ChevronLeft, ChevronRight, ArrowDownLeft, ArrowUpRight, HandCoins, User,
} from "lucide-react";

type EntryType = "income" | "expense";
type Mode = "Cash" | "GPay";

interface CashflowEntry {
  id: string;
  entry_type: EntryType;
  source: "invoice" | "manual" | "loan" | "purchase";
  invoice_id: string | null;
  invoice_number: string | null;
  loan_txn_id?: string | null;
  entry_date: string; // YYYY-MM-DD
  description: string;
  category: string | null;
  payment_mode: Mode;
  amount: number;
  location_id: string | null;
  created_by: string | null;
  created_by_user: string | null;
  created_at: string;
}

const toEntry = (r: MoneyRow): CashflowEntry => ({
  id: r.id,
  entry_type: r.direction === "in" ? "income" : "expense",
  source: r.source,
  invoice_id: r.invoice_id,
  invoice_number: r.source === "invoice" || r.source === "purchase" ? r.reference_no : null,
  entry_date: r.date,
  description: r.description || r.party_name || r.category || "—",
  category: r.category,
  payment_mode: modeOfMethod(r.method),
  amount: r.amount,
  location_id: r.location_id,
  created_by: r.created_by_name,
  created_by_user: r.created_by,
  created_at: r.created_at,
});

interface LoanPartyOption {
  party_id: string;
  name: string;
  party_type: "person" | "company";
  balance: number; // given − taken: >0 they owe us, <0 we owe them
}


const NEW_PARTY = "__new__";
// Location filter / picker values that aren't a location
const ALL = "__all__";
const NO_LOCATION = "__none__";

const EXPENSE_CATEGORIES = [
  "Rent", "Salary", "Electricity", "Transport", "Purchase / Stock",
  "Packaging", "Marketing", "Maintenance", "Taxes", "Other",
];

const INCOME_CATEGORIES = [
  "Other income", "Advance received", "Capital / Investment", "Loan received",
  "Refund", "Interest", "Other",
];

const ROWS_PER_PAGE = 25;

const toDateInputValue = (d: Date) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};
const getMonthStart = () => { const n = new Date(); return toDateInputValue(new Date(n.getFullYear(), n.getMonth(), 1)); };
const getToday = () => toDateInputValue(new Date());

const inr = (n: number) =>
  `₹${Math.abs(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const signedInr = (n: number) => `${n < 0 ? "−" : ""}${inr(n)}`;

const emptyForm = () => ({
  date: getToday(),
  description: "",
  category: "",
  mode: "" as Mode | "",
  amount: "",
  location: "",
});

const Cashflow = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const perms = usePermissions();
  const roleLoading = perms.loading;
  // "isAdmin" here means: full cashflow access (owner, admin, or custom role with "Full cashflow")
  const isAdmin = perms.has("cashflow_full");
  const canLoans = perms.has("loans");
  // Changing or deleting ledger rows is for the owner and admins only
  const { isAdmin: canDeleteRows } = useMe();
  const { restricted, mine, open: openLocations, nameOf } = useMyLocations();
  const [locationFilter, setLocationFilter] = useState(ALL);


  const [fromDate, setFromDate] = useState(getMonthStart());
  const [toDate, setToDate] = useState(getToday());
  const [entries, setEntries, hasEntries] = useCachedState<CashflowEntry[]>(`cashflow:${isAdmin}:${fromDate}:${toDate}`, []);
  const [fetching, setLoading] = useState(false);
  const loading = fetching && !hasEntries;
  const [typeFilter, setTypeFilter] = useState<"All" | EntryType>("All");
  const [modeFilter, setModeFilter] = useState<"All" | Mode>("All");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);

  const [showAdd, setShowAdd] = useState(false);
  // Which kind of manual entry the dialog is adding. Limited users can only add expenses.
  const [entryKind, setEntryKind] = useState<EntryType>("expense");
  const [form, setForm] = useState(emptyForm());
  const [saving, setSaving] = useState(false);

  // ── Loan option inside the add dialog (admins only) ──
  // When on, the entry is saved as a loan transaction; the database trigger
  // then creates the matching cashflow row automatically.
  const [isLoan, setIsLoan] = useState(false);
  const [loanParties, setLoanParties] = useState<LoanPartyOption[]>([]);
  const [partyId, setPartyId] = useState("");
  const [newPartyName, setNewPartyName] = useState("");
  const [newPartyType, setNewPartyType] = useState<"person" | "company">("person");

  // ── Non-admins with the "cashflow_expenses" permission get a limited view:
  //    they can add expenses and see only the ones they added. ──
  const canAddExpense = perms.has("cashflow_expenses");
  const permLoading = false;
  const isLimited = !isAdmin && canAddExpense;
  const showBalance = !isLimited;

  // ── Fetch (date range is filtered server-side) ──
  const fetchEntries = async () => {
    setLoading(true);
    try {
      let rows = (await loadMoney({ from: fromDate || null, to: toDate || null })).map(toEntry);
      // Limited users only see the expenses they added
      if (isLimited && user) rows = rows.filter((e) => e.entry_type === "expense" && e.created_by_user === user.id);
      // Loans are company-wide in the database; here a limited person only sees their locations
      if (restricted) rows = rows.filter((e) => (e.location_id ? mine.some((l) => l.id === e.location_id) : e.created_by_user === user?.id));
      setEntries(rows);
    } catch {
      toast({ title: "Error", description: "Failed to load cashflow.", variant: "destructive" });
    }
    setLoading(false);
  };

  useEffect(() => {
    if ((isAdmin || canAddExpense) && user) fetchEntries();
  }, [isAdmin, canAddExpense, user, fromDate, toDate, restricted, mine.length]);

  useEffect(() => { setPage(1); }, [locationFilter, typeFilter, modeFilter, search, fromDate, toDate]);

  // ── Filters that run in the browser ──
  const beforeLocation = useMemo(() => {
    const q = search.trim().toLowerCase();
    return entries.filter((e) => {
      if (typeFilter !== "All" && e.entry_type !== typeFilter) return false;
      if (modeFilter !== "All" && e.payment_mode !== modeFilter) return false;
      if (q && !(`${e.description} ${e.category ?? ""} ${e.invoice_number ?? ""}`.toLowerCase().includes(q))) return false;
      return true;
    });
  }, [entries, typeFilter, modeFilter, search]);
  const filtered = useMemo(() => (locationFilter === ALL ? beforeLocation : beforeLocation.filter((e) => (e.location_id ?? NO_LOCATION) === locationFilter)), [beforeLocation, locationFilter]);

  // ── Locations to choose from: open ones, closed ones that still have entries, and entries without one ──
  const hasUnassigned = entries.some((e) => !e.location_id);
  const locationOptions = [
    ...mine.filter((l) => l.is_active || entries.some((e) => e.location_id === l.id)).map((l) => ({ id: l.id, name: l.name })),
    ...(hasUnassigned ? [{ id: NO_LOCATION, name: "No location" }] : []),
  ];
  // Totals for each location side by side (the other filters still apply)
  const byLocation = locationOptions.map((l) => {
    const rows = beforeLocation.filter((e) => (e.location_id ?? NO_LOCATION) === l.id);
    const sum = (t: EntryType) => rows.filter((e) => e.entry_type === t).reduce((s, e) => s + e.amount, 0);
    return { ...l, count: rows.length, income: sum("income"), expense: sum("expense") };
  });
  // The chosen location can disappear, e.g. after its last entry is moved
  const locationMissing = locationFilter !== ALL && !locationOptions.some((l) => l.id === locationFilter);
  useEffect(() => { if (locationMissing && !fetching) setLocationFilter(ALL); }, [locationMissing, fetching]);

  const changeLocation = async (entry: CashflowEntry, id: string) => {
    const next = id === NO_LOCATION ? null : id;
    try {
      await setMoneyLocation(entry.id, next);
      setEntries((prev) => prev.map((e) => (e.id === entry.id ? { ...e, location_id: next } : e)));
      toast({ title: "Location changed" });
    } catch (err: any) {
      toast({ title: "Couldn't change the location", description: err?.message || "Please try again.", variant: "destructive" });
    }
  };
  /** Name of the location; owner and admins can change it */
  const locationCell = (e: CashflowEntry) => canDeleteRows ? (
    <Select value={e.location_id ?? NO_LOCATION} onValueChange={(v) => void changeLocation(e, v)}>
      <SelectTrigger aria-label={`Location of ${e.description}`} className={`h-9 w-auto min-w-[110px] max-w-[170px] gap-1 border-transparent bg-transparent px-2 text-sm hover:border-gray-200 ${e.location_id ? "" : "text-amber-700"}`}><SelectValue /></SelectTrigger>
      <SelectContent>
        {mine.filter((l) => l.is_active || l.id === e.location_id).map((l) => <SelectItem key={l.id} value={l.id}>{l.name}</SelectItem>)}
        <SelectItem value={NO_LOCATION}>No location</SelectItem>
      </SelectContent>
    </Select>
  ) : <span className="text-sm text-gray-700">{nameOf(e.location_id) ?? "No location"}</span>;

  // ── Totals follow the active filters ──
  const totals = useMemo(() => {
    const sum = (type: EntryType, mode?: Mode) =>
      filtered
        .filter((e) => e.entry_type === type && (!mode || e.payment_mode === mode))
        .reduce((s, e) => s + e.amount, 0);
    const inCash = sum("income", "Cash");
    const inGPay = sum("income", "GPay");
    const outCash = sum("expense", "Cash");
    const outGPay = sum("expense", "GPay");
    return {
      income: inCash + inGPay,
      expense: outCash + outGPay,
      net: inCash + inGPay - outCash - outGPay,
      cashBalance: inCash - outCash,
      gpayBalance: inGPay - outGPay,
    };
  }, [filtered]);

  // ── Running balance after each transaction (oldest → newest) ──
  const balanceById = useMemo(() => {
    const map = new Map<string, number>();
    let running = 0;
    // `filtered` is newest-first, so walk it backwards
    for (let i = filtered.length - 1; i >= 0; i--) {
      const e = filtered[i];
      running += e.entry_type === "income" ? e.amount : -e.amount;
      running = Math.round(running * 100) / 100; // avoid floating point drift
      map.set(e.id, running);
    }
    return map;
  }, [filtered]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / ROWS_PER_PAGE));
  const safePage = Math.min(page, totalPages);
  const pageRows = filtered.slice((safePage - 1) * ROWS_PER_PAGE, safePage * ROWS_PER_PAGE);

  // ── Loan parties for the dialog ──
  const fetchLoanParties = async () => {
    try {
      setLoanParties((await loadLoanParties()).map((p) => ({ party_id: p.party_id, name: p.name, party_type: p.party_type, balance: p.balance })));
    } catch { /* the dialog still works without the list */ }
  };

  const openAdd = (kind: EntryType) => {
    setEntryKind(kind);
    // Start with the location on screen, or the only one there is; otherwise they choose
    const start = openLocations.find((l) => l.id === locationFilter) ?? (openLocations.length === 1 ? openLocations[0] : null);
    setForm({ ...emptyForm(), location: start?.id ?? "" });
    setIsLoan(false);
    setPartyId("");
    setNewPartyName("");
    setNewPartyType("person");
    setShowAdd(true);
    if (canLoans) fetchLoanParties();
  };

  const partyBalanceText = (b: number) =>
    b > 0.004 ? `owes us ${inr(b)}` : b < -0.004 ? `we owe ${inr(b)}` : "settled";

  // ── Add entry ──
  const closeAdd = () => { setShowAdd(false); setForm(emptyForm()); setIsLoan(false); };

  // Save as a loan transaction (borrowed / repaid by them → taken, lent / we repaid → given)
  const saveLoanEntry = async (amount: number) => {
    if (!user) return false;
    let pid = partyId;

    if (!pid) {
      toast({ title: "Choose a person or company", description: "Pick who the money is with.", variant: "destructive" });
      return false;
    }

    let name = loanParties.find((p) => p.party_id === pid)?.name ?? "";
    try {
      if (pid === NEW_PARTY) {
        name = newPartyName.trim();
        if (!name) {
          toast({ title: "Name required", description: "Enter the person or company name.", variant: "destructive" });
          return false;
        }
        pid = await addLoanParty({ name, type: newPartyType });
      }
      await addLoanTxn({
        partyId: pid, partyName: name, direction: entryKind === "income" ? "taken" : "given",
        date: form.date, amount, mode: form.mode as Mode, note: form.description, locationId: form.location || null,
      });
    } catch (err: any) {
      toast({ title: "Couldn't save loan entry", description: err?.message || "Please try again.", variant: "destructive" });
      return false;
    }
    toast({
      title: entryKind === "income" ? "Money taken recorded" : "Money given recorded",
      description: `${inr(amount)} ${entryKind === "income" ? "from" : "to"} ${name}. Added to cashflow and loans.`,
    });
    return true;
  };

  const handleAddEntry = async () => {
    if (!user) return;
    const amount = parseFloat(form.amount);
    if (!isLoan && !form.description.trim()) {
      toast({ title: "Description required", description: "Say what this entry was for.", variant: "destructive" });
      return;
    }
    if (isNaN(amount) || amount <= 0) {
      toast({ title: "Invalid amount", description: "Enter an amount greater than 0.", variant: "destructive" });
      return;
    }
    if (!form.mode) {
      toast({ title: "Payment mode required", description: "Choose Cash or GPay.", variant: "destructive" });
      return;
    }
    if (openLocations.length && !form.location) {
      toast({ title: "Location required", description: "Choose which location this money is for.", variant: "destructive" });
      return;
    }
    setSaving(true);

    if (isLoan) {
      const ok = await saveLoanEntry(amount);
      setSaving(false);
      if (ok) { closeAdd(); fetchEntries(); }
      return;
    }

    try {
      await addMoney({
        date: form.date,
        direction: entryKind === "income" ? "in" : "out",
        amount,
        method: methodOfMode(form.mode as Mode),
        category: form.category || null,
        description: form.description,
        location_id: form.location || null,
      });
      toast({ title: entryKind === "income" ? "Money in added" : "Expense added", description: `${inr(amount)} recorded.` });
      closeAdd();
      fetchEntries();
    } catch (err: any) {
      toast({ title: "Couldn't add entry", description: err?.message || "Failed to add entry.", variant: "destructive" });
    }
    setSaving(false);
  };

  const handleDelete = async (entry: CashflowEntry) => {
    if (entry.source !== "manual") return;
    if (!window.confirm("Delete this entry?")) return;
    try {
      await deleteMoney(entry.id);
      setEntries((prev) => prev.filter((e) => e.id !== entry.id));
      toast({ title: "Deleted", description: "Entry removed." });
    } catch (err: any) {
      toast({ title: "Couldn't delete", description: err?.message || "Failed to delete entry.", variant: "destructive" });
    }
  };

  // ── CSV export of the filtered rows ──
  const exportCSV = () => {
    if (filtered.length === 0) {
      toast({ title: "Nothing to export", description: "No entries match the current filters.", variant: "destructive" });
      return;
    }
    const esc = (v: string | number) => {
      const s = String(v ?? "");
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const headers = [
      "Date", "Type", "Description", "Category", "Invoice #", "Location", "Payment Mode", "Amount",
      "Source", "Created By",
      ...(showBalance ? ["Balance"] : []),
    ];
    const rows = filtered.map((e) => [
      e.entry_date, e.entry_type === "income" ? "Income" : "Expense", e.description, e.category ?? "",
      e.invoice_number ?? "", nameOf(e.location_id) ?? "", e.payment_mode,
      (e.entry_type === "expense" ? -e.amount : e.amount).toFixed(2),
      e.source === "invoice" ? "Invoice" : e.source === "purchase" ? "Purchase" : e.source === "loan" ? "Loan" : "Manual", e.created_by ?? "",
      ...(showBalance ? [(balanceById.get(e.id) ?? 0).toFixed(2)] : []),
    ]);
    const csv = [headers, ...rows].map((r) => r.map(esc).join(",")).join("\n");
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const place = locationFilter === ALL ? "" : `${(locationOptions.find((l) => l.id === locationFilter)?.name ?? "").replace(/[^\p{L}\p{N}]+/gu, "_")}_`;
    a.download = `cashflow_${place}${fromDate || "start"}_to_${toDate || "end"}.csv`;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast({ title: "Exported", description: `${filtered.length} entries exported to CSV.` });
  };

  const resetFilters = () => {
    setFromDate(getMonthStart()); setToDate(getToday());
    setTypeFilter("All"); setModeFilter("All"); setSearch(""); setLocationFilter(ALL);
  };

  // ── Guards ──
  if (roleLoading || permLoading) return null;

  if (!isAdmin && !canAddExpense) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-green-50 via-white to-purple-50">
        <div className="flex flex-col items-center justify-center px-4 py-32 text-center">
          <Lock className="mb-3 h-10 w-10 text-gray-300" />
          <h1 className="text-xl font-semibold text-gray-800">No access</h1>
          <p className="mb-5 mt-1 text-sm text-gray-500">Ask the business owner to give you cashflow access in Team access.</p>
          <Button variant="outline" className="h-11" onClick={() => navigate("/")}>
            <ArrowLeft className="mr-2 h-4 w-4" /> Dashboard
          </Button>
        </div>
      </div>
    );
  }

  const summaryCards = [
    { label: "Money in", value: inr(totals.income), color: "text-green-600" },
    { label: "Expenses", value: inr(totals.expense), color: "text-red-600" },
    {
      label: "Net cashflow",
      value: signedInr(totals.net),
      color: totals.net < 0 ? "text-red-600" : "text-gray-900",
    },
    {
      label: "Cash balance",
      value: signedInr(totals.cashBalance),
      color: totals.cashBalance < 0 ? "text-red-600" : "text-emerald-600",
    },
    {
      label: "GPay balance",
      value: signedInr(totals.gpayBalance),
      color: totals.gpayBalance < 0 ? "text-red-600" : "text-blue-600",
    },
  ];

  const tableColSpan = showBalance ? 10 : 9;

  return (
    <div className="min-h-screen bg-gradient-to-br from-green-50 via-white to-purple-50">
      <div className="w-full px-4 py-5 sm:px-6 sm:py-8 lg:px-10">

        {/* ── Header ── */}
        <div className="mb-5 sm:mb-8">
          <Button onClick={() => navigate("/")} variant="ghost" size="sm" className="-ml-2 mb-1 h-9 px-2 text-gray-600">
            <ArrowLeft className="mr-1 h-4 w-4" /> Dashboard
          </Button>
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <h1 className="text-2xl font-bold text-gray-900 sm:text-3xl">Cashflow</h1>
              <p className="text-sm text-gray-500 sm:text-base">
                {isLimited
                  ? "Record your expenses here."
                  : "Paid invoices are added automatically. You can also record other money in and expenses."}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:flex">
              {isAdmin && (
                <Button
                  onClick={() => openAdd("income")}
                  className="h-11 bg-green-600 text-white hover:bg-green-700"
                >
                  <Plus className="mr-1.5 h-4 w-4" /> Money in
                </Button>
              )}
              <Button
                onClick={() => openAdd("expense")}
                className={`h-11 bg-red-600 text-white hover:bg-red-700 ${!isAdmin ? "col-span-2" : ""}`}
              >
                <Plus className="mr-1.5 h-4 w-4" /> Expense
              </Button>
              {canLoans && (
                <Button onClick={() => navigate("/loans")} variant="outline" className="h-11">
                  <HandCoins className="mr-1.5 h-4 w-4" /> Loans
                </Button>
              )}
              <Button onClick={exportCSV} variant="outline" className={`h-11 ${isAdmin ? "" : "col-span-2 sm:col-span-1"}`}>
                <FileSpreadsheet className="mr-1.5 h-4 w-4" /> Export CSV
              </Button>
            </div>
          </div>
        </div>

        {isLimited && (
          <div className="mb-5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 sm:mb-6">
            You can add expenses. You will only see the expenses you added yourself.
          </div>
        )}

        {/* ── Summary (admins only) ── */}
        {!isLimited && (
          <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-5 lg:gap-4">
            {summaryCards.map(({ label, value, color }, i) => (
              <Card key={label} className={`rounded-xl shadow-sm ${i === 2 ? "col-span-2 lg:col-span-1" : ""}`}>
                <CardContent className="p-3 sm:p-4">
                  <p className="text-xs text-gray-500">{label}</p>
                  <p className={`truncate text-lg font-bold sm:text-xl ${color}`}>{value}</p>
                </CardContent>
              </Card>
            ))}
          </div>
        )}

        {/* ── Every location side by side; tap one to see only its entries ── */}
        {!isLimited && locationOptions.length > 1 && (
          <div className="mb-5 overflow-x-auto rounded-xl border bg-white shadow-sm">
            <table className="w-full text-xs sm:text-sm [&_td]:sm:px-4 [&_th]:sm:px-4">
              <thead><tr className="border-b text-left text-xs text-gray-500">
                <th className="px-2.5 py-2.5 font-medium">Location</th><th className="px-1.5 py-2.5 text-right font-medium">Money in</th><th className="px-1.5 py-2.5 text-right font-medium">Expenses</th><th className="px-2.5 py-2.5 text-right font-medium">Net</th>
              </tr></thead>
              <tbody>
                {byLocation.map((l) => (
                  <tr key={l.id} className={`border-b last:border-0 ${locationFilter === l.id ? "bg-green-50" : ""}`}>
                    <td className="px-0.5 py-1"><button type="button" aria-pressed={locationFilter === l.id} onClick={() => setLocationFilter(locationFilter === l.id ? ALL : l.id)}
                      className="min-h-[40px] rounded-md px-2 text-left font-medium text-gray-900 hover:underline">{l.name} <span className="font-normal text-gray-500">({l.count})</span></button></td>
                    <td className="px-1.5 py-1 text-right whitespace-nowrap tabular-nums text-green-700">{inr(l.income)}</td>
                    <td className="px-1.5 py-1 text-right whitespace-nowrap tabular-nums text-red-600">{inr(l.expense)}</td>
                    <td className="px-2.5 py-1 text-right font-semibold whitespace-nowrap tabular-nums text-gray-900">{signedInr(Math.round((l.income - l.expense) * 100) / 100)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* ── Filters ── */}
        <div className="mb-5 grid grid-cols-2 gap-3 rounded-xl border bg-white p-3 shadow-sm sm:flex sm:flex-wrap sm:items-end sm:gap-4 sm:p-4">
          <div className="col-span-2 flex flex-col sm:col-span-1">
            <label className="mb-1 text-xs text-gray-500">Search</label>
            <input
              type="search"
              placeholder="Description, category or invoice #"
              className="h-10 w-full rounded-md border px-3 text-base focus:ring-2 focus:ring-green-500 sm:w-[240px] sm:text-sm"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          {locationOptions.length > 1 && (
            <div className="col-span-2 sm:col-span-1">
              <label className="mb-1 block text-xs text-gray-500">Location</label>
              <Select value={locationMissing ? ALL : locationFilter} onValueChange={setLocationFilter}>
                <SelectTrigger aria-label="Location" className="h-10 w-full sm:w-[170px]"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>{restricted ? "All my locations" : "All locations"}</SelectItem>
                  {locationOptions.map((l) => <SelectItem key={l.id} value={l.id}>{l.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}
          <div>
            <label className="mb-1 block text-xs text-gray-500">Type</label>
            <Select value={typeFilter} onValueChange={(v) => setTypeFilter(v as any)}>
              <SelectTrigger className="h-10 w-full sm:w-[130px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="All">All</SelectItem>
                <SelectItem value="income">Money in</SelectItem>
                <SelectItem value="expense">Expense</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <label className="mb-1 block text-xs text-gray-500">Payment mode</label>
            <Select value={modeFilter} onValueChange={(v) => setModeFilter(v as any)}>
              <SelectTrigger className="h-10 w-full sm:w-[130px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="All">All</SelectItem>
                <SelectItem value="Cash">Cash</SelectItem>
                <SelectItem value="GPay">GPay</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col">
            <label className="mb-1 text-xs text-gray-500">From</label>
            <input
              type="date"
              className="h-10 w-full rounded-md border px-2 text-base sm:px-3 sm:text-sm"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
            />
          </div>
          <div className="flex flex-col">
            <label className="mb-1 text-xs text-gray-500">To</label>
            <input
              type="date"
              className="h-10 w-full rounded-md border px-2 text-base sm:px-3 sm:text-sm"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
            />
          </div>
          <Button variant="ghost" className="col-span-2 h-10 sm:col-span-1" onClick={resetFilters}>Reset</Button>
        </div>

        {/* ── Transactions ── */}
        <Card className="rounded-xl shadow-sm">
          <CardHeader className="px-4 sm:px-6">
            <CardTitle>Transactions</CardTitle>
            <CardDescription>
              {filtered.length} entr{filtered.length === 1 ? "y" : "ies"}
            </CardDescription>
          </CardHeader>
          <CardContent className="px-4 sm:px-6">

            {/* Mobile: cards */}
            <div className="md:hidden">
              {loading ? (
                <p className="py-10 text-center text-sm text-gray-400">Loading...</p>
              ) : pageRows.length === 0 ? (
                <p className="py-10 text-center text-sm text-gray-400">
                  No entries for this period. Mark an invoice as Paid or add an expense.
                </p>
              ) : (
                <ul className="divide-y">
                  {pageRows.map((e) => {
                    const isIncome = e.entry_type === "income";
                    const bal = balanceById.get(e.id) ?? 0;
                    return (
                      <li key={e.id} className="py-3">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <p className="break-words text-sm font-medium text-gray-800">
                              {e.description}
                              {(e.source === "invoice" || e.source === "purchase") && (
                                <span className="ml-1.5 text-[11px] font-normal text-gray-400">auto</span>
                              )}
                              {e.source === "loan" && (
                                <span className="ml-1.5 rounded bg-amber-50 px-1 text-[11px] font-normal text-amber-700">loan</span>
                              )}
                            </p>
                            <p className="mt-0.5 text-xs text-gray-500">
                              {e.entry_date}{e.category ? ` · ${e.category}` : ""}
                            </p>
                          </div>
                          <div className="shrink-0 text-right">
                            <p className={`text-base font-bold ${isIncome ? "text-green-600" : "text-red-600"}`}>
                              {isIncome ? "+" : "−"}{inr(e.amount)}
                            </p>
                            {showBalance && (
                              <p className={`mt-0.5 text-[11px] ${bal < 0 ? "text-red-500" : "text-gray-500"}`}>
                                Bal: {signedInr(bal)}
                              </p>
                            )}
                          </div>
                        </div>
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          <span className={`inline-flex whitespace-nowrap items-center gap-1 rounded-full border px-2 py-0.5 text-xs ${
                            isIncome ? "border-green-200 bg-green-50 text-green-700" : "border-red-200 bg-red-50 text-red-700"
                          }`}>
                            {isIncome ? <ArrowDownLeft className="h-3 w-3" /> : <ArrowUpRight className="h-3 w-3" />}
                            {isIncome ? "Money in" : "Expense"}
                          </span>
                          <span className={`rounded-full border px-2 py-0.5 text-xs ${
                            e.payment_mode === "Cash"
                              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                              : "border-blue-200 bg-blue-50 text-blue-700"
                          }`}>{e.payment_mode}</span>
                          <span className="inline-flex items-center text-xs text-gray-600"><MapPin className="h-3 w-3" />{locationCell(e)}</span>
                          {e.created_by && (
                            <span className="rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-xs text-blue-700">
                              {e.created_by}
                            </span>
                          )}
                          {canDeleteRows && e.source === "manual" && (
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label="Delete entry"
                              className="ml-auto h-9 w-9 p-0 text-red-500"
                              onClick={() => handleDelete(e)}
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
              {!loading && showBalance && filtered.length > 0 && (
                <div className="mt-1 flex items-center justify-between rounded-lg border-t-2 bg-gray-50 px-3 py-3">
                  <span className="text-sm font-semibold text-gray-700">Closing balance</span>
                  <span className={`text-base font-bold ${totals.net < 0 ? "text-red-600" : "text-gray-900"}`}>
                    {signedInr(totals.net)}
                  </span>
                </div>
              )}
            </div>

            {/* Desktop: table */}
            <div className="hidden overflow-x-auto md:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Description</TableHead>
                    <TableHead>Category</TableHead>
                    <TableHead>Location</TableHead>
                    <TableHead>Payment mode</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                    <TableHead>Added by</TableHead>
                    {showBalance && <TableHead className="text-right">Balance</TableHead>}
                    <TableHead className="w-[60px]" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loading ? (
                    <TableRow>
                      <TableCell colSpan={tableColSpan} className="py-12 text-center text-gray-400">Loading...</TableCell>
                    </TableRow>
                  ) : pageRows.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={tableColSpan} className="py-12 text-center text-gray-400">
                        No entries for this period. Mark an invoice as Paid or add an expense.
                      </TableCell>
                    </TableRow>
                  ) : (
                    pageRows.map((e) => {
                      const isIncome = e.entry_type === "income";
                      const bal = balanceById.get(e.id) ?? 0;
                      return (
                        <TableRow key={e.id} className="transition hover:bg-gray-50">
                          <TableCell className="whitespace-nowrap">{e.entry_date}</TableCell>
                          <TableCell>
                            <span className={`inline-flex whitespace-nowrap items-center gap-1 rounded-full border px-2 py-0.5 text-xs ${
                              isIncome ? "border-green-200 bg-green-50 text-green-700" : "border-red-200 bg-red-50 text-red-700"
                            }`}>
                              {isIncome ? <ArrowDownLeft className="h-3 w-3" /> : <ArrowUpRight className="h-3 w-3" />}
                              {isIncome ? "Money in" : "Expense"}
                            </span>
                          </TableCell>
                          <TableCell className="max-w-[340px]">
                            <span className="whitespace-normal break-words text-sm text-gray-700">{e.description}</span>
                            {(e.source === "invoice" || e.source === "purchase") && (
                              <span className="ml-2 text-[11px] text-gray-400">auto</span>
                            )}
                            {e.source === "loan" && (
                              <button
                                onClick={() => navigate("/loans")}
                                className="ml-2 rounded bg-amber-50 px-1 text-[11px] text-amber-700 hover:underline"
                                title="Manage in Loans"
                              >
                                loan
                              </button>
                            )}
                          </TableCell>
                          <TableCell className="text-sm text-gray-500">{e.category || "—"}</TableCell>
                          <TableCell>{locationCell(e)}</TableCell>
                          <TableCell>
                            <span className={`whitespace-nowrap rounded-full border px-2 py-0.5 text-xs ${
                              e.payment_mode === "Cash"
                                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                : "border-blue-200 bg-blue-50 text-blue-700"
                            }`}>
                              {e.payment_mode}
                            </span>
                          </TableCell>
                          <TableCell className={`whitespace-nowrap text-right font-semibold ${isIncome ? "text-green-600" : "text-red-600"}`}>
                            {isIncome ? "+" : "−"}{inr(e.amount)}
                          </TableCell>
                          <TableCell>
                            {e.created_by ? (
                              <span className="whitespace-nowrap rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-xs text-blue-700">
                                {e.created_by}
                              </span>
                            ) : (
                              <span className="text-xs text-gray-400">Owner</span>
                            )}
                          </TableCell>
                          {showBalance && (
                            <TableCell className={`whitespace-nowrap text-right font-medium ${bal < 0 ? "text-red-600" : "text-gray-700"}`}>
                              {signedInr(bal)}
                            </TableCell>
                          )}
                          <TableCell className="text-right">
                            {canDeleteRows && e.source === "manual" && (
                              <Button
                                size="sm"
                                variant="ghost"
                                className="text-red-500 hover:text-red-700"
                                onClick={() => handleDelete(e)}
                                title="Delete expense"
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                  {!loading && showBalance && filtered.length > 0 && (
                    <TableRow className="border-t-2 bg-gray-50 font-semibold hover:bg-gray-50">
                      <TableCell colSpan={7} className="text-right text-sm text-gray-700">
                        Closing balance
                      </TableCell>
                      <TableCell className={`whitespace-nowrap text-right ${totals.net < 0 ? "text-red-600" : "text-gray-900"}`}>
                        {signedInr(totals.net)}
                      </TableCell>
                      <TableCell />
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </div>

            {filtered.length > 0 && (
              <div className="mt-4 flex flex-col gap-3 border-t pt-4 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-center text-sm text-gray-500 sm:text-left">
                  Showing {(safePage - 1) * ROWS_PER_PAGE + 1}–{Math.min(safePage * ROWS_PER_PAGE, filtered.length)} of {filtered.length}
                </p>
                <div className="flex items-center justify-between gap-2 sm:justify-end">
                  <Button size="sm" variant="outline" className="h-10" disabled={safePage <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                    <ChevronLeft className="mr-1 h-4 w-4" /> Previous
                  </Button>
                  <span className="px-2 text-sm text-gray-600">Page {safePage} of {totalPages}</span>
                  <Button size="sm" variant="outline" className="h-10" disabled={safePage >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))}>
                    Next <ChevronRight className="ml-1 h-4 w-4" />
                  </Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {/* ── Add entry dialog ── */}
        <Dialog open={showAdd} onOpenChange={(open) => { if (!open && !saving) closeAdd(); }}>
          <DialogContent className="max-h-[90vh] w-[calc(100%-1.5rem)] max-w-md overflow-y-auto rounded-2xl">
            <DialogHeader><DialogTitle>{entryKind === "income" ? "Add money in" : "Add expense"}</DialogTitle></DialogHeader>
            <div className="space-y-4">
              {/* ── Regular vs loan (admins only) ── */}
              {canLoans && (
                <div>
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      type="button"
                      variant={!isLoan ? "default" : "outline"}
                      className="h-11"
                      onClick={() => setIsLoan(false)}
                    >
                      {entryKind === "income" ? "Regular income" : "Regular expense"}
                    </Button>
                    <Button
                      type="button"
                      variant={isLoan ? "default" : "outline"}
                      className="h-11"
                      onClick={() => setIsLoan(true)}
                    >
                      <HandCoins className="mr-1.5 h-4 w-4" />
                      {entryKind === "income" ? "Borrowed / taken" : "Lent / given"}
                    </Button>
                  </div>
                  {isLoan && (
                    <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
                      {entryKind === "income"
                        ? "Money taken from a person or company: a loan we borrowed, or money they paid back to us. Saved in Loans and in cashflow as credit."
                        : "Money given to a person or company: a loan we gave, or money we paid back to them. Saved in Loans and in cashflow as debit."}
                    </p>
                  )}
                </div>
              )}

              {/* ── Who (loan only) ── */}
              {isLoan && (
                <div className="space-y-3">
                  <div>
                    <Label className="mb-1 block text-xs text-gray-500">
                      {entryKind === "income" ? "Taken from" : "Given to"} <span className="text-red-500">*</span>
                    </Label>
                    <Select value={partyId} onValueChange={setPartyId}>
                      <SelectTrigger className="h-11"><SelectValue placeholder="Select person or company" /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NEW_PARTY}>
                          <span className="flex items-center gap-1.5 font-medium text-green-700">
                            <Plus className="h-4 w-4" /> Add new person / company
                          </span>
                        </SelectItem>
                        {loanParties.map((p) => (
                          <SelectItem key={p.party_id} value={p.party_id}>
                            <span className="flex items-center gap-1.5">
                              {p.party_type === "company" ? <Building2 className="h-3.5 w-3.5" /> : <User className="h-3.5 w-3.5" />}
                              {p.name}
                              <span className="text-xs text-gray-400">· {partyBalanceText(p.balance)}</span>
                            </span>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  {partyId === NEW_PARTY && (
                    <div className="grid grid-cols-[1fr_auto] gap-2 rounded-lg border border-dashed p-3">
                      <Input
                        className="h-11"
                        placeholder={newPartyType === "company" ? "Company name" : "Person name"}
                        value={newPartyName}
                        onChange={(e) => setNewPartyName(e.target.value)}
                      />
                      <Select value={newPartyType} onValueChange={(v) => setNewPartyType(v as "person" | "company")}>
                        <SelectTrigger className="h-11 w-[120px]"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="person">Person</SelectItem>
                          <SelectItem value="company">Company</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <Label className="mb-1 block text-xs text-gray-500">Date</Label>
                  <Input className="h-11" type="date" value={form.date} onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))} />
                </div>
                <div>
                  <Label className="mb-1 block text-xs text-gray-500">Amount (₹) <span className="text-red-500">*</span></Label>
                  <Input
                    className="h-11"
                    type="number" inputMode="decimal" min={0} placeholder="0.00"
                    value={form.amount}
                    onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))}
                  />
                </div>
              </div>
              {openLocations.length > 0 && (
                <div>
                  <Label className="mb-1 block text-xs text-gray-500">Location <span className="text-red-500">*</span></Label>
                  <Select value={form.location} onValueChange={(v) => setForm((f) => ({ ...f, location: v }))}>
                    <SelectTrigger aria-label="Location of this entry" className="h-11"><SelectValue placeholder="Select location" /></SelectTrigger>
                    <SelectContent>{openLocations.map((l) => <SelectItem key={l.id} value={l.id}>{l.name}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
              )}
              <div>
                <Label className="mb-1 block text-xs text-gray-500">
                  {isLoan ? "Note" : "Description"} {!isLoan && <span className="text-red-500">*</span>}
                </Label>
                <Input
                  className="h-11"
                  placeholder={
                    isLoan
                      ? (entryKind === "income" ? "e.g. Short-term loan for stock (optional)" : "e.g. Repayment of March loan (optional)")
                      : (entryKind === "income" ? "e.g. Advance from customer" : "e.g. Shop rent for November")
                  }
                  value={form.description}
                  onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {!isLoan && (<div>
                  <Label className="mb-1 block text-xs text-gray-500">Category</Label>
                  <Select value={form.category} onValueChange={(v) => setForm((f) => ({ ...f, category: v }))}>
                    <SelectTrigger className="h-11"><SelectValue placeholder="Select category" /></SelectTrigger>
                    <SelectContent>
                      {(entryKind === "income" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES).map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>)}
                <div className={isLoan ? "sm:col-span-2" : ""}>
                  <Label className="mb-1 block text-xs text-gray-500">{entryKind === "income" ? "Received via" : "Paid via"} <span className="text-red-500">*</span></Label>
                  <Select value={form.mode} onValueChange={(v) => setForm((f) => ({ ...f, mode: v as Mode }))}>
                    <SelectTrigger className="h-11"><SelectValue placeholder="Select mode" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Cash">Cash</SelectItem>
                      <SelectItem value="GPay">GPay</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
                <Button variant="outline" className="h-11" onClick={closeAdd} disabled={saving}>Cancel</Button>
                <Button
                  onClick={handleAddEntry}
                  disabled={saving}
                  className={`h-11 ${entryKind === "income" ? "bg-green-600 text-white hover:bg-green-700" : "bg-red-600 text-white hover:bg-red-700"}`}
                >
                  {saving ? "Saving..." : isLoan ? (entryKind === "income" ? "Save money taken" : "Save money given") : entryKind === "income" ? "Add money in" : "Add expense"}
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      </div>
    </div>
  );
};

export default Cashflow;