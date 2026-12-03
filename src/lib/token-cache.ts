export type CachedAccessToken = {
  accessToken: string;
  /** Unix epoch milliseconds. Null means the token does not expire. */
  expiresAt: number | null;
  scope?: string;
};

export type TokenCache = {
  read(key: string): Promise<CachedAccessToken | null>;
  write(key: string, token: CachedAccessToken): Promise<void>;
};

export function memoryTokenCache(): TokenCache {
  const store = new Map<string, CachedAccessToken>();
  return {
    async read(key) {
      return store.get(key) ?? null;
    },
    async write(key, token) {
      store.set(key, token);
    },
  };
}

export function tokenStillValid(
  token: CachedAccessToken,
  now: number,
  bufferMs: number,
): boolean {
  if (token.expiresAt == null) return true;
  return token.expiresAt - now > bufferMs;
}
