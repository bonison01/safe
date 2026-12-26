// 📁 safesight/src/pages/Customers.tsx
// Customers: filters, B2B / B2C details (GST, place of supply, credit terms) and each customer's
// billed / due / last purchase. Tap a customer to see all their invoices, products and dues.
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { useCachedState } from "@/hooks/useCachedState";
import { useRole } from "@/hooks/useRole";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "@/hooks/use-toast";
import {
  ArrowLeft, Plus, Edit, Trash2, Users, Building2, Search, ChevronLeft, ChevronRight, Eye, AlertTriangle, User, Briefcase, FileSpreadsheet,
} from "lucide-react";
import Navbar from "@/components/Navbar";
import { INDIAN_STATES } from "@/pages/Invoices";
import {
  CATEGORIES, CUSTOMER_TYPES, categoryLabel, emptyStats, fetchAllInvoices, fetchCustomerSummaries, indexInvoices, loadCustomers, toCustomerRow, inr, isValidGstin, isValidPan, niceDate,
  panFromGstin, stateFromGstin, statsFor, type CustomerRecord, type CustomerStats, type CustomerType, type InvoiceLite,
} from "@/lib/customerStats";

const PAGE = 20;
const NONE = "__all__";

type Form = {
  customer_type: CustomerType; name: string; company_name: string; contact_person: string; email: string; phone: string;
  gstin: string; pan: string; address: string; city: string; state: string; pincode: string;
  category: string; payment_terms: string; credit_limit: string; notes: string;
};
const EMPTY: Form = {
  customer_type: "b2c", name: "", company_name: "", contact_person: "", email: "", phone: "",
  gstin: "", pan: "", address: "", city: "", state: "", pincode: "",
  category: "", payment_terms: "", credit_limit: "", notes: "",
};
const TERMS = [
  { value: "0", label: "Immediate" }, { value: "7", label: "7 days" }, { value: "15", label: "15 days" },
  { value: "30", label: "30 days" }, { value: "45", label: "45 days" }, { value: "60", label: "60 days" }, { value: "90", label: "90 days" },
];

const SORTS = [
  { value: "recent", label: "Recent purchase" },
  { value: "added", label: "Newest added" },
  { value: "name", label: "Name A–Z" },
  { value: "due", label: "Highest due" },
  { value: "billed", label: "Most billed" },
];
const BALANCES = [
  { value: NONE, label: "All" },
  { value: "due", label: "Has dues" },
  { value: "overdue", label: "Overdue" },
  { value: "limit", label: "Over credit limit" },
  { value: "none", label: "No invoices yet" },
];

const typeBadge = (t?: string | null) =>
  t === "b2b"
    ? <span className="inline-flex items-center gap-1 rounded-full bg-violet-100 px-2 py-0.5 text-[11px] font-semibold text-violet-800"><Briefcase className="h-3 w-3" />B2B</span>
    : <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-semibold text-sky-800"><User className="h-3 w-3" />B2C</span>;

