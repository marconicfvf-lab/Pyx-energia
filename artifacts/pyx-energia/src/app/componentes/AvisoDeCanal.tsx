import { MENSAGEM_SEM_CANAL } from "../lib/canal";
import { Aviso } from "./Aviso";

/** Empresa sem número de WhatsApp: o aviso do topo das telas de conversa e de campanha. */
export function AvisoDeCanal() {
  return <Aviso tom="ambar">{MENSAGEM_SEM_CANAL}</Aviso>;
}
