// 📁 invoicenov2/src/hooks/useLetterhead.ts
// The active company's details (Business settings) and its letterhead (letterhead_defaults),
// for the Letters pages. save() stores the letterhead for everyone in the company.
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { companyHeader } from "@/lib/jobPoster";
import { defaultLetterhead, type Letterhead } from "@/lib/letterhead";

const HEAD_FIELDS = ["template", "accent", "tagline", "gstin", "website", "extra_line", "footer_note", "signatory_name", "signatory_title", "ref_prefix", "signature_url"] as const;

export function useLetterhead(ownerId?: string | null) {
  const [biz, setBiz] = useState<any>(null);
  const [head, setHead] = useState<Letterhead>(defaultLetterhead());
  const [loading, setLoading] = useState(true);
  const [missingTable, setMissingTable] = useState(false);

  useEffect(() => {
    if (!ownerId) return;
    let alive = true;
    setLoading(true);
    (async () => {
      const [b, h] = await Promise.all([
        (supabase as any).from("business_settings").select("*").eq("user_id", ownerId).maybeSingle(),
        (supabase as any).from("letterhead_defaults").select("*").eq("owner_id", ownerId).maybeSingle(),
      ]);
      if (!alive) return;
      setBiz(b.data ?? null);
      if (h.error && /letterhead_defaults/.test(h.error.message || "")) setMissingTable(true);
      if (h.data) setHead({ ...defaultLetterhead(), ...h.data });
      // A sensible ref prefix from the company's initials (e.g. "Mateng Traders" → "MT/LTR")
      else if (b.data?.business_name) {
        const ini = String(b.data.business_name).split(/\s+/).map((w: string) => w[0]).join("").replace(/[^A-Za-z]/g, "").slice(0, 4).toUpperCase();
        setHead((x) => ({ ...x, ref_prefix: ini ? `${ini}/LTR` : "LTR" }));
      }
      setLoading(false);
    })();
    return () => { alive = false; };
  }, [ownerId]);

  const save = useCallback(async (next: Letterhead) => {
    if (!ownerId) return;
    const row: any = { owner_id: ownerId, updated_at: new Date().toISOString() };
    HEAD_FIELDS.forEach((k) => { const v = (next as any)[k]; row[k] = typeof v === "string" ? (v.trim() || null) : v ?? null; });
    row.template = next.template || "classic"; row.accent = next.accent || defaultLetterhead().accent;
    const { error } = await (supabase as any).from("letterhead_defaults").upsert(row, { onConflict: "owner_id" });
    if (error) throw new Error(/letterhead_defaults/.test(error.message) ? "Run supabase/letters.sql in Supabase first." : error.message);
    setHead({ ...defaultLetterhead(), ...row });
  }, [ownerId]);

  const company = useMemo(() => companyHeader(biz), [biz]);
  return { biz, company, head, setHead, save, loading, missingTable };
}