// Web Push without a library: payload encryption (RFC 8291, aes128gcm) and VAPID sign-in (RFC 8292).
// Needs VAPID_PUBLIC_KEY (vars) and VAPID_PRIVATE_KEY (secret). Without them, nothing is sent.

const enc = new TextEncoder();
const join = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};
export const b64u = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export function unb64u(s) {
  s = s.replace(/-/g, "+").replace(/_/g, "/");
  while (s.length % 4) s += "=";
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}

// Only the real push services, so a made-up address can't make the Worker call other sites.
const HOSTS = ["push.apple.com", "fcm.googleapis.com", "push.services.mozilla.com", "notify.windows.com"];
export function validSub(s) {
  try {
    const u = new URL(s.endpoint);
    return u.protocol === "https:" && !u.port && s.endpoint.length < 1000
      && HOSTS.some((h) => u.hostname === h || u.hostname.endsWith("." + h))
      && unb64u(s.p256dh).length === 65 && unb64u(s.auth).length === 16;
  } catch { return false; }
}

async function hkdf(salt, ikm, info, length) {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, length * 8));
}

// `fixed` lets the tests supply the salt and key pair from the RFC's worked example.
export async function encrypt(sub, text, fixed) {
  const ecdh = { name: "ECDH", namedCurve: "P-256" };
  const theirs = unb64u(sub.p256dh);
  const pair = fixed?.pair || await crypto.subtle.generateKey(ecdh, true, ["deriveBits"]);
  const salt = fixed?.salt || crypto.getRandomValues(new Uint8Array(16));
  const ours = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const peer = await crypto.subtle.importKey("raw", theirs, ecdh, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: peer }, pair.privateKey, 256));
  const ikm = await hkdf(unb64u(sub.auth), shared, join(enc.encode("WebPush: info\0"), theirs, ours), 32);
  const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, key, join(enc.encode(text), new Uint8Array([2])));
  return join(salt, new Uint8Array([0, 0, 16, 0, ours.length]), ours, new Uint8Array(data));
}

export async function vapid(endpoint, env) {
  const pub = unb64u(env.VAPID_PUBLIC_KEY);
  const key = await crypto.subtle.importKey("jwk",
    { kty: "EC", crv: "P-256", x: b64u(pub.slice(1, 33)), y: b64u(pub.slice(33, 65)), d: env.VAPID_PRIVATE_KEY },
    { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const part = (o) => b64u(enc.encode(JSON.stringify(o)));
  const head = part({ typ: "JWT", alg: "ES256" }) + "." + part({
    aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: "https://bakahan.com",
  });
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(head));
  return `vapid t=${head}.${b64u(sig)}, k=${env.VAPID_PUBLIC_KEY}`;
}

export const pushReady = (env) => !!(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY);

// Sends { title, body, url } to every device of every active member, or of one member when `email` is given.
// Returns how many devices the push services accepted it for.
export async function notify(env, message, email) {
  if (!pushReady(env)) return 0;
  // 40 keeps a send under the free plan's 50 outgoing requests.
  const { results } = await env.DB.prepare(
    `SELECT s.endpoint, s.p256dh, s.auth FROM push_subs s JOIN members m ON m.email = s.email AND m.active = 1
     ${email ? "WHERE s.email = ?" : ""} ORDER BY s.created_at DESC LIMIT 40`
  ).bind(...(email ? [email] : [])).all();
  const text = JSON.stringify(message);
  const gone = [];
  const sent = await Promise.all(results.map(async (s) => {
    try {
      const r = await fetch(s.endpoint, {
        method: "POST", body: await encrypt(s, text), signal: AbortSignal.timeout(10000),
        headers: {
          Authorization: await vapid(s.endpoint, env), "Content-Encoding": "aes128gcm",
          "Content-Type": "application/octet-stream", TTL: "86400", Urgency: "high",
        },
      });
      if (r.status === 404 || r.status === 410) gone.push(s.endpoint); // app removed or notifications turned off
      else if (!r.ok) console.error("push refused", r.status, (await r.text()).slice(0, 200));
      return r.ok;
    } catch (e) { console.error("push failed", e.message); return false; }
  }));
  if (gone.length) await env.DB.batch(gone.map((e) => env.DB.prepare("DELETE FROM push_subs WHERE endpoint = ?").bind(e)));
  return sent.filter(Boolean).length;
}
