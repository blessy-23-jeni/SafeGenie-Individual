import {
  ArrowLeft,
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  KeyRound,
  LoaderCircle,
  Lock,
  Mail,
  ShieldCheck,
  Sparkles,
  User,
  Zap,
} from "lucide-react";
import { useState } from "react";
import {
  loginAccount,
  registerAccount,
  requestPasswordReset,
  resetPasswordWithToken,
  type AuthUser,
} from "../services/authService";

export type AuthMode = "signin" | "register" | "forgot" | "reset";

interface AuthPagesProps {
  initialMode?: AuthMode;
  notice?: string;
  resetToken?: string;
  onModeChange?: (mode: AuthMode) => void;
  onBackHome: () => void;
  onAuthenticated: (user: AuthUser) => void;
  onResetSuccess?: (message: string) => void;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function AuthPages({
  initialMode = "signin",
  notice = "",
  resetToken = "",
  onModeChange,
  onBackHome,
  onAuthenticated,
  onResetSuccess,
}: AuthPagesProps) {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [configWarning, setConfigWarning] = useState("");

  function switchMode(nextMode: AuthMode) {
    setMode(nextMode);
    setError("");
    setSuccess("");
    setConfigWarning("");
    setPassword("");
    setConfirmPassword("");
    onModeChange?.(nextMode);
  }

  const passwordRules = [
    { label: "At least 8 characters", met: password.length >= 8 },
    { label: "One uppercase letter (A-Z)", met: /[A-Z]/.test(password) },
    { label: "One lowercase letter (a-z)", met: /[a-z]/.test(password) },
    { label: "One number (0-9)", met: /[0-9]/.test(password) },
  ];

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (submitting) return;
    setError("");
    setSuccess("");
    setConfigWarning("");

    if (mode === "forgot") {
      const cleanedEmail = email.trim();
      if (!cleanedEmail || !EMAIL_PATTERN.test(cleanedEmail)) {
        setError("Please enter a valid email address.");
        return;
      }

      setSubmitting(true);
      try {
        const result = await requestPasswordReset(cleanedEmail);
        if (result.email_configured && !result.sandbox_mode) {
          setSuccess(result.message);
        } else {
          setConfigWarning(result.message);
        }
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : "Unable to send reset instructions right now.",
        );
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (mode === "reset") {
      const trimmedToken = resetToken.trim();
      if (!trimmedToken) {
        setError(
          "This password reset link is invalid or incomplete. Please request a new reset link.",
        );
        return;
      }
      if (passwordRules.some((rule) => !rule.met)) {
        setError(
          "Password must be at least 8 characters and include uppercase, lowercase, and a number.",
        );
        return;
      }
      if (password !== confirmPassword) {
        setError("New password and confirmation password do not match.");
        return;
      }

      setSubmitting(true);
      try {
        const result = await resetPasswordWithToken({
          token: trimmedToken,
          new_password: password,
          confirm_password: confirmPassword,
        });
        setSuccess(result.message);
        setPassword("");
        setConfirmPassword("");
        if (onResetSuccess) {
          onResetSuccess(result.message);
        } else {
          switchMode("signin");
        }
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : "Unable to reset your password right now.",
        );
      } finally {
        setSubmitting(false);
      }
      return;
    }

    const cleanedEmail = email.trim();
    if (!cleanedEmail || !EMAIL_PATTERN.test(cleanedEmail)) {
      setError("Please enter a valid email address.");
      return;
    }

    if (mode === "register") {
      const cleanedName = fullName.trim().replace(/\s+/g, " ");
      if (cleanedName.length < 2) {
        setError("Full name must be at least 2 characters.");
        return;
      }
      if (passwordRules.some((rule) => !rule.met)) {
        setError(
          "Password must be at least 8 characters and include uppercase, lowercase, and a number.",
        );
        return;
      }
      if (password !== confirmPassword) {
        setError("Password and confirmation password do not match.");
        return;
      }

      setSubmitting(true);
      try {
        const result = await registerAccount({
          full_name: cleanedName,
          email: cleanedEmail,
          password,
          confirm_password: confirmPassword,
        });
        setSuccess("Account created successfully! Opening your workspace…");
        onAuthenticated(result.user);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : "Unable to create your account right now.",
        );
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (!password) {
      setError("Please enter your password.");
      return;
    }

    setSubmitting(true);
    try {
      const result = await loginAccount({
        email: cleanedEmail,
        password,
      });
      setSuccess("Signed in successfully! Loading your dashboard…");
      onAuthenticated(result.user);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to sign in. Check your credentials and try again.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  const isPrimaryTabsVisible = mode === "signin" || mode === "register";
  const missingResetToken = mode === "reset" && !resetToken.trim();

  return (
    <div className="min-h-screen bg-[#F8F4E9] text-[#2B1D2B]">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 border-b border-[#E9DCD5] bg-[#FFFCF7]/95 backdrop-blur-sm">
        <div className="mx-auto flex h-[72px] max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <button
            type="button"
            onClick={onBackHome}
            className="flex items-center gap-2.5 text-left"
          >
            <span className="inline-flex items-center justify-center rounded-xl bg-gradient-to-br from-[#935073] to-[#502D55] p-1.5 text-[#FFFCF7] shadow-xs">
              <Zap size={18} className="fill-current" />
            </span>
            <span className="text-xl font-bold tracking-tight text-[#2B1D2B]">
              SalesGenie
            </span>
          </button>

          <button
            type="button"
            onClick={onBackHome}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-[#E9DCD5] bg-[#FFFCF7] px-4 py-2 text-xs font-semibold text-[#2B1D2B] transition hover:border-[#935073] hover:bg-[#F0E5ED] sm:text-sm"
          >
            <ArrowLeft size={14} />
            <span>Back to Home</span>
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto flex min-h-[calc(100vh-73px)] max-w-5xl items-center justify-center px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
        <div className="grid w-full overflow-hidden rounded-3xl border border-[#E9DCD5] bg-[#FFFCF7] shadow-[0_24px_60px_-24px_rgba(80,45,85,0.28)] lg:grid-cols-[0.9fr_1.1fr]">
          {/* Left Violet Dusk Accent Panel */}
          <aside
            className="relative flex flex-col justify-between overflow-hidden p-7 text-white sm:p-10"
            style={{
              background:
                "linear-gradient(135deg, #3D1F44 0%, #502D55 52%, #935073 100%)",
            }}
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 420 420"
              className="pointer-events-none absolute inset-0 h-full w-full opacity-20"
              preserveAspectRatio="none"
            >
              <path
                d="M0,300 C120,220 260,350 420,240 L420,420 L0,420 Z"
                fill="#EADBE7"
                fillOpacity="0.22"
              />
            </svg>

            <div className="relative z-10">
              <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-medium text-[#F6DBC0]">
                <ShieldCheck size={13} />
                Protected SaaS Workspace
              </span>

              <h1 className="mt-5 text-3xl font-extrabold leading-tight tracking-tight text-white">
                {mode === "register"
                  ? "Create your SalesGenie account."
                  : mode === "forgot"
                    ? "Recover your account access."
                    : mode === "reset"
                      ? "Set a strong new password."
                      : "Welcome back to SalesGenie."}
              </h1>

              <p className="mt-3 text-sm leading-6 text-[#EADBE7]/90">
                {mode === "register"
                  ? "Set up your account to access AI-powered lead scoring, conversation intelligence, and ML revenue forecasting."
                  : mode === "forgot"
                    ? "Request a time-limited, single-use reset link sent to your registered email address."
                    : mode === "reset"
                      ? "Choose a new password below. All older signed-in sessions will automatically expire."
                      : "Sign in securely with your registered email and password to open your dashboard."}
              </p>

              <ul className="mt-6 space-y-2.5 text-xs text-[#EADBE7]/95 sm:text-sm">
                {[
                  "Encrypted password storage & signed JWT sessions",
                  "Single-use hashed password reset links with short expiry",
                  "Real-time CRM pipeline & dataset analytics",
                ].map((item) => (
                  <li key={item} className="flex items-start gap-2.5">
                    <Sparkles
                      size={14}
                      className="mt-0.5 shrink-0 text-[#F6DBC0]"
                    />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="relative z-10 mt-8 border-t border-white/15 pt-5 text-xs text-[#EADBE7]/90">
              Smarter Insights. Higher Conversions.
            </div>
          </aside>

          {/* Right Form Panel */}
          <section className="flex flex-col justify-center p-6 sm:p-10">
            {/* Mode Switcher (Sign In / Create Account) */}
            {isPrimaryTabsVisible && (
              <div
                role="tablist"
                aria-label="Authentication mode"
                className="mb-6 grid grid-cols-2 rounded-full border border-[#E9DCD5] bg-[#F8F4E9]/75 p-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === "signin"}
                  onClick={() => switchMode("signin")}
                  className={`min-h-[38px] rounded-full px-4 py-1.5 text-xs font-semibold transition sm:text-sm ${
                    mode === "signin"
                      ? "bg-[#502D55] text-white shadow-xs"
                      : "text-[#765F76] hover:text-[#502D55]"
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === "register"}
                  onClick={() => switchMode("register")}
                  className={`min-h-[38px] rounded-full px-4 py-1.5 text-xs font-semibold transition sm:text-sm ${
                    mode === "register"
                      ? "bg-[#502D55] text-white shadow-xs"
                      : "text-[#765F76] hover:text-[#502D55]"
                  }`}
                >
                  Create Account
                </button>
              </div>
            )}

            {!isPrimaryTabsVisible && (
              <div className="mb-5">
                <button
                  type="button"
                  onClick={() => switchMode("signin")}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#935073] transition hover:text-[#502D55] hover:underline"
                >
                  <ArrowLeft size={14} />
                  <span>Back to Sign In</span>
                </button>
              </div>
            )}

            <h2 className="text-2xl font-bold tracking-tight text-[#2B1D2B]">
              {mode === "register"
                ? "Create Account"
                : mode === "forgot"
                  ? "Forgot Password"
                  : mode === "reset"
                    ? "Reset Password"
                    : "Sign In"}
            </h2>
            <p className="mt-1 text-sm text-[#765F76]">
              {mode === "register"
                ? "Fill in your details below to register a new workspace account."
                : mode === "forgot"
                  ? "Enter your registered email address to receive a password reset link."
                  : mode === "reset"
                    ? "Enter and confirm your new password below."
                    : "Enter your registered email and password to continue."}
            </p>

            {notice && !error && !success && !configWarning && (
              <div
                role="status"
                className="mt-4 rounded-2xl border border-[#F6DBC0] bg-[#F6DBC0]/35 px-4 py-3 text-xs font-medium text-[#502D55]"
              >
                {notice}
              </div>
            )}

            {configWarning && (
              <div
                role="status"
                className="mt-4 rounded-2xl border border-[#F6DBC0] bg-[#F6DBC0]/45 px-4 py-3 text-xs font-medium text-[#502D55]"
              >
                {configWarning}
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="mt-4 rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800"
              >
                <p>{error}</p>
                {mode === "reset" && (
                  <button
                    type="button"
                    onClick={() => switchMode("forgot")}
                    className="mt-2 inline-flex font-semibold text-[#502D55] underline hover:text-[#935073]"
                  >
                    Request a new reset link
                  </button>
                )}
              </div>
            )}

            {success && (
              <div
                role="status"
                className="mt-4 rounded-2xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800"
              >
                {success}
              </div>
            )}

            {missingResetToken ? (
              <div className="mt-5 space-y-4 rounded-2xl border border-rose-200 bg-rose-50/75 p-4 text-xs text-rose-900">
                <p className="font-medium">
                  This password reset link is invalid or missing a reset token.
                </p>
                <button
                  type="button"
                  onClick={() => switchMode("forgot")}
                  className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-full bg-[#502D55] px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-[#935073]"
                >
                  <KeyRound size={14} />
                  <span>Request New Reset Link</span>
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} noValidate className="mt-5 space-y-4">
                {mode === "register" && (
                  <div>
                    <label
                      htmlFor="auth-full-name"
                      className="mb-1.5 block text-xs font-semibold text-[#2B1D2B]"
                    >
                      Full Name
                    </label>
                    <div className="flex items-center gap-2.5 rounded-xl border border-[#E9DCD5] bg-[#F8F4E9]/55 px-3.5 py-2.5 focus-within:border-[#935073] focus-within:bg-[#FFFCF7]">
                      <User size={16} className="shrink-0 text-[#765F76]" />
                      <input
                        id="auth-full-name"
                        type="text"
                        required
                        autoComplete="name"
                        value={fullName}
                        onChange={(event) => setFullName(event.target.value)}
                        placeholder="Priya Sharma"
                        className="w-full min-w-0 bg-transparent text-sm text-[#2B1D2B] outline-none placeholder:text-[#765F76]/70"
                      />
                    </div>
                  </div>
                )}

                {(mode === "signin" || mode === "register" || mode === "forgot") && (
                  <div>
                    <label
                      htmlFor="auth-email"
                      className="mb-1.5 block text-xs font-semibold text-[#2B1D2B]"
                    >
                      Email Address
                    </label>
                    <div className="flex items-center gap-2.5 rounded-xl border border-[#E9DCD5] bg-[#F8F4E9]/55 px-3.5 py-2.5 focus-within:border-[#935073] focus-within:bg-[#FFFCF7]">
                      <Mail size={16} className="shrink-0 text-[#765F76]" />
                      <input
                        id="auth-email"
                        type="email"
                        required
                        autoComplete="email"
                        value={email}
                        onChange={(event) => setEmail(event.target.value)}
                        placeholder="name@company.com"
                        className="w-full min-w-0 bg-transparent text-sm text-[#2B1D2B] outline-none placeholder:text-[#765F76]/70"
                      />
                    </div>
                  </div>
                )}

                {(mode === "signin" || mode === "register" || mode === "reset") && (
                  <div>
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <label
                        htmlFor="auth-password"
                        className="block text-xs font-semibold text-[#2B1D2B]"
                      >
                        {mode === "reset" ? "New Password" : "Password"}
                      </label>
                      {mode === "signin" && (
                        <button
                          type="button"
                          onClick={() => switchMode("forgot")}
                          className="text-xs font-semibold text-[#935073] transition hover:text-[#502D55] hover:underline"
                        >
                          Forgot Password?
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-2.5 rounded-xl border border-[#E9DCD5] bg-[#F8F4E9]/55 px-3.5 py-2.5 focus-within:border-[#935073] focus-within:bg-[#FFFCF7]">
                      <Lock size={16} className="shrink-0 text-[#765F76]" />
                      <input
                        id="auth-password"
                        type={showPassword ? "text" : "password"}
                        required
                        autoComplete={
                          mode === "signin" ? "current-password" : "new-password"
                        }
                        value={password}
                        onChange={(event) => setPassword(event.target.value)}
                        placeholder={
                          mode === "signin"
                            ? "Enter your password"
                            : mode === "reset"
                              ? "Enter a strong new password"
                              : "Create a strong password"
                        }
                        className="w-full min-w-0 bg-transparent text-sm text-[#2B1D2B] outline-none placeholder:text-[#765F76]/70"
                      />
                      <button
                        type="button"
                        aria-label={
                          showPassword ? "Hide password" : "Show password"
                        }
                        onClick={() => setShowPassword((prev) => !prev)}
                        className="shrink-0 text-[#765F76] transition hover:text-[#502D55]"
                      >
                        {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                  </div>
                )}

                {(mode === "register" || mode === "reset") && (
                  <>
                    <ul className="grid grid-cols-1 gap-1.5 rounded-xl border border-[#E9DCD5]/80 bg-[#F8F4E9]/45 px-3.5 py-2.5 text-[11px] sm:grid-cols-2">
                      {passwordRules.map((rule) => (
                        <li
                          key={rule.label}
                          className={`flex items-center gap-1.5 ${
                            rule.met
                              ? "font-semibold text-[#502D55]"
                              : "text-[#765F76]"
                          }`}
                        >
                          <Check
                            size={12}
                            className={
                              rule.met ? "text-[#935073]" : "opacity-35"
                            }
                          />
                          <span>{rule.label}</span>
                        </li>
                      ))}
                    </ul>

                    <div>
                      <label
                        htmlFor="auth-confirm-password"
                        className="mb-1.5 block text-xs font-semibold text-[#2B1D2B]"
                      >
                        {mode === "reset"
                          ? "Confirm New Password"
                          : "Confirm Password"}
                      </label>
                      <div className="flex items-center gap-2.5 rounded-xl border border-[#E9DCD5] bg-[#F8F4E9]/55 px-3.5 py-2.5 focus-within:border-[#935073] focus-within:bg-[#FFFCF7]">
                        <Lock size={16} className="shrink-0 text-[#765F76]" />
                        <input
                          id="auth-confirm-password"
                          type={showConfirmPassword ? "text" : "password"}
                          required
                          autoComplete="new-password"
                          value={confirmPassword}
                          onChange={(event) =>
                            setConfirmPassword(event.target.value)
                          }
                          placeholder={
                            mode === "reset"
                              ? "Re-enter your new password"
                              : "Re-enter your password"
                          }
                          className="w-full min-w-0 bg-transparent text-sm text-[#2B1D2B] outline-none placeholder:text-[#765F76]/70"
                        />
                        <button
                          type="button"
                          aria-label={
                            showConfirmPassword
                              ? "Hide confirmation password"
                              : "Show confirmation password"
                          }
                          onClick={() =>
                            setShowConfirmPassword((prev) => !prev)
                          }
                          className="shrink-0 text-[#765F76] transition hover:text-[#502D55]"
                        >
                          {showConfirmPassword ? (
                            <EyeOff size={16} />
                          ) : (
                            <Eye size={16} />
                          )}
                        </button>
                      </div>
                    </div>
                  </>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="mt-2 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full bg-[#502D55] px-6 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-[#935073] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {submitting ? (
                    <>
                      <LoaderCircle size={16} className="animate-spin" />
                      <span>
                        {mode === "register"
                          ? "Creating Account…"
                          : mode === "forgot"
                            ? "Sending Reset Link…"
                            : mode === "reset"
                              ? "Updating Password…"
                              : "Signing In…"}
                      </span>
                    </>
                  ) : (
                    <>
                      <span>
                        {mode === "register"
                          ? "Create Account & Enter Workspace"
                          : mode === "forgot"
                            ? "Send Reset Link"
                            : mode === "reset"
                              ? "Reset Password"
                              : "Sign In to Dashboard"}
                      </span>
                      <ArrowRight size={16} />
                    </>
                  )}
                </button>
              </form>
            )}

            <p className="mt-5 text-center text-xs text-[#765F76]">
              {mode === "register" ? (
                <>
                  Already have an account?{" "}
                  <button
                    type="button"
                    onClick={() => switchMode("signin")}
                    className="font-semibold text-[#502D55] hover:text-[#935073] hover:underline"
                  >
                    Sign In
                  </button>
                </>
              ) : mode === "forgot" || mode === "reset" ? (
                <>
                  Remembered your password?{" "}
                  <button
                    type="button"
                    onClick={() => switchMode("signin")}
                    className="font-semibold text-[#502D55] hover:text-[#935073] hover:underline"
                  >
                    Back to Sign In
                  </button>
                </>
              ) : (
                <>
                  New to SalesGenie?{" "}
                  <button
                    type="button"
                    onClick={() => switchMode("register")}
                    className="font-semibold text-[#502D55] hover:text-[#935073] hover:underline"
                  >
                    Create Account
                  </button>
                </>
              )}
            </p>
          </section>
        </div>
      </main>
    </div>
  );
}
