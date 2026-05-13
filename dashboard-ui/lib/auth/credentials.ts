import bcrypt from "bcryptjs";

// ============================================
// DASHBOARD CREDENTIAL VALIDATION
// ============================================

export async function validateCredentials(
  username: string,
  password: string
): Promise<boolean> {
  const envUsername = process.env.DASHBOARD_USERNAME;
  const envPasswordHash = process.env.DASHBOARD_PASSWORD_HASH;

  // DEBUG: Log env var status (remove in production)
  console.log("[AUTH DEBUG] Env username present:", !!envUsername);
  console.log("[AUTH DEBUG] Env password hash present:", !!envPasswordHash);
  console.log("[AUTH DEBUG] Input username:", username);

  // Safety checks
  if (!envUsername || !envPasswordHash) {
    console.error("[AUTH] Missing env credentials");
    return false;
  }

  // Check username first (fast fail)
  if (username !== envUsername) {
    console.log("[AUTH DEBUG] Username mismatch:", username, "!==", envUsername);
    return false;
  }

  // Compare password with bcrypt hash
  try {
    const isValid = await bcrypt.compare(password, envPasswordHash);
    console.log("[AUTH DEBUG] Password validation result:", isValid);
    return isValid;
  } catch (err) {
    console.error("[AUTH] Password comparison failed:", err);
    return false;
  }
}