/**
 * Verify a bearer session token against the configured session store.
 */
export async function verifySession(token, store) {
  if (typeof token !== "string" || !token.startsWith("tok_")) {
    return { valid: false, reason: "malformed_token" };
  }

  const session = await store.get(token);
  if (!session) {
    return { valid: false, reason: "not_found" };
  }

  if (session.expiresAt <= Date.now()) {
    return { valid: false, reason: "expired" };
  }

  return {
    valid: true,
    userId: session.userId,
    role: session.role ?? "member",
  };
}
