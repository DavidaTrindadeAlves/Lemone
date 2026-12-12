type TokenGetter = () => Promise<string | null>;

export async function apiRequest<T>(
  getToken: TokenGetter,
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const token = await getToken();
  if (!token) throw new Error("Sua sessão expirou. Entre novamente para continuar.");

  const response = await fetch(path, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      ...init.headers,
    },
  });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message = typeof body === "object" && body !== null && "error" in body
      && typeof body.error === "string" ? body.error : "Não foi possível concluir a operação.";
    throw new Error(message);
  }
  return body as T;
}
