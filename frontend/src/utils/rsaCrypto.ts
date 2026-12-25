/**
 * Client-side RSA-OAEP (SHA-256) credential encryption using the backend's
 * `/api/auth/public-key` endpoint so usernames/emails and passwords are never
 * sent in plaintext in network payloads.
 */

function pemToArrayBuffer(pem: string): ArrayBuffer {
  const b64 = pem
    .replace(/-----BEGIN PUBLIC KEY-----/g, '')
    .replace(/-----END PUBLIC KEY-----/g, '')
    .replace(/\s+/g, '');
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

async function importBackendPublicKey(): Promise<CryptoKey> {
  const res = await fetch('/api/auth/public-key', { credentials: 'include' });
  if (!res.ok) {
    throw new Error('Failed to fetch RSA public key.');
  }
  const json = (await res.json()) as { public_key?: string };
  if (!json?.public_key) {
    throw new Error('Missing public_key in /api/auth/public-key response.');
  }
  const spki = pemToArrayBuffer(json.public_key);
  return window.crypto.subtle.importKey(
    'spki',
    spki,
    { name: 'RSA-OAEP', hash: 'SHA-256' },
    false,
    ['encrypt'],
  );
}

export async function encryptTextWithRsa(value: string, key?: CryptoKey): Promise<string> {
  const cryptoKey = key ?? (await importBackendPublicKey());
  const encoded = new TextEncoder().encode(value);
  const cipher = await window.crypto.subtle.encrypt({ name: 'RSA-OAEP' }, cryptoKey, encoded);
  return arrayBufferToBase64(cipher);
}

export async function encryptCredentialsWithRsa(
  identifier: string,
  password: string,
): Promise<{ encrypted_email: string; encrypted_password: string }> {
  const key = await importBackendPublicKey();
  const [encrypted_email, encrypted_password] = await Promise.all([
    encryptTextWithRsa(identifier, key),
    encryptTextWithRsa(password, key),
  ]);
  return { encrypted_email, encrypted_password };
}
