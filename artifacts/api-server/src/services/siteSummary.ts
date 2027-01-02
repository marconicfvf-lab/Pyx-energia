// Pure parsing, with no imports so it runs under the plain Node test runner.

export interface SiteSummary {
  name?: string;
  city?: string;
  state?: string;
  customerType?: "CPF" | "CNPJ";
  distributor?: string;
}

const UF = "AL|BA|CE|GO|PA|PE|PI|RN";

const UF_BY_DISTRIBUTOR: Record<string, string> = {
  "Neoenergia Pernambuco": "PE",
  "Equatorial Alagoas": "AL",
  "Neoenergia Coelba": "BA",
  "Enel Ceará": "CE",
  "Equatorial Goiás": "GO",
  "Neoenergia Cosern": "RN",
  "Equatorial Piauí": "PI",
  "Equatorial Pará": "PA",
};

/** "Recife, PE", "Recife/PE" and "Recife - PE" all mean the city of Recife. */
function splitCity(raw: string): { city?: string; state?: string } {
  const match = new RegExp(`^(.*?)[\\s,/()-]+(${UF})\\)?$`, "i").exec(raw.trim());
  const city = (match?.[1] ?? raw).trim();
  const state = match?.[2]?.toUpperCase();
  const valid = /^\p{L}[\p{L}\s'.-]{1,40}$/u.test(city) && !/não informada/i.test(city);
  return { ...(valid ? { city } : {}), ...(state ? { state } : {}) };
}

/**
 * Reads the message the site writes for the lead when the triage (ChatWidget)
 * or the simulator (Calculator) opens WhatsApp, so the bot carries on from
 * there instead of asking everything again. Keep in step with the text built
 * in those two components. The bill is read by the regular amount parser.
 */
export function parseSiteSummary(message: string): SiteSummary | null {
  const intro = /^\s*Olá! Sou (.{1,60}?), de (.{1,60}?)\. (Falei com o PYX no site: |Meu WhatsApp é )/iu.exec(message);
  if (!intro) return null;
  const summary: SiteSummary = splitCity(intro[2]);
  const name = intro[1].trim();
  if (/^\p{L}[\p{L}\s'.-]*$/u.test(name) && !/^lead do site$/i.test(name)) summary.name = name;

  const profile = /Falei com o PYX no site: ([^,]+),/i.exec(message)?.[1];
  if (profile && /^empresa/i.test(profile)) summary.customerType = "CNPJ";
  else if (profile && /^casa/i.test(profile)) summary.customerType = "CPF";

  const distributor = Object.keys(UF_BY_DISTRIBUTOR).find((item) =>
    message.includes(`Distribuidora: ${item}.`),
  );
  if (distributor) {
    summary.distributor = distributor;
    summary.state = UF_BY_DISTRIBUTOR[distributor];
  }
  return summary;
}
