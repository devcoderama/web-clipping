import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

export const SESSION_COOKIE = "web-clipping-session";
const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 hari

function secret(): string {
  // Satu password = satu secret. Jangan simpan di repo — hanya di .env.
  const pw = process.env.ADMIN_PASSWORD;
  if (!pw) throw new Error("ADMIN_PASSWORD belum diisi di .env");
  return pw;
}

export function makeSessionToken(): string {
  // Token stateless: HMAC("web-clipping", ADMIN_PASSWORD).
  // Cocok buat 1 user pribadi; kalau password diganti, semua sesi mati.
  return createHmac("sha256", secret()).update("web-clipping").digest("hex");
}

export async function login(password: string): Promise<boolean> {
  const expected = Buffer.from(secret());
  const given = Buffer.from(password);
  if (given.length !== expected.length) return false;
  if (!timingSafeEqual(given, expected)) return false;
  (await cookies()).set(SESSION_COOKIE, makeSessionToken(), {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
  return true;
}

export async function logout() {
  (await cookies()).delete(SESSION_COOKIE);
}

export async function isLoggedIn(): Promise<boolean> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return false;
  const expected = Buffer.from(makeSessionToken());
  const given = Buffer.from(token);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export async function requireLogin() {
  if (!(await isLoggedIn())) throw new Error("unauthorized");
}
