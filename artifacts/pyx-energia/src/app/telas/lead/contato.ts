// Contato do lead. Arquivo puro (sem React): testado com `node --test`.

/** `https://wa.me/<dígitos>` (com o 55 do Brasil quando o número vem só com DDD), ou null se não der número. */
export function linkDoWhatsapp(telefone: string): string | null {
  let digitos = telefone.replace(/\D/g, "").replace(/^0+/, "");
  if (digitos.length === 10 || digitos.length === 11) digitos = `55${digitos}`;
  return digitos.length >= 12 ? `https://wa.me/${digitos}` : null;
}
