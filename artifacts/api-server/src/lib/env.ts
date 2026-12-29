function str(name: string, fallback = ""): string {
  return process.env[name]?.trim() || fallback;
}

// Número oficial da PYX; ignora variável antiga apontando para a Fogo Zero.
const salesWhatsapp = "5581994080326";

export const env = {
  /** "evolution" | "cloud" | "zapster" | "log" (log only records, never sends). */
  whatsappProvider: str("WHATSAPP_PROVIDER", "log"),
  evolutionBaseUrl: str("EVOLUTION_API_URL"),
  evolutionApiKey: str("EVOLUTION_API_KEY"),
  evolutionInstance: str("EVOLUTION_INSTANCE"),
  cloudPhoneNumberId: str("WHATSAPP_PHONE_NUMBER_ID"),
  cloudAccessToken: str("WHATSAPP_ACCESS_TOKEN"),
  /** Zapster API: server-side only, never shipped to the browser. */
  zapsterToken: str("ZAPSTER_API_TOKEN"),
  zapsterInstanceId: str("ZAPSTER_INSTANCE_ID"),
  /** Garimpa (prospecting app): both empty means it is not told about replies. */
  garimpaUrl: str("GARIMPA_URL"),
  garimpaSecret: str("GARIMPA_SEGREDO"),
  webhookToken: str("WHATSAPP_WEBHOOK_TOKEN"),
  /** Modo antes da abertura (29/12/2026): o robô do WhatsApp só anota o contato. Guardado e desligado; "1" liga. */
  preLaunch: str("PYX_MODO_PRE_ABERTURA") === "1",
  geminiApiKey: str("GEMINI_API_KEY"),
  geminiModel: str("GEMINI_MODEL", "gemini-3.6-flash"),
  salesWhatsapp,
  alertWhatsapp: str("PYX_ALERT_WHATSAPP", salesWhatsapp),
  /** Modelo aprovado na Meta para o aviso chegar fora da janela de 24 horas.
   * Vazio: o aviso segue só como texto, como antes. */
  alertTemplate: str("PYX_ALERT_TEMPLATE"),
  alertTemplateLanguage: str("PYX_ALERT_TEMPLATE_LANG", "pt_BR"),
  /** "1" makes the bot send the contract and the term on approval. Off until the
   * contract with PYX and each plant's own term are ready. */
  autoContract: str("CONTRATO_AUTOMATICO") === "1",
  appUrl: str("APP_URL", "https://pyxenergia.com"),
  /** Shared secret for the scheduled dispatch endpoint; empty disables it. */
  cronSecret: str("CRON_SECRET"),
  /** Directory with the built SPA; empty means the API serves no static files. */
  staticDir: str("STATIC_DIR"),
} as const;
