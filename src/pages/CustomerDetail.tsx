// 📁 safesight/src/pages/CustomerDetail.tsx
// One customer: details, totals, credit use, monthly purchases, every invoice,
// products they buy (useful for B2B) and open dues with ageing + a WhatsApp reminder.
import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { useCachedState } from "@/hooks/useCachedState";
import { loadBusinessSettings, loadCustomerInvoices } from "@/lib/invoiceData";
import Navbar from "@/components/Navbar";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { useInvoicePrefs } from "@/hooks/useInvoicePrefs";
import type { BusinessSettings } from "@/lib/invoiceTemplates";
import {
  PERIODS, STATEMENT_PARTS, downloadStatementCsv, downloadStatementPdf, fetchFullInvoices, inRange, periodRange, type PeriodKey, type StatementParts,
} from "@/lib/statementPdf";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toast } from "@/hooks/use-toast";
import {
  AlertTriangle, ArrowLeft, Briefcase, Calendar, Download, FileSpreadsheet, FileText, Loader2, Mail, MapPin, MessageCircle, Package, Phone, User, Wallet,
} from "lucide-react";
import {
  categoryLabel, dueDateOf, inr, isOverdue, loadCustomers, monthly, niceDate, productsBought, statsFor,
  type CustomerRecord, type InvoiceLite,
} from "@/lib/customerStats";

// Local YYYY-MM-DD (toISOString would shift the date back a day in India)
const ymd = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

const statusCls = (s?: string | null) =>
  s === "Paid" ? "bg-green-50 text-green-700 border-green-200"
  : s === "Partial" ? "bg-yellow-50 text-yellow-700 border-yellow-200"
  : "bg-red-50 text-red-600 border-red-200";

const itemsText = (i: InvoiceLite) => {
  let items: any[] = [];
  if (Array.isArray(i.items)) items = i.items;
  else if (typeof i.items === "string") { try { items = JSON.parse(i.items); } catch { /* ignore */ } }
  return items.map((it) => it?.description).filter(Boolean).join(", ") || "—";
};