const Customers = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { canDelete, can } = useRole();
  const canEditCustomers = can ? can("customers") : true;

  const [customers, setCustomers, hasCustomers] = useCachedState<CustomerRecord[]>("customers", []);
  // Totals per customer: worked out by the database (fast), or from the invoices if that isn't installed yet
  const [summaries, setSummaries] = useCachedState<Map<string, CustomerStats> | null>("customer-summaries", null);
  const [invoices, setInvoices] = useCachedState<InvoiceLite[]>("customers-invoices", []);
  const [loadingCustomers, setLoadingCustomers] = useState(true);

  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<CustomerRecord | null>(null);
  const [form, setForm] = useState<Form>(EMPTY);
  const [isSaving, setIsSaving] = useState(false);

  // ── Filters ──
  const [search, setSearch] = useState("");
  const [type, setType] = useState<string>(NONE);
  const [category, setCategory] = useState<string>(NONE);
  const [stateF, setStateF] = useState<string>(NONE);
  const [balance, setBalance] = useState<string>(NONE);
  const [sort, setSort] = useState("recent");
  const [page, setPage] = useState(1);

  useEffect(() => { if (user) loadAll(); }, [user]);
  useEffect(() => { setPage(1); }, [search, type, category, stateF, balance, sort]);

  const loadAll = async () => {
    setLoadingCustomers(true);
    const [c, sums] = await Promise.allSettled([loadCustomers(), fetchCustomerSummaries()]);
    if (c.status === "fulfilled") setCustomers(c.value);
    else toast({ title: "Error", description: "Failed to load customers", variant: "destructive" });
    const m = sums.status === "fulfilled" ? sums.value : null;
    setSummaries(m);
    // Totals couldn't be read from the database: work them out from the invoices here
    if (!m) setInvoices(await fetchAllInvoices().catch(() => []));
    else setInvoices([]);
    setLoadingCustomers(false);
  };

  // ── Each customer's invoices + numbers ──
  const statsById = useMemo(() => {
    const m = new Map<string, CustomerStats>();
    if (summaries) {
      customers.forEach((c) => {
        const st = summaries.get(c.id) ?? emptyStats();
        m.set(c.id, { ...st, overLimit: !!c.credit_limit && st.due > c.credit_limit });
      });
      return m;
    }
    const find = indexInvoices(invoices);
    customers.forEach((c) => m.set(c.id, statsFor(find(c), c)));
    return m;
  }, [customers, invoices, summaries]);

  const states = useMemo(() => [...new Set(customers.map((c) => c.state).filter(Boolean) as string[])].sort(), [customers]);
  const typeCounts = useMemo(() => ({
    all: customers.length,
    b2b: customers.filter((c) => c.customer_type === "b2b").length,
    b2c: customers.filter((c) => c.customer_type !== "b2b").length,
  }), [customers]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = customers.filter((c) => {
      const s = statsById.get(c.id)!;
      if (q && ![c.name, c.company_name, c.email, c.phone, c.gstin, c.city, c.contact_person]
        .some((v) => (v ?? "").toLowerCase().includes(q))) return false;
      if (type !== NONE && (c.customer_type === "b2b" ? "b2b" : "b2c") !== type) return false;
      if (category !== NONE && (c.category ?? "") !== category) return false;
      if (stateF !== NONE && (c.state ?? "") !== stateF) return false;
      if (balance === "due" && s.due <= 0) return false;
      if (balance === "overdue" && s.overdueCount === 0) return false;
      if (balance === "limit" && !s.overLimit) return false;
      if (balance === "none" && s.count > 0) return false;
      return true;
    });
    const st = (c: CustomerRecord) => statsById.get(c.id)!;
    return list.sort((a, b) => {
      switch (sort) {
        case "name": return a.name.localeCompare(b.name);
        case "due": return st(b).due - st(a).due;
        case "billed": return st(b).billed - st(a).billed;
        case "added": return (b.created_at ?? "").localeCompare(a.created_at ?? "");
        default: return (st(b).lastDate ?? b.created_at ?? "").localeCompare(st(a).lastDate ?? a.created_at ?? "");
      }
    });
  }, [customers, statsById, search, type, category, stateF, balance, sort]);

  const pages = Math.max(1, Math.ceil(filtered.length / PAGE));
  const cur = Math.min(page, pages);
  const shown = filtered.slice((cur - 1) * PAGE, cur * PAGE);
  const filtersOn = search || type !== NONE || category !== NONE || stateF !== NONE || balance !== NONE;
  const resetFilters = () => { setSearch(""); setType(NONE); setCategory(NONE); setStateF(NONE); setBalance(NONE); setSort("recent"); };

  // ── Add / edit ──
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));
  const onGstin = (raw: string) => {
    const g = raw.toUpperCase().replace(/\s/g, "").slice(0, 15);
    setForm((f) => ({
      ...f, gstin: g,
      ...(g.length >= 2 && stateFromGstin(g) && !f.state ? { state: stateFromGstin(g)! } : {}),
      ...(isValidGstin(g) && !f.pan ? { pan: panFromGstin(g)! } : {}),
      ...(g ? { customer_type: "b2b" as CustomerType } : {}),
    }));
  };

  const openAdd = () => {
    if (!canEditCustomers) return;
    setEditingCustomer(null);
    setForm(EMPTY);
    setIsDialogOpen(true);
  };
  const openEdit = (c: CustomerRecord) => {
    if (!canEditCustomers) return;
    setEditingCustomer(c);
    setForm({
      customer_type: c.customer_type === "b2b" ? "b2b" : "b2c",
      name: c.name ?? "", company_name: c.company_name ?? "", contact_person: c.contact_person ?? "",
      email: c.email ?? "", phone: c.phone ?? "", gstin: c.gstin ?? "", pan: c.pan ?? "",
      address: c.address ?? "", city: c.city ?? "", state: c.state ?? "", pincode: c.pincode ?? "",
      category: c.category ?? "", payment_terms: c.payment_terms != null ? String(c.payment_terms) : "",
      credit_limit: c.credit_limit != null ? String(c.credit_limit) : "", notes: c.notes ?? "",
    });
    setIsDialogOpen(true);
  };

  const validate = (): string | null => {
    if (!form.name.trim()) return "Customer name is required.";
    if (!form.email.trim() && !form.phone.trim()) return "Add a phone number or an email.";
    if (form.email.trim() && !/^\S+@\S+\.\S+$/.test(form.email.trim())) return "That email doesn't look right.";
    if (form.gstin && !isValidGstin(form.gstin)) return "GSTIN should be 15 characters, like 14ABCDE1234F1Z5.";
    if (form.pan && !isValidPan(form.pan)) return "PAN should be 10 characters, like ABCDE1234F.";
    if (form.pincode && !/^[1-9][0-9]{5}$/.test(form.pincode.trim())) return "PIN code should be 6 digits.";
    if (form.credit_limit && !(Number(form.credit_limit) >= 0)) return "Credit limit should be a number.";
    return null;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditCustomers) {
      toast({ title: "Access denied", description: "You don't have permission to manage customers.", variant: "destructive" });
      return;
    }
    const problem = validate();
    if (problem) { toast({ title: "Check the details", description: problem, variant: "destructive" }); return; }
    if (!user) return;
    const t = (v: string) => v.trim() || null;
    const row = {
      customer_type: form.customer_type,
      name: form.name.trim(),
      company_name: form.customer_type === "b2b" ? t(form.company_name) : null,
      contact_person: form.customer_type === "b2b" ? t(form.contact_person) : null,
      email: t(form.email), phone: t(form.phone),
      gstin: t(form.gstin.toUpperCase()), pan: t(form.pan.toUpperCase()),
      address: t(form.address), city: t(form.city), state: t(form.state), pincode: t(form.pincode),
      category: t(form.category),
      payment_terms: form.payment_terms === "" ? null : Number(form.payment_terms),
      credit_limit: form.credit_limit === "" ? null : Number(form.credit_limit),
      notes: t(form.notes),
    };
    setIsSaving(true);
    try {
      const { error } = editingCustomer
        ? await supabase.from("customers").update(toCustomerRow(row)).eq("id", editingCustomer.id)
        : await supabase.from("customers").insert(toCustomerRow(row) as any);
      if (error) throw error;
      toast({ title: editingCustomer ? "Customer updated" : "Customer added", description: row.name });
      setIsDialogOpen(false);
      loadAll();
    } catch (err: any) {
      const msg = `${err?.message ?? ""} ${err?.details ?? ""}`;
      toast({
        title: "Couldn't save customer",
        description: err?.code === "23505" && /gstin/i.test(msg) ? "Another customer already has this GSTIN." : err?.message || "Failed to save customer",
        variant: "destructive",
      });
    }
    setIsSaving(false);
  };

  const handleDelete = async (c: CustomerRecord) => {
    if (!canDelete) {
      toast({ title: "Access denied", description: "Only admins can delete customers.", variant: "destructive" });
      return;
    }
    if (!window.confirm(`Delete ${c.name}? Their invoices are kept.`)) return;
    const { error } = await supabase.from("customers").delete().eq("id", c.id);
    if (error) toast({ title: "Error", description: "Failed to delete customer", variant: "destructive" });
    else { toast({ title: "Customer deleted" }); loadAll(); }
  };

  // ── CSV of the filtered list ──
  const exportCsv = () => {
    if (!filtered.length) return;
    const esc = (v: unknown) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const head = ["Name", "Type", "Category", "Company", "Contact person", "Phone", "Email", "GSTIN", "PAN", "Address", "City", "State", "PIN",
      "Payment terms (days)", "Credit limit", "Invoices", "Billed", "Paid", "Due", "Overdue", "Last purchase", "Notes"];
    const rows = filtered.map((c) => {
      const s = statsById.get(c.id)!;
      return [c.name, c.customer_type === "b2b" ? "B2B" : "B2C", categoryLabel(c.category), c.company_name, c.contact_person, c.phone, c.email,
        c.gstin, c.pan, c.address, c.city, c.state, c.pincode, c.payment_terms ?? "", c.credit_limit ?? "",
        s.count, s.billed.toFixed(2), s.paid.toFixed(2), s.due.toFixed(2), s.overdue.toFixed(2), s.lastDate ?? "", c.notes];
    });
    const blob = new Blob(["﻿" + [head, ...rows].map((r) => r.map(esc).join(",")).join("\n")], { type: "text/csv;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = "customers.csv"; a.click(); URL.revokeObjectURL(a.href);
  };

  const isB2B = form.customer_type === "b2b";

  const renderActions = (c: CustomerRecord) => (
    <div className="flex justify-end gap-1.5">
      <Button size="sm" variant="outline" className="h-10 w-10 p-0 sm:h-9 sm:w-9" aria-label="View customer" onClick={() => navigate(`/customers/${c.id}`)}>
        <Eye className="h-4 w-4" />
      </Button>
      {canEditCustomers && (
        <Button size="sm" variant="outline" className="h-10 w-10 p-0 sm:h-9 sm:w-9" aria-label="Edit customer" onClick={() => openEdit(c)}>
          <Edit className="h-4 w-4" />
        </Button>
      )}
      {canDelete && (
        <Button size="sm" variant="outline" className="h-10 w-10 p-0 text-red-600 hover:text-red-700 sm:h-9 sm:w-9" aria-label="Delete customer" onClick={() => handleDelete(c)}>
          <Trash2 className="h-4 w-4" />
        </Button>
      )}
    </div>
  );

  const money = (s: CustomerStats) => (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
      <span className="text-gray-500">Billed <b className="text-gray-800">{inr(s.billed)}</b></span>
      {s.due > 0 && (
        <span className={s.overdueCount ? "font-semibold text-red-600" : "text-amber-700"}>
          Due {inr(s.due)}{s.overdueCount ? ` · ${s.overdueCount} overdue` : ""}
        </span>
      )}
      {s.overLimit && <span className="inline-flex items-center gap-0.5 text-red-600"><AlertTriangle className="h-3 w-3" />Over limit</span>}
    </div>
  );

  const sel = (value: string, onChange: (v: string) => void, options: { value: string; label: string }[], cls = "w-full sm:w-[150px]") => (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className={`h-10 ${cls}`}><SelectValue /></SelectTrigger>
      <SelectContent>{options.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
    </Select>
  );

  return (
    <div className="min-h-screen bg-gradient-to-br from-green-50 via-white to-purple-50">
      <Navbar />
      <div className="container mx-auto px-4 py-5 sm:py-8">
        <div className="mb-5 flex flex-col gap-4 sm:mb-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <Button onClick={() => navigate("/")} variant="ghost" size="sm" className="-ml-2 mb-1 h-9 px-2 text-gray-600">
              <ArrowLeft className="mr-1 h-4 w-4" /> Dashboard
            </Button>
            <h1 className="bg-gradient-to-r from-green-600 to-purple-600 bg-clip-text text-2xl font-bold text-transparent sm:text-3xl">
              Customer Management
            </h1>
            <p className="text-sm text-gray-600">
              Manage your customer database
            </p>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" className="h-11" onClick={exportCsv} disabled={!filtered.length}>
              <FileSpreadsheet className="mr-2 h-4 w-4" /> Export
            </Button>
            {canEditCustomers && (
              <Button onClick={openAdd} className="h-11 flex-1 bg-gradient-to-r from-green-600 to-purple-600 hover:from-green-700 hover:to-purple-700 sm:flex-none">
                <Plus className="mr-2 h-4 w-4" /> Add Customer
              </Button>
            )}
          </div>
        </div>

        {/* ── Type tabs ── */}
        <div className="mb-3 flex gap-2 overflow-x-auto">
          {([[NONE, "All", typeCounts.all], ["b2b", "B2B", typeCounts.b2b], ["b2c", "B2C", typeCounts.b2c]] as const).map(([v, l, n]) => (
            <button key={v} type="button" onClick={() => setType(v)}
              className={`h-9 shrink-0 rounded-full border px-4 text-sm font-medium transition ${type === v ? "border-green-700 bg-green-700 text-white" : "border-gray-200 bg-white text-gray-700 hover:border-gray-300"}`}>
              {l} <span className={type === v ? "text-white/70" : "text-gray-400"}>{n}</span>
            </button>
          ))}
        </div>

        {/* ── Filters ── */}
        <div className="mb-5 grid grid-cols-2 gap-3 rounded-xl border bg-white p-3 shadow-sm sm:flex sm:flex-wrap sm:items-end sm:p-4">
          <div className="col-span-2 sm:col-span-1">
            <label className="mb-1 block text-xs text-gray-500">Search</label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <Input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name, phone, GSTIN, city…"
                className="h-10 pl-9 text-base sm:w-[240px] sm:text-sm" />
            </div>
          </div>
          <div><label className="mb-1 block text-xs text-gray-500">Category</label>
            {sel(category, setCategory, [{ value: NONE, label: "All" }, ...CATEGORIES])}</div>
          <div><label className="mb-1 block text-xs text-gray-500">State</label>
            {sel(stateF, setStateF, [{ value: NONE, label: "All" }, ...states.map((s) => ({ value: s, label: s }))])}</div>
          <div><label className="mb-1 block text-xs text-gray-500">Balance</label>
            {sel(balance, setBalance, BALANCES)}</div>
          <div><label className="mb-1 block text-xs text-gray-500">Sort by</label>
            {sel(sort, setSort, SORTS, "w-full sm:w-[165px]")}</div>
          {filtersOn && <Button variant="ghost" className="h-10" onClick={resetFilters}>Reset</Button>}
        </div>

        <Card>
          <CardHeader className="px-4 sm:px-6">
            <CardTitle className="flex items-center gap-2"><Users className="h-5 w-5" /> Customer List</CardTitle>
            <CardDescription>
              {filtersOn ? `${filtered.length} of ${customers.length}` : customers.length} customer{customers.length !== 1 ? "s" : ""}
            </CardDescription>
          </CardHeader>
          <CardContent className="px-3 sm:px-6">
            {loadingCustomers && !hasCustomers ? (
              <div className="space-y-2">{[0, 1, 2].map((i) => <div key={i} className="h-16 animate-pulse rounded-xl bg-gray-100" />)}</div>
            ) : shown.length === 0 ? (
              <div className="py-12 text-center">
                <Users className="mx-auto mb-4 h-12 w-12 text-gray-300" />
                <p className="text-gray-500">{customers.length ? "No customers match these filters." : "No customers yet."}</p>
                {filtersOn && <Button variant="link" onClick={resetFilters}>Clear filters</Button>}
              </div>
            ) : (
              <>
                {/* Mobile: cards */}
                <ul className="space-y-3 md:hidden">
                  {shown.map((c) => {
                    const s = statsById.get(c.id)!;
                    return (
                      <li key={c.id} className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
                        <div className="flex items-start justify-between gap-3">
                          <button type="button" className="min-w-0 flex-1 text-left" onClick={() => navigate(`/customers/${c.id}`)}>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <p className="truncate text-base font-semibold text-gray-900">{c.name}</p>
                              {typeBadge(c.customer_type)}
                            </div>
                            {c.company_name && <p className="truncate text-sm text-gray-600">{c.company_name}</p>}
                            <p className="truncate text-sm text-gray-500">{[c.phone, c.email].filter(Boolean).join(" · ")}</p>
                            {c.gstin && <p className="mt-0.5 font-mono text-xs text-gray-500">GSTIN {c.gstin}</p>}
                            <div className="mt-2">{money(s)}</div>
                            <p className="mt-1 text-xs text-gray-400">{s.lastDate ? `Last purchase ${niceDate(s.lastDate)}` : "No invoices yet"}</p>
                          </button>
                          <div className="shrink-0">{renderActions(c)}</div>
                        </div>
                      </li>
                    );
                  })}
                </ul>

                {/* Desktop / tablet: table */}
                <div className="hidden overflow-x-auto md:block">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Customer</TableHead>
                        <TableHead>Contact</TableHead>
                        <TableHead>GSTIN / Place</TableHead>
                        <TableHead className="text-right">Billed</TableHead>
                        <TableHead className="text-right">Due</TableHead>
                        <TableHead>Last purchase</TableHead>
                        <TableHead className="text-right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {shown.map((c) => {
                        const s = statsById.get(c.id)!;
                        return (
                          <TableRow key={c.id} className="cursor-pointer hover:bg-gray-50" onClick={() => navigate(`/customers/${c.id}`)}>
                            <TableCell>
                              <div className="flex items-center gap-1.5">
                                <span className="font-medium">{c.name}</span>{typeBadge(c.customer_type)}
                              </div>
                              <div className="text-xs text-gray-500">{[c.company_name, categoryLabel(c.category)].filter(Boolean).join(" · ") || "—"}</div>
                            </TableCell>
                            <TableCell className="text-sm">
                              <div>{c.phone || "—"}</div>
                              <div className="max-w-[200px] truncate text-xs text-gray-500">{c.email}</div>
                            </TableCell>
                            <TableCell className="text-sm">
                              <div className="font-mono text-xs">{c.gstin || "—"}</div>
                              <div className="text-xs text-gray-500">{[c.city, c.state].filter(Boolean).join(", ")}</div>
                            </TableCell>
                            <TableCell className="text-right text-sm">
                              {inr(s.billed)}<div className="text-xs text-gray-400">{s.count} invoice{s.count !== 1 ? "s" : ""}</div>
                            </TableCell>
                            <TableCell className="text-right text-sm">
                              {s.due > 0 ? (
                                <>
                                  <span className={s.overdueCount ? "font-semibold text-red-600" : "text-amber-700"}>{inr(s.due)}</span>
                                  {s.overdueCount > 0 && <div className="text-xs text-red-500">{s.overdueCount} overdue</div>}
                                  {s.overLimit && <div className="text-xs text-red-500">Over limit</div>}
                                </>
                              ) : <span className="text-gray-400">—</span>}
                            </TableCell>
                            <TableCell className="text-sm text-gray-600">{niceDate(s.lastDate)}</TableCell>
                            <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>{renderActions(c)}</TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>

                {filtered.length > PAGE && (
                  <div className="mt-4 flex items-center justify-between gap-2 border-t pt-4">
                    <p className="text-sm text-gray-500">{(cur - 1) * PAGE + 1}–{Math.min(cur * PAGE, filtered.length)} of {filtered.length}</p>
                    <div className="flex items-center gap-2">
                      <Button size="sm" variant="outline" className="h-10" disabled={cur <= 1} onClick={() => setPage(cur - 1)}><ChevronLeft className="h-4 w-4" /></Button>
                      <span className="text-sm text-gray-600">{cur} / {pages}</span>
                      <Button size="sm" variant="outline" className="h-10" disabled={cur >= pages} onClick={() => setPage(cur + 1)}><ChevronRight className="h-4 w-4" /></Button>
                    </div>
                  </div>
                )}
              </>
            )}
          </CardContent>
        </Card>
      </div>

      {/* ── Add / edit ── */}
      <Dialog open={isDialogOpen} onOpenChange={(o) => !isSaving && setIsDialogOpen(o)}>
        <DialogContent className="max-h-[92vh] w-[calc(100%-1.5rem)] overflow-y-auto rounded-2xl sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editingCustomer ? "Edit customer" : "Add customer"}</DialogTitle>
            <DialogDescription>B2B customers' GSTIN and state are filled into their invoices automatically.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-5">
            {/* Type */}
            <div className="grid grid-cols-2 gap-2">
              {CUSTOMER_TYPES.map((t) => (
                <button key={t.value} type="button" onClick={() => set("customer_type", t.value)}
                  className={`rounded-xl border p-3 text-left transition ${form.customer_type === t.value ? "border-green-700 bg-green-50 ring-2 ring-green-700/20" : "border-gray-200 hover:border-gray-300"}`}>
                  <span className="flex items-center gap-1.5 font-semibold">{t.value === "b2b" ? <Briefcase className="h-4 w-4" /> : <User className="h-4 w-4" />}{t.label}</span>
                  <span className="text-xs text-gray-500">{t.hint}</span>
                </button>
              ))}
            </div>

            <section className="grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <Label>{isB2B ? "Customer / business name *" : "Customer name *"}</Label>
                <Input className="h-11" value={form.name} onChange={(e) => set("name", e.target.value)} autoComplete="name" />
              </div>
              {isB2B && (
                <>
                  <div><Label>Legal / trade name</Label><Input className="h-11" value={form.company_name} onChange={(e) => set("company_name", e.target.value)} /></div>
                  <div><Label>Contact person</Label><Input className="h-11" value={form.contact_person} onChange={(e) => set("contact_person", e.target.value)} /></div>
                </>
              )}
              <div><Label>Phone</Label><Input className="h-11" type="tel" inputMode="tel" value={form.phone} onChange={(e) => set("phone", e.target.value)} /></div>
              <div><Label>Email</Label><Input className="h-11" type="email" inputMode="email" value={form.email} onChange={(e) => set("email", e.target.value)} /></div>
            </section>

            <section className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label>GSTIN {isB2B ? "" : <span className="text-gray-400">(if registered)</span>}</Label>
                <Input className="h-11 font-mono uppercase" value={form.gstin} onChange={(e) => onGstin(e.target.value)} placeholder="14ABCDE1234F1Z5" maxLength={15} />
                {form.gstin && !isValidGstin(form.gstin) && <p className="mt-1 text-xs text-amber-700">{15 - form.gstin.length > 0 ? `${15 - form.gstin.length} more characters` : "Check the GSTIN format"}</p>}
              </div>
              <div>
                <Label>PAN</Label>
                <Input className="h-11 font-mono uppercase" value={form.pan} onChange={(e) => set("pan", e.target.value.toUpperCase().slice(0, 10))} placeholder="ABCDE1234F" maxLength={10} />
              </div>
            </section>

            <section className="grid gap-3 sm:grid-cols-3">
              <div className="sm:col-span-3">
                <Label>Billing address</Label>
                <Textarea rows={2} value={form.address} onChange={(e) => set("address", e.target.value)} />
              </div>
              <div><Label>City</Label><Input className="h-11" value={form.city} onChange={(e) => set("city", e.target.value)} /></div>
              <div>
                <Label>State (place of supply)</Label>
                <Select value={form.state || NONE} onValueChange={(v) => set("state", v === NONE ? "" : v)}>
                  <SelectTrigger className="h-11"><SelectValue /></SelectTrigger>
                  <SelectContent className="max-h-72">
                    <SelectItem value={NONE}>—</SelectItem>
                    {INDIAN_STATES.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                    {form.state && !INDIAN_STATES.includes(form.state) && <SelectItem value={form.state}>{form.state}</SelectItem>}
                  </SelectContent>
                </Select>
              </div>
              <div><Label>PIN code</Label><Input className="h-11" inputMode="numeric" maxLength={6} value={form.pincode} onChange={(e) => set("pincode", e.target.value.replace(/\D/g, ""))} /></div>
            </section>

            <section className="grid gap-3 sm:grid-cols-3">
              <div>
                <Label>Category</Label>
                <Select value={form.category || NONE} onValueChange={(v) => set("category", v === NONE ? "" : v)}>
                  <SelectTrigger className="h-11"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value={NONE}>—</SelectItem>{CATEGORIES.map((c) => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div>
                <Label>Payment terms</Label>
                <Select value={form.payment_terms || NONE} onValueChange={(v) => set("payment_terms", v === NONE ? "" : v)}>
                  <SelectTrigger className="h-11"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>—</SelectItem>
                    {TERMS.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
                    {form.payment_terms && !TERMS.some((t) => t.value === form.payment_terms) && <SelectItem value={form.payment_terms}>{form.payment_terms} days</SelectItem>}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>Credit limit (₹)</Label>
                <Input className="h-11" type="number" inputMode="decimal" min={0} value={form.credit_limit} onChange={(e) => set("credit_limit", e.target.value)} placeholder="No limit" />
              </div>
              <div className="sm:col-span-3">
                <Label>Notes</Label>
                <Textarea rows={2} value={form.notes} onChange={(e) => set("notes", e.target.value)} placeholder="Delivery timings, preferred payment, etc." />
              </div>
            </section>

            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button type="button" variant="outline" className="h-11" onClick={() => setIsDialogOpen(false)} disabled={isSaving}>Cancel</Button>
              <Button type="submit" className="h-11 bg-gradient-to-r from-green-600 to-purple-600" disabled={isSaving}>
                {isSaving ? "Saving…" : editingCustomer ? "Save changes" : "Add customer"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default Customers;