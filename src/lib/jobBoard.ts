// 📁 invoicenov2/src/lib/jobBoard.ts
// Public job board (/jobs) and company careers pages (/careers/:companyId) — no login needed.
// Data comes from the hr_job_board / hr_job_board_meta / hr_company_careers functions (supabase/hr_job_board.sql),
// which only return jobs a company chose to show publicly and that are taking applications.
import { supabase } from "@/integrations/supabase/client";

export interface BoardCompany { id: string; name: string; logo?: string | null; address?: string | null; phone?: string | null; email?: string | null; jobs?: number }
export interface BoardJob {
  id: string; token: string; title: string; department?: string | null; employment_type?: string | null; work_mode?: string | null;
  location?: string | null; openings?: number | null; salary_min?: number | null; salary_max?: number | null; salary_period?: string | null;
  show_salary?: boolean | null; experience?: string | null; qualification?: string | null; skills?: string | null; summary?: string | null;
  last_date?: string | null; posted_at: string; accent?: string | null; company: BoardCompany;
}
export interface BoardMeta { total: number; companies: BoardCompany[]; locations: { name: string; n: number }[]; types: string[] }
export interface BoardQuery { q?: string; location?: string; type?: string; mode?: string; company?: string; limit?: number; offset?: number }

export const PAGE_SIZE = 20;

export async function fetchBoard(p: BoardQuery): Promise<{ total: number; jobs: BoardJob[] }> {
  const { data, error } = await (supabase as any).rpc("hr_job_board", {
    p_q: p.q?.trim() || null, p_location: p.location?.trim() || null, p_type: p.type || null, p_mode: p.mode || null,
    p_company: p.company || null, p_limit: p.limit ?? PAGE_SIZE, p_offset: p.offset ?? 0,
  });
  if (error) throw new Error(/hr_job_board/.test(error.message) ? "The job board isn't set up yet." : error.message);
  return { total: Number(data?.total ?? 0), jobs: (data?.jobs ?? []) as BoardJob[] };
}

export async function fetchBoardMeta(): Promise<BoardMeta> {
  const { data, error } = await (supabase as any).rpc("hr_job_board_meta");
  if (error) throw new Error(error.message);
  return { total: Number(data?.total ?? 0), companies: data?.companies ?? [], locations: data?.locations ?? [], types: data?.types ?? [] };
}

export async function fetchCareers(companyId: string): Promise<{ company: BoardCompany; jobs: BoardJob[] } | null> {
  const { data, error } = await (supabase as any).rpc("hr_company_careers", { p_owner: companyId });
  if (error) throw new Error(error.message);
  return data ? { company: data.company, jobs: data.jobs ?? [] } : null;
}

/** Related jobs for a shared job link: same company first, then similar jobs elsewhere (only jobs on the public board) */
export interface RelatedJobs { company_total: number; company_jobs: BoardJob[]; similar_total: number; similar: BoardJob[]; board_total: number }
export async function fetchRelated(token: string): Promise<RelatedJobs | null> {
  const { data, error } = await (supabase as any).rpc("hr_related_jobs", { p_token: token, p_limit: 6 });
  return error || !data ? null : (data as RelatedJobs);
}

export const careersUrl = (companyId?: string | null) => (companyId ? `${window.location.origin}/careers/${companyId}` : "");
export const boardUrl = () => `${window.location.origin}/jobs`;

export function postedAgo(iso: string) {
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
  if (d <= 0) return "Today";
  if (d === 1) return "Yesterday";
  if (d < 7) return `${d} days ago`;
  if (d < 30) return `${Math.floor(d / 7)} week${d < 14 ? "" : "s"} ago`;
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}
export function closesIn(last?: string | null) {
  if (!last) return null;
  const t = new Date(); const today = new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime();
  const d = Math.round((new Date(`${last}T00:00:00`).getTime() - today) / 86400000);
  return d < 0 ? null : d === 0 ? "Closes today" : d <= 7 ? `${d} day${d === 1 ? "" : "s"} left` : null;
}
export const isFresh = (iso: string) => Date.now() - new Date(iso).getTime() < 3 * 86400000;