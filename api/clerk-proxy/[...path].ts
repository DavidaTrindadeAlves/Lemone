import { clerkProxyHandler } from "../../server/clerk-proxy.js";
import type { ApiRequest, ApiResponse } from "../../server/api.js";

export const config = { api: { bodyParser: false } };

export default function handler(request: ApiRequest, response: ApiResponse) {
  return clerkProxyHandler(request, response);
}
