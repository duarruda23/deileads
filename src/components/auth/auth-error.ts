// Traduz as mensagens mais comuns do Supabase Auth (que chegam sempre em inglês).
// Na Velar, o usuário vê a frase em português; no Deileads, a mensagem original continua igual.
import { IS_VELAR } from "@/lib/brand";
import { tStatic } from "@/lib/i18n/t";

export function translateAuthError(message: string | null | undefined): string {
  const msg = message ?? "";
  if (!IS_VELAR) return msg;
  const m = msg.toLowerCase();
  if (m.includes("invalid login credentials")) return tStatic("auth.err.invalidCredentials");
  if (m.includes("email not confirmed")) return tStatic("auth.err.emailNotConfirmed");
  const min = msg.match(/at least (\d+) characters/i);
  if (min && m.includes("password")) return tStatic("auth.err.weakPassword", { n: min[1] });
  if (m.includes("weak") && m.includes("password")) return tStatic("auth.err.weakPasswordGeneric");
  if (m.includes("already registered") || m.includes("already been registered")) {
    return tStatic("auth.err.alreadyRegistered");
  }
  if (m.includes("rate limit") || m.includes("for security purposes") || m.includes("too many")) {
    return tStatic("auth.err.rateLimit");
  }
  if (m.includes("should be different from the old password")) return tStatic("auth.err.samePassword");
  if (m.includes("invalid format") || (m.includes("email address") && m.includes("invalid"))) {
    return tStatic("auth.err.invalidEmail");
  }
  if (m.includes("auth session missing")) return tStatic("auth.err.sessionMissing");
  if (m.includes("failed to fetch") || m.includes("network")) return tStatic("auth.err.network");
  return msg;
}