const CustomerDetail = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [customer, setCustomer] = useCachedState<CustomerRecord | null>(`customer:${id}`, null);
  const [invoices, setInvoices, hasInvoices] = useCachedState<InvoiceLite[]>(`customer-invoices:${id}`, []);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [statusF, setStatusF] = useState<"All" | "Paid" | "Partial" | "Unpaid">("All");

  // ── Statement download ──
  const { prefs } = useInvoicePrefs();
  const [business, setBusiness] = useState<BusinessSettings>({});
  const [stmtOpen, setStmtOpen] = useState(false);
  const [period, setPeriod] = useState<PeriodKey>("this_fy");
  const [range, setRange] = useState(periodRange("this_fy"));
  const [format, setFormat] = useState<"pdf" | "csv">("pdf");
  const [withInvoices, setWithInvoices] = useState(false);
  const [onlyUnpaid, setOnlyUnpaid] = useState(false);
  const [parts, setParts] = useState<StatementParts>("both");
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    loadBusinessSettings().then(setBusiness).catch(() => { /* statement shows without company details */ });
  }, [user]);

  useEffect(() => {
    if (!user || !id) return;
    let alive = true;
    (async () => {
      setLoading(true);
      let c: CustomerRecord | null = null;
      try { c = (await loadCustomers(id))[0] ?? null; } catch { c = null; }
      if (!alive) return;
      if (!c) { setNotFound(true); setLoading(false); return; }
      setCustomer(c);
      try {
        const all = await loadCustomerInvoices({ id: c.id, name: c.name, email: c.email });
        if (alive) setInvoices(all as unknown as InvoiceLite[]);
      } catch (e: any) {
        if (alive) toast({ title: "Couldn't load invoices", description: e?.message, variant: "destructive" });
      }
      if (alive) setLoading(false);
    })();
    return () => { alive = false; };
  }, [user, id]);

  const s = useMemo(() => statsFor(invoices, customer ?? undefined), [invoices, customer]);
  const products = useMemo(() => productsBought(invoices), [invoices]);
  const months = useMemo(() => monthly(invoices, 12), [invoices]);
  const maxMonth = Math.max(1, ...months.map((m) => m.amount));
  const open = useMemo(() => invoices.filter((i) => i.payment_status !== "Paid").sort((a, b) => (a.date < b.date ? -1 : 1)), [invoices]);
  const shownInvoices = statusF === "All" ? invoices : invoices.filter((i) => (i.payment_status ?? "Unpaid") === statusF);
  const terms = customer?.payment_terms ?? null;

  const choosePeriod = (k: PeriodKey) => { setPeriod(k); if (k !== "custom") setRange(periodRange(k)); };
  const stmtInvoices = useMemo(
    () => invoices.filter((i) => inRange(i, range.from, range.to) && (!onlyUnpaid || i.payment_status !== "Paid")),
    [invoices, range, onlyUnpaid],
  );

  const downloadStatement = async () => {
    if (!customer) return;
    if (range.from && range.to && range.from > range.to) {
      toast({ title: "Check the dates", description: "'From' is after 'To'.", variant: "destructive" });
      return;
    }
    if (!stmtInvoices.length && !window.confirm("No invoices in this period. Download an empty statement?")) return;
    const safe = customer.name.replace(/[^\w-]+/g, "_");
    const kind = format === "pdf" && parts === "summary" ? "Summary" : format === "pdf" && parts === "details" ? "Details" : "Statement";
    const name = `${kind}-${safe}-${range.from || "start"}-to-${range.to || "today"}`;
    const opts = { customer, invoices: stmtInvoices, business, prefs, from: range.from, to: range.to, onlyUnpaid, parts };
    try {
      let full: any[] | null = null;
      if (withInvoices && stmtInvoices.length) {
        setBusy("Loading invoices…");
        full = await fetchFullInvoices(stmtInvoices.map((i) => i.id));
      }
      if (format === "csv") {
        downloadStatementCsv(opts, full, `${name}.csv`);
      } else {
        setBusy("Preparing PDF…");
        await downloadStatementPdf(opts, full, `${name}.pdf`, (done, total) =>
          setBusy(total > 1 ? `Creating page ${Math.min(done + 1, total)} of ${total}…` : "Creating PDF…"));
      }
      toast({ title: "Statement downloaded", description: `${stmtInvoices.length} invoice${stmtInvoices.length !== 1 ? "s" : ""}${full ? " with full details" : ""}` });
      setStmtOpen(false);
    } catch (err: any) {
      toast({ title: "Couldn't create the statement", description: err?.message ?? String(err), variant: "destructive" });
    } finally {
      setBusy(null);
    }
  };

  const reminderUrl = () => {
    if (!customer?.phone) return null;
    let digits = customer.phone.replace(/\D/g, "");
    if (digits.length === 10) digits = `91${digits}`;
    const lines = open.slice(0, 10).map((i) => `• ${i.invoice_number} (${niceDate(i.date)}): ${inr(i.total - (i.amount_paid ?? 0))}`);
    const text = `Hello ${customer.contact_person || customer.name},\nA gentle reminder that ${inr(s.due)} is pending:\n${lines.join("\n")}\nThank you!`;
    return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
  };

  if (loading && !notFound && !(customer && hasInvoices)) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-green-50 via-white to-purple-50">
        <Navbar />
        <div className="container mx-auto space-y-3 px-4 py-8">{[0, 1, 2].map((i) => <div key={i} className="h-24 animate-pulse rounded-xl bg-gray-100" />)}</div>
      </div>
    );
  }

  if (notFound || !customer) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-green-50 via-white to-purple-50">
        <Navbar />
        <div className="px-4 py-24 text-center">
          <User className="mx-auto mb-3 h-10 w-10 text-gray-300" />
          <p className="font-semibold text-gray-800">Customer not found</p>
          <p className="text-sm text-gray-500">They may have been deleted, or they're outside the history you can see.</p>
          <Button variant="outline" className="mt-5 h-11" onClick={() => navigate("/customers")}><ArrowLeft className="mr-2 h-4 w-4" /> Customers</Button>
        </div>
      </div>
    );
  }

  const c = customer;
  const isB2B = c.customer_type === "b2b";
  const wa = reminderUrl();
  const tile = (label: string, value: string, sub?: string, cls = "text-gray-900") => (
    <Card className="rounded-xl shadow-sm"><CardContent className="p-3 sm:p-4">
      <p className="text-xs text-gray-500">{label}</p>
      <p className={`truncate text-lg font-bold sm:text-xl ${cls}`}>{value}</p>
      {sub && <p className="truncate text-xs text-gray-400">{sub}</p>}
    </CardContent></Card>
  );

  return (
    <div className="min-h-screen bg-gradient-to-br from-green-50 via-white to-purple-50">
      <Navbar />
      <div className="container mx-auto px-4 py-5 sm:py-8">
        <Button onClick={() => navigate("/customers")} variant="ghost" size="sm" className="-ml-2 mb-1 h-9 px-2 text-gray-600">
          <ArrowLeft className="mr-1 h-4 w-4" /> Customers
        </Button>

        {/* ── Header ── */}
        <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold text-gray-900 sm:text-3xl">{c.name}</h1>
              <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${isB2B ? "bg-violet-100 text-violet-800" : "bg-sky-100 text-sky-800"}`}>
                {isB2B ? <Briefcase className="h-3.5 w-3.5" /> : <User className="h-3.5 w-3.5" />}{isB2B ? "B2B" : "B2C"}
              </span>
              {c.category && <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs text-gray-700">{categoryLabel(c.category)}</span>}
            </div>
            {(c.company_name || c.contact_person) && (
              <p className="text-sm text-gray-600">{[c.company_name, c.contact_person && `Contact: ${c.contact_person}`].filter(Boolean).join(" · ")}</p>
            )}
            <p className="text-xs text-gray-400">Customer since {niceDate(c.created_at)}{s.firstDate ? ` · first invoice ${niceDate(s.firstDate)}` : ""}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {wa && s.due > 0 && (
              <Button asChild variant="outline" className="h-10">
                <a href={wa} target="_blank" rel="noreferrer"><MessageCircle className="mr-2 h-4 w-4 text-green-600" /> Send reminder</a>
              </Button>
            )}
            <Button className="h-10 bg-[#173B2E] text-white hover:bg-[#132A20]" onClick={() => setStmtOpen(true)}>
              <Download className="mr-2 h-4 w-4" /> Statement
            </Button>
          </div>
        </div>

        {/* ── Totals ── */}
        <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {tile("Total billed", inr(s.billed), `${s.count} invoice${s.count !== 1 ? "s" : ""}`)}
          {tile("Paid", inr(s.paid), s.online || s.cash ? `GPay ${inr(s.online)} · Cash ${inr(s.cash)}` : undefined, "text-green-600")}
          {tile("Due", inr(s.due), s.partialCount ? `incl. ${s.partialCount} partial` : undefined, s.due > 0 ? "text-amber-600" : "text-gray-900")}
          {tile("Overdue", inr(s.overdue), s.overdueCount ? `${s.overdueCount} invoice${s.overdueCount !== 1 ? "s" : ""}` : "None", s.overdue > 0 ? "text-red-600" : "text-gray-900")}
          {tile("Average invoice", inr(Math.round(s.avgInvoice)))}
          {tile("Last purchase", s.lastDate ? niceDate(s.lastDate) : "—", s.lastDate ? `${Math.max(0, Math.floor((Date.now() - new Date(s.lastDate).getTime()) / 86_400_000))} days ago` : undefined)}
        </div>

        <div className="grid gap-5 lg:grid-cols-[320px_1fr]">
          {/* ── Details ── */}
          <div className="space-y-5">
            <Card className="rounded-xl shadow-sm"><CardContent className="space-y-2.5 p-4 text-sm">
              {c.phone && <a href={`tel:${c.phone}`} className="flex items-center gap-2 text-gray-800"><Phone className="h-4 w-4 text-gray-400" />{c.phone}</a>}
              {c.email && <a href={`mailto:${c.email}`} className="flex items-center gap-2 break-all text-blue-600"><Mail className="h-4 w-4 shrink-0 text-gray-400" />{c.email}</a>}
              {(c.address || c.city || c.state) && (
                <p className="flex gap-2 text-gray-700"><MapPin className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" />
                  <span className="whitespace-pre-line">{[c.address, [c.city, c.state, c.pincode].filter(Boolean).join(", ")].filter(Boolean).join("\n")}</span></p>
              )}
              {(c.gstin || c.pan) && (
                <div className="rounded-lg bg-gray-50 p-2.5 font-mono text-xs">
                  {c.gstin && <div>GSTIN {c.gstin}</div>}
                  {c.pan && <div>PAN {c.pan}</div>}
                </div>
              )}
              <div className="flex flex-wrap gap-x-4 gap-y-1 border-t pt-2.5 text-xs text-gray-500">
                <span className="flex items-center gap-1"><Calendar className="h-3.5 w-3.5" />Terms: {terms == null ? "—" : terms === 0 ? "Immediate" : `${terms} days`}</span>
                <span className="flex items-center gap-1"><Wallet className="h-3.5 w-3.5" />Credit limit: {c.credit_limit ? inr(c.credit_limit) : "None"}</span>
              </div>
              {c.notes && <p className="whitespace-pre-line rounded-lg bg-amber-50 p-2.5 text-xs text-amber-900">{c.notes}</p>}
            </CardContent></Card>

            {!!c.credit_limit && (
              <Card className="rounded-xl shadow-sm"><CardContent className="p-4">
                <div className="mb-1.5 flex justify-between text-sm">
                  <span className="font-medium">Credit used</span>
                  <span className={s.overLimit ? "font-semibold text-red-600" : "text-gray-600"}>{inr(s.due)} / {inr(c.credit_limit)}</span>
                </div>
                <div className="h-2.5 overflow-hidden rounded-full bg-gray-100">
                  <div className={`h-full rounded-full ${s.overLimit ? "bg-red-500" : s.due / c.credit_limit > 0.8 ? "bg-amber-500" : "bg-green-600"}`}
                    style={{ width: `${Math.min(100, (s.due / c.credit_limit) * 100)}%` }} />
                </div>
                {s.overLimit
                  ? <p className="mt-1.5 flex items-center gap-1 text-xs text-red-600"><AlertTriangle className="h-3.5 w-3.5" />Over the limit by {inr(s.due - c.credit_limit)}</p>
                  : <p className="mt-1.5 text-xs text-gray-500">{inr(c.credit_limit - s.due)} available</p>}
              </CardContent></Card>
            )}

            <Card className="rounded-xl shadow-sm"><CardContent className="p-4">
              <p className="mb-3 text-sm font-medium">Purchases — last 12 months</p>
              <div className="flex h-28 items-end gap-1">
                {months.map((m) => (
                  <div key={m.key} className="flex flex-1 flex-col items-center gap-1" title={`${m.label}: ${inr(m.amount)}`}>
                    <div className="w-full rounded-t bg-green-600/80" style={{ height: `${(m.amount / maxMonth) * 100}%`, minHeight: m.amount ? 3 : 0 }} />
                    <span className="text-[9px] text-gray-400">{m.label.slice(0, 1)}</span>
                  </div>
                ))}
              </div>
            </CardContent></Card>
          </div>

          {/* ── Transactions ── */}
          <Tabs defaultValue={s.due > 0 && isB2B ? "dues" : "invoices"}>
            <TabsList className="mb-3 h-11 w-full justify-start overflow-x-auto sm:w-auto">
              <TabsTrigger value="invoices" className="h-9"><FileText className="mr-1.5 h-4 w-4" />Invoices ({s.count})</TabsTrigger>
              <TabsTrigger value="products" className="h-9"><Package className="mr-1.5 h-4 w-4" />Products ({products.length})</TabsTrigger>
              <TabsTrigger value="dues" className="h-9"><Wallet className="mr-1.5 h-4 w-4" />Dues {open.length > 0 && `(${open.length})`}</TabsTrigger>
            </TabsList>

            {/* Invoices */}
            <TabsContent value="invoices" className="mt-0">
              <Card className="rounded-xl shadow-sm"><CardContent className="p-3 sm:p-4">
                <div className="mb-3 flex flex-wrap gap-2">
                  {(["All", "Paid", "Partial", "Unpaid"] as const).map((f) => (
                    <button key={f} type="button" onClick={() => setStatusF(f)}
                      className={`h-8 rounded-full border px-3 text-xs font-medium ${statusF === f ? "border-gray-900 bg-gray-900 text-white" : "border-gray-200 text-gray-600"}`}>{f}</button>
                  ))}
                </div>
                {shownInvoices.length === 0 ? <p className="py-10 text-center text-sm text-gray-400">No invoices.</p> : (
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader><TableRow>
                        <TableHead>Date</TableHead><TableHead>Invoice</TableHead><TableHead>Items</TableHead>
                        <TableHead>Status</TableHead><TableHead className="text-right">Total</TableHead>
                      </TableRow></TableHeader>
                      <TableBody>
                        {shownInvoices.map((i) => (
                          <TableRow key={i.id} className="cursor-pointer" onClick={() => navigate(`/saved-invoices?search=${encodeURIComponent(i.invoice_number)}`)}>
                            <TableCell className="whitespace-nowrap text-sm">{niceDate(i.date)}</TableCell>
                            <TableCell className="whitespace-nowrap font-mono text-xs">{i.invoice_number}</TableCell>
                            <TableCell className="max-w-[280px] text-sm text-gray-600"><span className="line-clamp-2">{itemsText(i)}</span></TableCell>
                            <TableCell>
                              <span className={`rounded-full border px-2 py-0.5 text-xs ${statusCls(i.payment_status)}`}>{i.payment_status ?? "Unpaid"}</span>
                              {isOverdue(i, terms) && <span className="ml-1 rounded-full bg-red-100 px-1.5 py-0.5 text-[11px] text-red-600">Overdue</span>}
                              {i.payment_status === "Paid" && i.payment_mode && <div className="mt-0.5 text-[11px] text-gray-400">{i.payment_mode}</div>}
                            </TableCell>
                            <TableCell className="text-right font-semibold">{inr(i.total)}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </CardContent></Card>
            </TabsContent>

            {/* Products */}
            <TabsContent value="products" className="mt-0">
              <Card className="rounded-xl shadow-sm"><CardContent className="p-3 sm:p-4">
                {products.length === 0 ? <p className="py-10 text-center text-sm text-gray-400">No products yet.</p> : (
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader><TableRow>
                        <TableHead>Product</TableHead><TableHead className="text-right">Times</TableHead>
                        <TableHead className="text-right">Qty</TableHead><TableHead className="text-right">Amount</TableHead><TableHead>Last bought</TableHead>
                      </TableRow></TableHeader>
                      <TableBody>
                        {products.map((p) => (
                          <TableRow key={p.name}>
                            <TableCell className="max-w-[300px] text-sm font-medium">{p.name}</TableCell>
                            <TableCell className="text-right text-sm">{p.times}</TableCell>
                            <TableCell className="text-right text-sm">{+p.qty.toFixed(2)}</TableCell>
                            <TableCell className="text-right text-sm font-semibold">{inr(p.amount)}</TableCell>
                            <TableCell className="whitespace-nowrap text-sm text-gray-500">{niceDate(p.lastDate)}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </CardContent></Card>
            </TabsContent>

            {/* Dues */}
            <TabsContent value="dues" className="mt-0 space-y-4">
              <Card className="rounded-xl shadow-sm"><CardContent className="p-4">
                <p className="mb-3 text-sm font-medium">Open amount by age</p>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {s.ageing.map((a, k) => (
                    <div key={a.label} className={`rounded-lg p-3 ${a.amount > 0 ? ["bg-green-50", "bg-amber-50", "bg-orange-50", "bg-red-50"][k] : "bg-gray-50"}`}>
                      <p className="text-xs text-gray-500">{a.label}</p>
                      <p className={`font-semibold ${a.amount > 0 ? ["text-green-700", "text-amber-700", "text-orange-700", "text-red-700"][k] : "text-gray-400"}`}>{inr(a.amount)}</p>
                    </div>
                  ))}
                </div>
                {s.partialCount > 0 && (
                  <p className="mt-2 text-xs text-gray-500">Partial invoices are counted in full, because the amount already received isn't recorded on them.</p>
                )}
              </CardContent></Card>

              <Card className="rounded-xl shadow-sm"><CardContent className="p-3 sm:p-4">
                {open.length === 0 ? <p className="py-10 text-center text-sm text-gray-400">Nothing due. 🎉</p> : (
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader><TableRow>
                        <TableHead>Invoice</TableHead><TableHead>Date</TableHead><TableHead>Due by</TableHead>
                        <TableHead>Status</TableHead><TableHead className="text-right">Amount</TableHead>
                      </TableRow></TableHeader>
                      <TableBody>
                        {open.map((i) => {
                          const d = dueDateOf(i, terms);
                          const late = isOverdue(i, terms) && d ? Math.floor((Date.now() - d) / 86_400_000) : 0;
                          return (
                            <TableRow key={i.id} className="cursor-pointer" onClick={() => navigate(`/saved-invoices?search=${encodeURIComponent(i.invoice_number)}`)}>
                              <TableCell className="font-mono text-xs">{i.invoice_number}</TableCell>
                              <TableCell className="whitespace-nowrap text-sm">{niceDate(i.date)}</TableCell>
                              <TableCell className="whitespace-nowrap text-sm">
                                {d ? niceDate(ymd(d)) : "—"}
                                {late > 0 && <div className="text-xs font-medium text-red-600">{late} day{late !== 1 ? "s" : ""} late</div>}
                              </TableCell>
                              <TableCell><span className={`rounded-full border px-2 py-0.5 text-xs ${statusCls(i.payment_status)}`}>{i.payment_status ?? "Unpaid"}</span></TableCell>
                              <TableCell className="text-right font-semibold">{inr(i.total)}</TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </CardContent></Card>
            </TabsContent>
          </Tabs>
        </div>
      {/* ── Statement download ── */}
      <Dialog open={stmtOpen} onOpenChange={(o) => !busy && setStmtOpen(o)}>
        <DialogContent className="max-h-[92vh] w-[calc(100%-1.5rem)] overflow-y-auto rounded-2xl sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Download statement</DialogTitle>
            <DialogDescription>{c.name}</DialogDescription>
          </DialogHeader>
          <div className="space-y-5">
            <section>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Period</p>
              <div className="flex flex-wrap gap-2">
                {PERIODS.map((p) => (
                  <button key={p.key} type="button" onClick={() => choosePeriod(p.key)}
                    className={`h-9 rounded-full border px-3 text-sm ${period === p.key ? "border-[#173B2E] bg-[#173B2E] text-white" : "border-gray-200 text-gray-700 hover:border-gray-300"}`}>
                    {p.label}
                  </button>
                ))}
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <label className="text-xs text-gray-500">From
                  <Input type="date" className="mt-1 h-10" value={range.from} max={range.to || undefined}
                    onChange={(e) => { setPeriod("custom"); setRange((r) => ({ ...r, from: e.target.value })); }} />
                </label>
                <label className="text-xs text-gray-500">To
                  <Input type="date" className="mt-1 h-10" value={range.to} min={range.from || undefined}
                    onChange={(e) => { setPeriod("custom"); setRange((r) => ({ ...r, to: e.target.value })); }} />
                </label>
              </div>
            </section>

            <section>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Format</p>
              <div className="grid grid-cols-2 gap-2">
                {([["pdf", "PDF", FileText, "To print or share"], ["csv", "Excel (CSV)", FileSpreadsheet, "To work with the numbers"]] as const).map(([v, l, Icon, hint]) => (
                  <button key={v} type="button" onClick={() => setFormat(v)}
                    className={`rounded-xl border p-3 text-left ${format === v ? "border-[#173B2E] bg-[#173B2E]/5 ring-2 ring-[#173B2E]/20" : "border-gray-200 hover:border-gray-300"}`}>
                    <span className="flex items-center gap-1.5 font-semibold"><Icon className="h-4 w-4" />{l}</span>
                    <span className="text-xs text-gray-500">{hint}</span>
                  </button>
                ))}
              </div>
            </section>

            {format === "pdf" && (
              <section>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Contents</p>
                <div className="grid gap-2 sm:grid-cols-3">
                  {STATEMENT_PARTS.map((p) => (
                    <button key={p.value} type="button" onClick={() => setParts(p.value)}
                      className={`rounded-xl border p-2.5 text-left ${parts === p.value ? "border-[#173B2E] bg-[#173B2E]/5 ring-2 ring-[#173B2E]/20" : "border-gray-200 hover:border-gray-300"}`}>
                      <span className="block text-sm font-semibold">{p.label}</span>
                      <span className="block text-xs text-gray-500">{p.hint}</span>
                    </button>
                  ))}
                </div>
              </section>
            )}

            <section className="space-y-1">
              <label className="flex min-h-[48px] cursor-pointer items-start gap-3 rounded-lg p-2 hover:bg-gray-50">
                <Checkbox className="mt-0.5" checked={withInvoices} onCheckedChange={(v) => setWithInvoices(!!v)} />
                <span>
                  <span className="block text-sm font-medium">Include every invoice in full</span>
                  <span className="block text-xs text-gray-500">
                    {format === "pdf"
                      ? "Each invoice is added after the statement, in your invoice design — items, tax, addresses and payment details."
                      : "One row per item, with HSN, quantity, price, discount, tax, totals and addresses."}
                  </span>
                </span>
              </label>
              <label className="flex min-h-[48px] cursor-pointer items-start gap-3 rounded-lg p-2 hover:bg-gray-50">
                <Checkbox className="mt-0.5" checked={onlyUnpaid} onCheckedChange={(v) => setOnlyUnpaid(!!v)} />
                <span>
                  <span className="block text-sm font-medium">Unpaid invoices only</span>
                  <span className="block text-xs text-gray-500">For a dues reminder</span>
                </span>
              </label>
            </section>

            <p className="rounded-lg bg-gray-50 px-3 py-2 text-sm text-gray-600">
              <b>{stmtInvoices.length}</b> invoice{stmtInvoices.length !== 1 ? "s" : ""} · {inr(stmtInvoices.reduce((t, i) => t + (Number(i.total) || 0), 0))}
              {format === "pdf" && withInvoices && stmtInvoices.length > 60 && <span className="block text-xs text-amber-700">Large statement — this can take a minute.</span>}
            </p>

            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button variant="outline" className="h-11" onClick={() => setStmtOpen(false)} disabled={!!busy}>Cancel</Button>
              <Button className="h-11 bg-[#173B2E] text-white hover:bg-[#132A20]" onClick={downloadStatement} disabled={!!busy}>
                {busy ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />{busy}</> : <><Download className="mr-2 h-4 w-4" />Download {format === "pdf" ? "PDF" : "CSV"}</>}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
      </div>
    </div>
  );
};

export default CustomerDetail;