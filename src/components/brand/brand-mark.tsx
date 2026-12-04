import { MessageSquare } from "lucide-react";
import { IS_VELAR, VELAR_SYMBOL_PATH } from "@/lib/brand";
import { cn } from "@/lib/utils";

/** Ícone da marca: símbolo "CV" na Velar, balão de conversa no Deileads. Herda a cor do texto. */
export function BrandMark({ className }: { className?: string }) {
  if (IS_VELAR) {
    return (
      <svg viewBox="22 40 106 70" className={cn("h-4 w-4", className)} role="img" aria-label="Clínica Velar">
        <path fill="currentColor" d={VELAR_SYMBOL_PATH} />
      </svg>
    );
  }
  return <MessageSquare className={cn("h-4 w-4", className)} />;
}
