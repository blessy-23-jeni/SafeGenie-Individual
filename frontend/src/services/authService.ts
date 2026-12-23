import { apiRequest } from "./leadService";

const TOKEN_STORAGE_KEY = "salesgenie-auth-token";
const LEGACY_SESSION_KEY = "salesgenie-user-session";

export interface AuthUser {
  id: string;
  full_name: string;
  email: string;
  is_active: boolean;
  created_at: string;
}

export interface AuthTokenResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
  user: AuthUser;
}

export interface RegisterPayload {
  full_name: string;
  email: string;
  password: string;
  confirm_password: string;
}

export interface LoginPayload {
  email: string;
  password: string;
}

export interface ForgotPasswordResponse {
  message: string;
  email_configured: boolean;
  sandbox_mode?: boolean;
}

export interface ResetPasswordPayload {
  token: string;
  new_password: string;
  confirm_password: string;
}

export interface ResetPasswordResponse {
  message: string;
}

let unauthorizedHandler: ((message?: string) => void) | null = null;

export function setOnUnauthorizedHandler(
  handler: ((message?: string) => void) | null,
): void {
  unauthorizedHandler = handler;
}

export function notifyUnauthorized(message?: string): void {
  clearStoredAuthToken();
  unauthorizedHandler?.(message);
}

export function getStoredAccessToken(): string | null {
  try {
    return window.localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredAccessToken(token: string): void {
  try {
    window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
    window.sessionStorage.removeItem(LEGACY_SESSION_KEY);
  } catch {
    // Ignore storage errors in restricted browsing modes.
  }
}

export function clearStoredAuthToken(): void {
  try {
    window.localStorage.removeItem(TOKEN_STORAGE_KEY);
    window.sessionStorage.removeItem(LEGACY_SESSION_KEY);
  } catch {
    // Ignore storage errors in restricted browsing modes.
  }
}

export async function registerAccount(
  payload: RegisterPayload,
): Promise<AuthTokenResponse> {
  const response = await apiRequest<AuthTokenResponse>("/api/auth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  setStoredAccessToken(response.access_token);
  return response;
}

export async function loginAccount(
  payload: LoginPayload,
): Promise<AuthTokenResponse> {
  const response = await apiRequest<AuthTokenResponse>("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  setStoredAccessToken(response.access_token);
  return response;
}

export async function getCurrentUser(): Promise<AuthUser> {
  return apiRequest<AuthUser>("/api/auth/me");
}

export async function logoutAccount(): Promise<void> {
  const token = getStoredAccessToken();
  try {
    if (token) {
      await apiRequest<{ message: string }>("/api/auth/logout", {
        method: "POST",
      });
    }
  } catch {
    // Local session cleanup must always proceed even if the token already expired.
  } finally {
    clearStoredAuthToken();
  }
}

export async function requestPasswordReset(
  email: string,
): Promise<ForgotPasswordResponse> {
  return apiRequest<ForgotPasswordResponse>("/api/auth/forgot-password", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email }),
  });
}

export async function resetPasswordWithToken(
  payload: ResetPasswordPayload,
): Promise<ResetPasswordResponse> {
  const response = await apiRequest<ResetPasswordResponse>(
    "/api/auth/reset-password",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    },
  );
  clearStoredAuthToken();
  return response;
}
