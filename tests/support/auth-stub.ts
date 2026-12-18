/**
 * A small stand-in for Supabase Auth, for browser tests and local development
 * without a Supabase project. It signs real ES256 tokens, so the app verifies
 * them exactly as it would in production. Never deployed: src does not import it.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { exportJWK, generateKeyPair, SignJWT, decodeJwt } from "jose";

export interface StubUser { id: string; email: string; password: string | null }
export interface StubMail { to: string; type: "invite" | "recovery"; path: string }

/** Local accounts only. They exist nowhere but in this stub. */
export const LOCAL_PASSWORD = "local-development-only";
export const PUBLISHABLE_KEY = "sb_publishable_local";
export const SECRET_KEY = "sb_secret_local";

export async function startAuthStub(options: { port: number; users: StubUser[]; file?: string; onMail?: (mail: StubMail) => void; onUser?: (user: StubUser) => Promise<void> }) {
  const url = `http://127.0.0.1:${options.port}`;
  const { publicKey, privateKey } = await generateKeyPair("ES256");
  const jwk = { ...(await exportJWK(publicKey)), kid: "local", alg: "ES256", use: "sig" };
  const saved = options.file && existsSync(options.file) ? (JSON.parse(readFileSync(options.file, "utf8")) as StubUser[]) : [];
  const users = new Map([...options.users, ...saved].map((u) => [u.id, u]));
  const save = () => options.file && writeFileSync(options.file, JSON.stringify([...users.values()], null, 2));
  const refresh = new Map<string, string>();
  const tokens = new Map<string, { userId: string; type: string }>();
  const mail: StubMail[] = [];

  const view = (u: StubUser) => ({ id: u.id, aud: "authenticated", role: "authenticated", email: u.email, email_confirmed_at: u.password ? "2026-01-01T00:00:00Z" : null, app_metadata: {}, user_metadata: {}, identities: [], created_at: "2026-01-01T00:00:00Z" });
  const session = async (u: StubUser) => {
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    const access_token = await new SignJWT({ email: u.email, role: "authenticated", session_id: randomUUID(), aal: "aal1" })
      .setProtectedHeader({ alg: "ES256", kid: "local", typ: "JWT" }).setSubject(u.id).setIssuer(`${url}/auth/v1`).setAudience("authenticated").setIssuedAt().setExpirationTime(expiresAt).sign(privateKey);
    const refresh_token = randomBytes(16).toString("hex");
    refresh.set(refresh_token, u.id);
    return { access_token, refresh_token, token_type: "bearer", expires_in: 3600, expires_at: expiresAt, user: view(u) };
  };
  const send = (u: StubUser, type: StubMail["type"]) => {
    const token = randomBytes(24).toString("hex");
    tokens.set(token, { userId: u.id, type });
    const message = { to: u.email, type, path: `/auth/confirm?token_hash=${token}&type=${type}` };
    mail.push(message);
    options.onMail?.(message);
  };
  const byEmail = (email: unknown) => [...users.values()].find((u) => u.email === String(email).toLowerCase());

  const route = async (method: string, path: URL, body: Record<string, unknown>, bearer: string): Promise<[number, unknown]> => {
    const current = () => {
      try {
        return users.get(decodeJwt(bearer).sub ?? "");
      } catch {
        return undefined;
      }
    };
    const fail = (status: number, code: string): [number, unknown] => [status, { code: status, error_code: code, msg: code }];
    const adminUser = /^\/auth\/v1\/admin\/users\/([^/]+)$/.exec(path.pathname);
    if (method === "PUT" && adminUser) {
      if (bearer !== SECRET_KEY) return fail(401, "not_admin");
      const u = users.get(adminUser[1]!);
      if (!u) return fail(404, "user_not_found");
      if (typeof body.password === "string") u.password = body.password;
      save();
      return [200, view(u)];
    }
    switch (`${method} ${path.pathname}`) {
      case "POST /auth/v1/admin/users": {
        if (bearer !== SECRET_KEY) return fail(401, "not_admin");
        if (byEmail(body.email)) return fail(422, "email_exists");
        if (String(body.password ?? "").length < 6) return fail(422, "weak_password");
        const u = { id: randomUUID(), email: String(body.email).toLowerCase(), password: String(body.password) };
        users.set(u.id, u);
        await options.onUser?.(u);
        save();
        return [200, view(u)];
      }
      case "GET /auth/v1/.well-known/jwks.json": return [200, { keys: [jwk] }];
      case "POST /auth/v1/token": {
        const user = path.searchParams.get("grant_type") === "password" ? byEmail(body.email) : users.get(refresh.get(String(body.refresh_token)) ?? "");
        if (!user || (path.searchParams.get("grant_type") === "password" && (!user.password || user.password !== body.password))) return fail(400, "invalid_credentials");
        return [200, await session(user)];
      }
      case "GET /auth/v1/user": { const u = current(); return u ? [200, view(u)] : fail(401, "bad_jwt"); }
      case "PUT /auth/v1/user": {
        const u = current();
        if (!u) return fail(401, "bad_jwt");
        u.password = String(body.password);
        save();
        return [200, view(u)];
      }
      case "POST /auth/v1/verify": {
        const token = tokens.get(String(body.token_hash));
        if (!token || token.type !== body.type) return fail(403, "otp_expired");
        tokens.delete(String(body.token_hash));
        return [200, await session(users.get(token.userId)!)];
      }
      case "POST /auth/v1/recover": { const u = byEmail(body.email); if (u) send(u, "recovery"); return [200, {}]; }
      case "POST /auth/v1/logout": return [204, null];
      case "POST /auth/v1/invite": {
        if (bearer !== SECRET_KEY) return fail(401, "not_admin");
        const existing = byEmail(body.email);
        if (existing?.password) return fail(422, "email_exists");
        const u = existing ?? { id: randomUUID(), email: String(body.email).toLowerCase(), password: null };
        users.set(u.id, u);
        await options.onUser?.(u);
        save();
        send(u, "invite");
        return [200, view(u)];
      }
      case "POST /auth/v1/admin/generate_link": {
        if (bearer !== SECRET_KEY) return fail(401, "not_admin");
        const type = body.type as StubMail["type"];
        const existing = byEmail(body.email);
        if (type === "invite" && existing?.password) return fail(422, "email_exists");
        if (type === "recovery" && !existing) return fail(404, "user_not_found");
        const u = existing ?? { id: randomUUID(), email: String(body.email).toLowerCase(), password: null };
        users.set(u.id, u);
        await options.onUser?.(u);
        save();
        const hashed_token = randomBytes(24).toString("hex");
        tokens.set(hashed_token, { userId: u.id, type });
        return [200, { ...view(u), action_link: "", email_otp: "", hashed_token, redirect_to: "", verification_type: type }];
      }
      case "GET /auth/v1/admin/users": return bearer === SECRET_KEY ? [200, { users: [...users.values()].map(view), aud: "authenticated" }] : fail(401, "not_admin");
      case "GET /test/mail": return [200, mail];
      default: return fail(404, "not_found");
    }
  };

  const server = createServer((req, res) => {
    let text = "";
    req.on("data", (d: Buffer) => (text += d.toString()));
    req.on("end", async () => {
      const bearer = (req.headers.authorization ?? "").replace(/^Bearer /, "") || String(req.headers.apikey ?? "");
      const [status, body] = await route(req.method!, new URL(req.url!, url), text ? (JSON.parse(text) as Record<string, unknown>) : {}, bearer);
      res.writeHead(status, { "Content-Type": "application/json" }).end(body === null ? undefined : JSON.stringify(body));
    });
  });
  await new Promise<void>((resolve, reject) => server.once("error", reject).listen(options.port, "127.0.0.1", resolve));
  return { url, stop: () => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }) };
}
