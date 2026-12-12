import { z } from "zod";
import { authenticate, ensureMethod, getDatabase, HttpError, sendError } from "../server/api.js";
import type { ApiRequest, ApiResponse } from "../server/api.js";

const profileSchema = z.object({
  name: z.string().trim().min(1).max(200),
  email: z.email().max(320),
});

export default async function handler(request: ApiRequest, response: ApiResponse) {
  try {
    ensureMethod(request, ["PUT"]);
    const userId = await authenticate(request);
    const input = profileSchema.safeParse(request.body);
    if (!input.success) throw new HttpError(400, "Os dados do perfil são inválidos.");
    const sql = getDatabase();
    await sql`
      insert into public.profiles (id, name, email)
      values (${userId}, ${input.data.name}, ${input.data.email})
      on conflict (id) do update
      set name = excluded.name, email = excluded.email, updated_at = now()`;
    return response.status(200).json({ ok: true });
  } catch (error) {
    return sendError(response, error);
  }
}
