function str(name: string, fallback = ""): string {
  return process.env[name]?.trim() || fallback;
}

function lista(name: string): string[] {
  return (process.env[name] ?? "")
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

const salesWhatsapp = str("PYX_SALES_WHATSAPP", "5581988358272");

export const env = {
  /** "evolution" | "cloud" | "log" (log only records, never sends). */
  whatsappProvider: str("WHATSAPP_PROVIDER", "log"),
  evolutionBaseUrl: str("EVOLUTION_API_URL"),
  evolutionApiKey: str("EVOLUTION_API_KEY"),
  evolutionInstance: str("EVOLUTION_INSTANCE"),
  cloudPhoneNumberId: str("WHATSAPP_PHONE_NUMBER_ID"),
  cloudAccessToken: str("WHATSAPP_ACCESS_TOKEN"),
  webhookToken: str("WHATSAPP_WEBHOOK_TOKEN"),
  geminiApiKey: str("GEMINI_API_KEY"),
  geminiModel: str("GEMINI_MODEL", "gemini-3.6-flash"),
  salesWhatsapp,
  alertWhatsapp: str("PYX_ALERT_WHATSAPP", salesWhatsapp),
  appUrl: str("APP_URL", "https://pyxenergia.com"),
  /** Shared secret for the scheduled dispatch endpoint; empty disables it. */
  cronSecret: str("CRON_SECRET"),
  /** Directory with the built SPA; empty means the API serves no static files. */
  staticDir: str("STATIC_DIR"),
  /**
   * E-mails (verificados no Clerk) que são super administradores: fonte da verdade contínua,
   * conferida a cada acesso; quem sai da lista perde o papel.
   */
  superAdminEmails: lista("SUPER_ADMIN_EMAILS"),
  /** Slug da empresa padrão; vazio usa a única empresa existente, se houver só uma. */
  empresaPadraoSlug: str("EMPRESA_PADRAO_SLUG"),
} as const;
