import { clerkFrontendApiProxy } from "@clerk/backend/proxy";
import { Buffer } from "node:buffer";
import type { ApiRequest, ApiResponse } from "./api.js";

const apiPath = "/api/clerk-proxy";
const proxyPath = "/__clerk";
const proxyPathParam = "clerkProxyPath";
const allowedMethods = new Set(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]);

async function readBody(request: ApiRequest): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

function getHeader(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function getProxyRequestUrl(request: ApiRequest): URL {
  const host = getHeader(request.headers["x-forwarded-host"]) ?? getHeader(request.headers.host);
  if (!host) throw new Error("Missing request host");

  const protocol = getHeader(request.headers["x-forwarded-proto"]) ?? "https";
  const incomingUrl = new URL(request.url ?? "/", `${protocol}://${host}`);
  const incomingPath = incomingUrl.pathname;
  const suffix = incomingPath === apiPath
    ? getProxyPathSuffix(request.query[proxyPathParam])
    : incomingPath.startsWith(`${apiPath}/`)
      ? incomingPath.slice(apiPath.length)
      : incomingPath === proxyPath || incomingPath.startsWith(`${proxyPath}/`)
        ? incomingPath.slice(proxyPath.length)
        : null;

  if (suffix === null) throw new Error("Request path does not match the Clerk proxy");

  incomingUrl.searchParams.delete(proxyPathParam);
  const forwardedUrl = new URL(`${proxyPath}${suffix}`, incomingUrl.origin);
  forwardedUrl.search = incomingUrl.search;
  return forwardedUrl;
}

function getProxyPathSuffix(value: string | string[] | undefined): string {
  const path = Array.isArray(value) ? value.join("/") : value;
  if (!path) return "";
  const segments = path.replace(/^\/+/, "").split("/");
  return `/${segments.map((segment) => encodeURIComponent(segment)).join("/")}`;
}

export async function clerkProxyHandler(request: ApiRequest, response: ApiResponse) {
  const method = request.method ?? "GET";
  if (!allowedMethods.has(method)) {
    response.setHeader("Allow", [...allowedMethods].join(", "));
    return response.status(405).json({ error: "Método não permitido." });
  }

  try {
    const url = getProxyRequestUrl(request);
    const headers = new Headers();
    for (const [name, value] of Object.entries(request.headers)) {
      if (value !== undefined) headers.set(name, Array.isArray(value) ? value.join(", ") : value);
    }

    const init: RequestInit = { method, headers, redirect: "manual" };
    if (method !== "GET" && method !== "HEAD") {
      init.body = new Uint8Array(await readBody(request));
    }

    const proxyRequest = new Request(url, init);
    const proxyResponse = await clerkFrontendApiProxy(proxyRequest, {
      proxyPath,
      publishableKey: process.env.VITE_CLERK_PUBLISHABLE_KEY,
      secretKey: process.env.CLERK_SECRET_KEY,
    });

    response.statusCode = proxyResponse.status;
    proxyResponse.headers.forEach((value, name) => {
      if (name.toLowerCase() !== "set-cookie") response.setHeader(name, value);
    });

    const headersWithCookies = proxyResponse.headers as Headers & { getSetCookie?: () => string[] };
    const cookies = headersWithCookies.getSetCookie?.();
    const combinedCookie = proxyResponse.headers.get("set-cookie");
    if (cookies?.length) response.setHeader("set-cookie", cookies);
    else if (combinedCookie) response.setHeader("set-cookie", combinedCookie);

    return response.end(Buffer.from(await proxyResponse.arrayBuffer()));
  } catch (error) {
    console.error("Clerk proxy error:", error);
    return response.status(502).json({
      errors: [{ code: "proxy_request_failed", message: "O serviço de autenticação está indisponível." }],
    });
  }
}
