// 📁 safesight/src/lib/storage.ts
// File uploads.
//   branding (public bucket):     logo, seal, signatures, avatars, product & employee photos
//   private-docs (private bucket): attendance selfies, applicant resumes → use signed URLs
import { supabase } from "@/integrations/supabase/client";

// No SVG: public files and SVG can carry scripts
export const IMAGE_TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };

export type BrandingFolder = "company" | "signatures" | "avatars" | "products" | "employees" | "letters";

/** Uploads an image to the public branding bucket and returns its public URL. */
export async function uploadImage(file: File, folder: BrandingFolder, opts: { maxMb?: number; name?: string } = {}): Promise<string> {
  const ext = IMAGE_TYPES[file.type];
  if (!ext) throw new Error("Choose a PNG, JPG or WebP image.");
  const max = (opts.maxMb ?? 2) * 1024 * 1024;
  if (file.size > max) throw new Error(`The image is larger than ${opts.maxMb ?? 2} MB.`);
  const path = `${folder}/${opts.name ?? "img"}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const { error } = await supabase.storage.from("branding").upload(path, file, { contentType: file.type, upsert: false, cacheControl: "31536000" });
  if (error) throw error;
  return supabase.storage.from("branding").getPublicUrl(path).data.publicUrl;
}

/** Deletes a file from the branding bucket given its public URL (ignores anything else). */
export async function removeImage(publicUrl: string | null | undefined): Promise<void> {
  const path = publicUrl?.split("/object/public/branding/")[1];
  if (!path) return;
  await supabase.storage.from("branding").remove([decodeURIComponent(path)]).catch(() => undefined);
}

/** Short-lived link to a private file (selfie, resume). */
export async function privateUrl(path: string, seconds = 300): Promise<string | null> {
  const { data } = await supabase.storage.from("private-docs").createSignedUrl(path, seconds);
  return data?.signedUrl ?? null;
}
