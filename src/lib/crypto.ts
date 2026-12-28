import crypto from "crypto";
import fs from "fs";
import path from "path";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12;

let cachedDevKey: Buffer | null = null;

export function resolveEncryptionKey(explicitKey?: string): Buffer {
  const raw = (explicitKey ?? process.env.LEDGERFLOW_ENCRYPTION_KEY ?? "").trim();

  if (raw.length > 0) {
    if (/^[0-9a-fA-F]{64}$/.test(raw)) {
      return Buffer.from(raw, "hex");
    }
    try {
      const b64 = Buffer.from(raw, "base64");
      if (b64.length === 32) {
        return b64;
      }
    } catch {
      // fall through to SHA-256 derivation
    }
    return crypto.createHash("sha256").update(raw, "utf8").digest();
  }

  // Fallback only for local dev/first-run before env var is configured:
  // persist a randomly generated 32-byte key in /data/.encryption_key
  if (cachedDevKey) return cachedDevKey;
  const dbPath = process.env.DATABASE_PATH || path.join(process.cwd(), "data", "ledgerflow.db");
  const keyFile = path.join(path.dirname(dbPath), ".encryption_key");
  try {
    if (fs.existsSync(keyFile)) {
      const stored = fs.readFileSync(keyFile, "utf8").trim();
      if (/^[0-9a-fA-F]{64}$/.test(stored)) {
        cachedDevKey = Buffer.from(stored, "hex");
        return cachedDevKey;
      }
    }
    fs.mkdirSync(path.dirname(keyFile), { recursive: true });
    const generated = crypto.randomBytes(32);
    fs.writeFileSync(keyFile, generated.toString("hex"), { mode: 0o600 });
    cachedDevKey = generated;
    return generated;
  } catch {
    cachedDevKey = crypto.randomBytes(32);
    return cachedDevKey;
  }
}

export function encryptSecret(plaintext: string, explicitKey?: string): string {
  const key = resolveEncryptionKey(explicitKey);
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `v1:${iv.toString("base64")}:${authTag.toString("base64")}:${encrypted.toString("base64")}`;
}

export function decryptSecret(payload: string, explicitKey?: string): string {
  const parts = payload.split(":");
  if (parts.length !== 4 || parts[0] !== "v1") {
    throw new Error("Invalid encrypted secret format");
  }
  const key = resolveEncryptionKey(explicitKey);
  const iv = Buffer.from(parts[1], "base64");
  const authTag = Buffer.from(parts[2], "base64");
  const ciphertext = Buffer.from(parts[3], "base64");

  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString("utf8");
}

export function maskSecret(value: string | null | undefined): string {
  if (!value) return "";
  if (value.length <= 4) return "••••";
  return `••••${value.slice(-4)}`;
}
