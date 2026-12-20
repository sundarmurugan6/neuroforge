import type { SupabaseClient } from "@supabase/supabase-js";
import type { CognitiveRecord, EncryptedRow, VaultRow } from "@/lib/types";

const ITERATIONS = 600_000;
const MARKER = "NEUROFORGE_PRIVATE_VAULT_V1";

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary);
}
function fromBase64(value: string): Uint8Array {
  const binary = atob(value);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

async function deriveKey(passphrase: string, salt: Uint8Array, iterations = ITERATIONS): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(passphrase), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: salt as BufferSource, iterations, hash: "SHA-256" },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

async function encryptText(key: CryptoKey, text: string, aad: string): Promise<{ iv: string; ciphertext: string }> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: new TextEncoder().encode(aad) }, key, new TextEncoder().encode(text));
  return { iv: toBase64(iv), ciphertext: toBase64(new Uint8Array(encrypted)) };
}

async function decryptText(key: CryptoKey, iv: string, ciphertext: string, aad: string): Promise<string> {
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64(iv) as BufferSource, additionalData: new TextEncoder().encode(aad) }, key, fromBase64(ciphertext) as BufferSource);
  return new TextDecoder().decode(plain);
}

export async function createOrUnlockVault(client: SupabaseClient, userId: string, passphrase: string): Promise<{ key: CryptoKey; created: boolean }> {
  if (passphrase.length < 12) throw new Error("Use a vault passphrase of at least 12 characters.");
  const { data, error } = await client.from("vaults").select("user_id,salt,kdf_iterations,verifier_iv,verifier_ciphertext,created_at").eq("user_id", userId).maybeSingle();
  if (error) throw new Error(`Could not read vault settings: ${error.message}`);

  if (!data) {
    const saltBytes = crypto.getRandomValues(new Uint8Array(16));
    const key = await deriveKey(passphrase, saltBytes);
    const verifier = await encryptText(key, `${MARKER}:${userId}`, `vault:${userId}`);
    const row = {
      user_id: userId,
      salt: toBase64(saltBytes),
      kdf_iterations: ITERATIONS,
      verifier_iv: verifier.iv,
      verifier_ciphertext: verifier.ciphertext
    };
    const { error: insertError } = await client.from("vaults").insert(row);
    if (insertError) throw new Error(`Could not create your vault: ${insertError.message}`);
    return { key, created: true };
  }

  const vault = data as VaultRow;
  const key = await deriveKey(passphrase, fromBase64(vault.salt), vault.kdf_iterations);
  try {
    const marker = await decryptText(key, vault.verifier_iv, vault.verifier_ciphertext, `vault:${userId}`);
    if (marker !== `${MARKER}:${userId}`) throw new Error("Vault verification failed.");
  } catch {
    throw new Error("Incorrect vault passphrase. Your encrypted data has not been changed.");
  }
  return { key, created: false };
}

export async function encryptRecord(key: CryptoKey, record: CognitiveRecord): Promise<{ iv: string; ciphertext: string }> {
  return encryptText(key, JSON.stringify(record), `record:${record.id}`);
}

export async function decryptRecord(key: CryptoKey, row: EncryptedRow): Promise<CognitiveRecord> {
  const json = await decryptText(key, row.iv, row.ciphertext, `record:${row.id}`);
  const parsed = JSON.parse(json) as CognitiveRecord;
  if (parsed.schemaVersion !== 1 || !parsed.id || parsed.id !== row.id || !parsed.kind || !Array.isArray(parsed.trials)) throw new Error("An encrypted record has an unsupported format.");
  return parsed;
}

export async function saveEncryptedRecord(client: SupabaseClient, userId: string, key: CryptoKey, record: CognitiveRecord): Promise<void> {
  const encrypted = await encryptRecord(key, record);
  const { error } = await client.from("cognitive_records").insert({
    id: record.id,
    user_id: userId,
    created_at: record.createdAt,
    iv: encrypted.iv,
    ciphertext: encrypted.ciphertext
  });
  if (error) throw new Error(`Could not save encrypted result: ${error.message}`);
}

export async function loadEncryptedRecords(client: SupabaseClient, userId: string, key: CryptoKey): Promise<CognitiveRecord[]> {
  const { data, error } = await client.from("cognitive_records").select("id,created_at,iv,ciphertext").eq("user_id", userId).order("created_at", { ascending: false }).limit(500);
  if (error) throw new Error(`Could not load encrypted results: ${error.message}`);
  const rows = (data ?? []) as EncryptedRow[];
  const records: CognitiveRecord[] = [];
  for (const row of rows) records.push(await decryptRecord(key, row));
  return records.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}
