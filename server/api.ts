import { verifyToken } from "@clerk/backend";
import { neon } from "@neondatabase/serverless";
import type { IncomingMessage, ServerResponse } from "node:http";

export interface ApiRequest extends IncomingMessage {
  query: Record<string, string | string[] | undefined>;
  body: unknown;
}

export interface ApiResponse extends ServerResponse {
  status(code: number): this;
  json(body: unknown): this;
}

export class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export async function authenticate(request: ApiRequest): Promise<string> {
  const authorization = request.headers.authorization;
  const token = typeof authorization === "string" ? authorization.match(/^Bearer\s+(.+)$/i)?.[1] : null;
  if (!token) throw new HttpError(401, "Entre na sua conta para continuar.");

  const secretKey = process.env.CLERK_SECRET_KEY;
  if (!secretKey) throw new HttpError(500, "O servidor ainda não foi configurado com as credenciais do Clerk.");

  let userId: string;
  try {
    const claims = await verifyToken(token, { secretKey });
    userId = claims.sub;
  } catch {
    throw new HttpError(401, "Sua sessão é inválida ou expirou. Entre novamente.");
  }

  const allowedUsers = (process.env.CLERK_ALLOWED_USER_IDS ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
  if (!allowedUsers.length) throw new HttpError(500, "Configure os usuários autorizados no servidor.");
  if (!allowedUsers.includes(userId)) throw new HttpError(403, "Esta conta não tem acesso ao espaço Lemonê.");
  return userId;
}

export function getDatabase() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new HttpError(500, "O servidor ainda não foi configurado com o banco Neon.");
  return neon(connectionString);
}

export function sendError(response: ApiResponse, error: unknown) {
  if (error instanceof HttpError) {
    return response.status(error.status).json({ error: error.message });
  }
  console.error("Lemonê API error:", error);
  return response.status(500).json({ error: "Ocorreu um erro interno. Tente novamente." });
}

export function ensureMethod(request: ApiRequest, allowed: string[]) {
  if (!allowed.includes(request.method ?? "")) throw new HttpError(405, "Método não permitido.");
}
