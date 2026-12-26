// src/components/inventory/StoreLocationsCard.tsx
// Stock locations per company + the default location the Inventory page opens on.
// Saved to inventory_settings (store_locations, default_location).
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "@/hooks/use-toast";
import { AlertCircle, Loader2, MapPin, Plus, RefreshCw, Star, Trash2 } from "lucide-react";

interface StoreLocationsCardProps {
  ownerId: string | null;
  canEdit?: boolean;
}

const pickDefault = (locs: string[], def: string | null) =>
  def && locs.includes(def) ? def : (locs[0] ?? null);

export function StoreLocationsCard({ ownerId, canEdit = false }: StoreLocationsCardProps) {
  const [locations, setLocations] = useState<string[]>([]);
  const [defaultLoc, setDefaultLoc] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [busy, setBusy] = useState<string | null>(null); // what is currently saving
  const [newName, setNewName] = useState("");
  const [removeTarget, setRemoveTarget] = useState<string | null>(null);

  useEffect(() => { if (ownerId) load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [ownerId]);

  // Saves and confirms the row really holds what we sent
  const persist = async (locs: string[], def: string | null): Promise<boolean> => {
    if (!ownerId) return false;
    const { data, error } = await (supabase as any)
      .from("inventory_settings")
      .upsert({ owner_id: ownerId, store_locations: locs, default_location: def, updated_at: new Date().toISOString() }, { onConflict: "owner_id" })
      .select("store_locations,default_location")
      .maybeSingle();
    if (error || !data) {
      console.error(error ?? "Upsert returned no row (check RLS on inventory_settings)");
      toast({
        title: "Couldn't save your locations",
        description: error?.message ?? "The database didn't confirm the change.",
        variant: "destructive",
      });
      return false;
    }
    return true;
  };

  const load = async () => {
    if (!ownerId) return;
    setLocations([]); setDefaultLoc(null); setLoadError(false); setLoading(true);
    try {
      const { data, error } = await (supabase as any)
        .from("inventory_settings")
        .select("store_locations,default_location")
        .eq("owner_id", ownerId)
        .maybeSingle();
      if (error) throw error;

      let locs: string[] = Array.isArray(data?.store_locations) ? data.store_locations.filter((l: any) => typeof l === "string") : [];
      let def: string | null = data?.default_location ?? null;

      // One-time migration of locations previously kept only in this browser
      if (locs.length === 0) {
        try {
          const local = JSON.parse(localStorage.getItem(`inventory_store_locations_${ownerId}`) || "[]");
          if (Array.isArray(local) && local.length > 0) {
            locs = local.filter((l: any) => typeof l === "string");
            def = pickDefault(locs, null);
            if (await persist(locs, def)) localStorage.removeItem(`inventory_store_locations_${ownerId}`);
          }
        } catch { /* ignore a corrupt local value */ }
      }

      setLocations(locs);
      setDefaultLoc(pickDefault(locs, def));
    } catch (e: any) {
      console.error(e);
      setLoadError(true);
      toast({ title: "Couldn't load locations", description: e?.message, variant: "destructive" });
    }
    setLoading(false);
  };

  const guard = () => {
    if (canEdit) return true;
    toast({ title: "Access denied", description: "You don't have permission to change locations.", variant: "destructive" });
    return false;
  };

  const addLocation = async () => {
    if (!guard() || busy) return;
    const name = newName.trim().replace(/\s+/g, " ");
    if (!name) return;
    if (locations.some((l) => l.toLowerCase() === name.toLowerCase())) {
      toast({ title: "That location already exists", variant: "destructive" });
      return;
    }
    const next = [...locations, name];
    const def = pickDefault(next, defaultLoc); // the first location becomes the default
    setBusy("add");
    const ok = await persist(next, def);
    setBusy(null);
    if (!ok) return;
    setLocations(next); setDefaultLoc(def); setNewName("");
    toast({ title: `${name} added` });
  };

  const makeDefault = async (loc: string) => {
    if (!guard() || busy || loc === defaultLoc) return;
    setBusy(loc);
    const ok = await persist(locations, loc);
    setBusy(null);
    if (!ok) return;
    setDefaultLoc(loc);
    toast({ title: `${loc} is now your default location`, description: "Inventory opens on its stock." });
  };

  const removeLocation = async () => {
    const loc = removeTarget;
    if (!loc || !guard()) return;
    const next = locations.filter((l) => l !== loc);
    const def = pickDefault(next, defaultLoc === loc ? null : defaultLoc);
    setBusy("remove");
    const ok = await persist(next, def);
    setBusy(null);
    if (!ok) return;
    setLocations(next); setDefaultLoc(def); setRemoveTarget(null);
    toast({ title: `${loc} removed` });
  };

  if (loading) {
    return <div className="space-y-2" aria-busy="true">{[0, 1].map((i) => <div key={i} className="h-11 animate-pulse rounded-xl bg-black/[0.05]" />)}</div>;
  }

  if (loadError) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50/70 px-3 py-2.5">
        <p className="flex items-center gap-2 text-sm text-red-700"><AlertCircle className="h-4 w-4" />Couldn't load locations.</p>
        <Button type="button" size="sm" variant="outline" onClick={load} className="h-8"><RefreshCw className="mr-1.5 h-3.5 w-3.5" />Retry</Button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {locations.length === 0 ? (
        <p className="rounded-xl border border-dashed border-black/15 px-3 py-4 text-sm text-[#132A20]/55">
          No locations yet. Stock is tracked as one total per product. Add a location to split stock by store, warehouse or city.
        </p>
      ) : (
        <ul className="space-y-1.5">
          {locations.map((loc) => {
            const isDefault = loc === defaultLoc;
            return (
              <li key={loc}
                className={`flex items-center gap-2 rounded-xl border px-3 py-2 ${isDefault ? "border-[#F2C14E] bg-[#F2C14E]/10" : "border-black/10 bg-white"}`}>
                <MapPin className="h-4 w-4 shrink-0 text-[#173B2E]/60" />
                <span className="min-w-0 flex-1 truncate text-sm font-medium text-[#132A20]">{loc}</span>
                {isDefault ? (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#173B2E] px-2 py-0.5 text-[11px] font-medium text-[#F2C14E]">
                    <Star className="h-3 w-3 fill-[#F2C14E]" />Default
                  </span>
                ) : canEdit ? (
                  <button type="button" onClick={() => makeDefault(loc)} disabled={!!busy}
                    className="shrink-0 rounded-lg px-2 py-1 text-xs font-medium text-[#173B2E] hover:bg-black/5 disabled:opacity-50">
                    {busy === loc ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Make default"}
                  </button>
                ) : null}
                {canEdit && (
                  <button type="button" onClick={() => setRemoveTarget(loc)} disabled={!!busy} aria-label={`Remove ${loc}`}
                    className="shrink-0 rounded-lg p-1.5 text-[#132A20]/40 hover:bg-red-50 hover:text-red-600 disabled:opacity-50">
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {canEdit && (
        <div className="flex max-w-md gap-2">
          <Input value={newName} maxLength={40} onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addLocation(); } }}
            placeholder="e.g. Imphal, Delhi, Warehouse" aria-label="New location" className="h-9" />
          <Button type="button" onClick={addLocation} disabled={!!busy || !newName.trim()}
            className="h-9 shrink-0 bg-[#173B2E] text-[#F2C14E] hover:bg-[#0d251c]">
            {busy === "add" ? <Loader2 className="h-4 w-4 animate-spin" /> : <><Plus className="mr-1 h-4 w-4" />Add</>}
          </Button>
        </div>
      )}

      <p className="text-xs text-[#132A20]/50">
        The Inventory page opens on the default location and shows only its stock. You can still switch to another location or all locations there.
      </p>

      <Dialog open={!!removeTarget} onOpenChange={(o) => { if (!o && busy !== "remove") setRemoveTarget(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-[#132A20]">Remove {removeTarget}?</DialogTitle>
            <DialogDescription>
              Stock already recorded for this location stays on your products but won't be counted in any view.
              {removeTarget === defaultLoc && locations.length > 1 ? " Your default will move to the next location." : ""}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" disabled={busy === "remove"} onClick={() => setRemoveTarget(null)}>Cancel</Button>
            <Button type="button" disabled={busy === "remove"} onClick={removeLocation} className="bg-red-600 text-white hover:bg-red-700">
              {busy === "remove" ? <><Loader2 className="mr-1.5 h-4 w-4 animate-spin" />Removing</> : "Remove location"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}