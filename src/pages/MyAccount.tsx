// 📁 safesight/src/pages/MyAccount.tsx
// Your own profile (name, phone, photo), password, and what you're allowed to use.
// Access itself is set by the owner / an admin in Team access; you can't change it here.
import { useEffect, useState, type FormEvent } from "react";
import { KeyRound, Loader2, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import ImageField from "@/components/ImageField";
import { toast } from "@/hooks/use-toast";
import { useMe } from "@/hooks/useMe";
import { useCompany } from "@/hooks/useCompany";
import { supabase } from "@/integrations/supabase/client";
import { ROLE_INFO, permissionChips } from "@/lib/permissions";
import { historyLabel } from "@/lib/historyAccess";

const card = "rounded-2xl border border-black/[0.08] bg-white p-5 sm:p-6";

const MyAccount = () => {
  const { me, role, isAdmin, allowedLocationIds, history, refresh } = useMe();
  const { locations, name: companyName } = useCompany();
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [saving, setSaving] = useState(false);
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [pwBusy, setPwBusy] = useState(false);

  useEffect(() => { setFullName(me?.full_name ?? ""); setPhone(me?.phone ?? ""); }, [me?.full_name, me?.phone]);

  if (!me || !role) return null;

  const save = async (patch: { full_name?: string | null; phone?: string | null; avatar_url?: string | null }) => {
    const { error } = await supabase.from("app_users").update(patch).eq("id", me.id);
    if (error) throw error;
    await refresh();
  };

  const saveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await save({ full_name: fullName.trim() || null, phone: phone.trim() || null });
      await supabase.auth.updateUser({ data: { full_name: fullName.trim() } });
      toast({ title: "Profile saved" });
    } catch (err: any) {
      toast({ title: "Couldn't save", description: err.message, variant: "destructive" });
    } finally { setSaving(false); }
  };

  const changePassword = async (e: FormEvent) => {
    e.preventDefault();
    if (pw.length < 8) return toast({ title: "Password too short", description: "Use at least 8 characters.", variant: "destructive" });
    if (pw !== pw2) return toast({ title: "Passwords don't match", variant: "destructive" });
    setPwBusy(true);
    const { error } = await supabase.auth.updateUser({ password: pw });
    setPwBusy(false);
    if (error) return toast({ title: "Couldn't change password", description: error.message, variant: "destructive" });
    setPw(""); setPw2("");
    toast({ title: "Password changed" });
  };

  const locNames = allowedLocationIds
    ? locations.filter((l) => allowedLocationIds.includes(l.id)).map((l) => l.name).join(", ")
    : "All locations";

  return (
    <div className="mx-auto w-full max-w-3xl space-y-5 px-4 py-6 sm:px-6 sm:py-8">
      <h1 className="text-2xl font-bold tracking-tight text-[#132A20]">My account</h1>

      <section className={card}>
        <h2 className="mb-4 font-semibold text-[#132A20]">Profile</h2>
        <ImageField label="Your photo" hint="PNG, JPG or WebP, up to 2 MB" value={me.avatar_url} folder="avatars" name={me.id}
          shape="round" onChange={async (url) => { await save({ avatar_url: url }); }} />
        <form onSubmit={saveProfile} className="mt-5 grid gap-4 sm:grid-cols-2">
          <div><Label htmlFor="fn">Full name</Label><Input id="fn" value={fullName} onChange={(e) => setFullName(e.target.value)} className="mt-1 h-11 rounded-xl" /></div>
          <div><Label htmlFor="ph">Phone</Label><Input id="ph" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className="mt-1 h-11 rounded-xl" /></div>
          <div className="sm:col-span-2"><Label>Email</Label><Input value={me.email} disabled className="mt-1 h-11 rounded-xl" /></div>
          <div className="sm:col-span-2">
            <Button type="submit" disabled={saving} className="h-11 rounded-xl bg-[#173B2E] px-6 font-semibold text-[#F2C14E] hover:bg-[#0d251c]">
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save profile
            </Button>
          </div>
        </form>
      </section>

      <section className={card}>
        <h2 className="mb-3 flex items-center gap-2 font-semibold text-[#132A20]"><ShieldCheck className="h-4 w-4 text-[#173B2E]" />Your access at {companyName}</h2>
        <dl className="grid gap-3 text-sm sm:grid-cols-3">
          <div><dt className="text-[#132A20]/50">Role</dt><dd className="mt-0.5"><span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${ROLE_INFO[role].cls}`}>{ROLE_INFO[role].label}</span></dd></div>
          <div><dt className="text-[#132A20]/50">Locations</dt><dd className="mt-0.5 text-[#132A20]">{locNames}</dd></div>
          <div><dt className="text-[#132A20]/50">Invoice history</dt><dd className="mt-0.5 text-[#132A20]">{isAdmin ? "All time" : historyLabel(history)}</dd></div>
        </dl>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {permissionChips(role, me.permissions).map((c) => (
            <span key={c} className="rounded-full bg-[#FAF8F3] px-2.5 py-1 text-xs text-[#132A20]/75 ring-1 ring-black/[0.06]">{c}</span>
          ))}
          {permissionChips(role, me.permissions).length === 0 && <span className="text-sm text-[#132A20]/55">Attendance only. Ask the owner or an admin for more.</span>}
        </div>
      </section>

      <section className={card}>
        <h2 className="mb-4 flex items-center gap-2 font-semibold text-[#132A20]"><KeyRound className="h-4 w-4 text-[#173B2E]" />Change password</h2>
        <form onSubmit={changePassword} className="grid gap-4 sm:grid-cols-2">
          <div><Label htmlFor="p1">New password</Label><Input id="p1" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} className="mt-1 h-11 rounded-xl" /></div>
          <div><Label htmlFor="p2">Confirm</Label><Input id="p2" type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} className="mt-1 h-11 rounded-xl" /></div>
          <div className="sm:col-span-2">
            <Button type="submit" variant="outline" disabled={pwBusy} className="h-11 rounded-xl">{pwBusy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Change password</Button>
          </div>
        </form>
      </section>
    </div>
  );
};

export default MyAccount;
