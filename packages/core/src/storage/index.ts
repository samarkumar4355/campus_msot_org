/**
 * Supabase Storage: the only file storage for Campus MSOT (ADR-0009).
 *
 * Server-only. The service-role key bypasses Storage policies, so every caller must authorize the
 * viewer first (G7) and build object paths itself; never pass a client-supplied path through.
 * Buckets are created in the Supabase dashboard (docs/setup/supabase.md); keep them private and
 * hand out short-lived signed URLs unless the files are meant to be public.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { loadServerEnv, type ServerEnv } from "@campus-msot/config/env";

export class StorageConfigError extends Error {
  override name = "StorageConfigError";
}

export class StorageError extends Error {
  override name = "StorageError";
}

let client: SupabaseClient | undefined;

/** Lazily created Supabase client. Throws {@link StorageConfigError} if the env is incomplete. */
export function storageClient(env: ServerEnv = loadServerEnv()): SupabaseClient {
  if (client) return client;
  const url = env.SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    const missing = [url ? "" : "SUPABASE_URL", key ? "" : "SUPABASE_SERVICE_ROLE_KEY"];
    throw new StorageConfigError(
      `Supabase Storage needs ${missing.filter(Boolean).join(", ")} (see .env.example)`,
    );
  }
  client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return client;
}

/** Upload (or replace) one object. Returns its path inside the bucket. */
export async function uploadFile(
  bucket: string,
  path: string,
  body: Blob | ArrayBuffer | Uint8Array,
  contentType: string,
): Promise<string> {
  const { data, error } = await storageClient()
    .storage.from(bucket)
    .upload(path, body, { contentType, upsert: true });
  if (error) throw new StorageError(`upload to ${bucket} failed: ${error.message}`);
  return data.path;
}

/** Delete objects. Missing objects are ignored by Supabase. */
export async function removeFiles(bucket: string, paths: readonly string[]): Promise<void> {
  if (paths.length === 0) return;
  const { error } = await storageClient()
    .storage.from(bucket)
    .remove([...paths]);
  if (error) throw new StorageError(`remove from ${bucket} failed: ${error.message}`);
}

/** Short-lived URL for a private object (default 5 minutes). */
export async function signedFileUrl(
  bucket: string,
  path: string,
  expiresInSeconds = 300,
): Promise<string> {
  const { data, error } = await storageClient()
    .storage.from(bucket)
    .createSignedUrl(path, expiresInSeconds);
  if (error) throw new StorageError(`signing ${bucket} object failed: ${error.message}`);
  return data.signedUrl;
}

/** Permanent URL for an object in a PUBLIC bucket. */
export function publicFileUrl(bucket: string, path: string): string {
  return storageClient().storage.from(bucket).getPublicUrl(path).data.publicUrl;
}
