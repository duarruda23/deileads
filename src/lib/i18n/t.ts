// Tradução fora de componente React (módulos de lib, constantes, mensagens montadas no servidor).
// Usa o idioma fixo da instalação: pt-BR na Velar, inglês no Deileads. Dentro de componente,
// prefira useTranslations(), que respeita a escolha de idioma do usuário no Deileads.
import { IS_VELAR } from "@/lib/brand";
import { dictionaries, type DictKey } from "@/lib/i18n/dictionaries";

export function tStatic(key: DictKey, vars?: Record<string, string | number>): string {
  const dict = IS_VELAR ? dictionaries["pt-BR"] : dictionaries.en;
  let str: string = dict[key] ?? dictionaries.en[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) str = str.replaceAll(`{${k}}`, String(v));
  return str;
}
