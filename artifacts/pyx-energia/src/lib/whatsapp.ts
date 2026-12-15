import { trackWhatsAppClick } from "@/lib/tracking";

// Número oficial da PYX (só dígitos, com DDI). Fixo no código para não ser sobrescrito por variável antiga no Vercel.
export const WHATSAPP_NUMBER = "5581994080326";

export function whatsappUrl(text?: string): string {
  const base = `https://wa.me/${WHATSAPP_NUMBER}`;
  return text ? `${base}?text=${encodeURIComponent(text)}` : base;
}

/** Abre o WhatsApp registrando o clique como conversão. */
export function openWhatsApp(origin: string, text?: string): void {
  trackWhatsAppClick(origin);
  window.open(whatsappUrl(text), "_blank", "noopener");
}
