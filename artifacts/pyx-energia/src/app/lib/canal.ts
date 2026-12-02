// O app não tem como saber de antemão se a empresa tem número de WhatsApp: nenhum campo da sessão
// ou das listas diz isso. A única pista é a recusa 409 `canal_nao_configurado` ao enviar, ativar
// ou disparar. Este registro guarda, na memória da página e por empresa, que a recusa aconteceu,
// para as duas telas (conversas e campanhas) mostrarem o aviso e apagarem os botões de envio.
// Arquivo puro: testado com `node --test`.
import { codigoDoErro, statusDoErro } from "./erros.ts";

export const MENSAGEM_SEM_CANAL =
  "Esta empresa ainda não tem um número de WhatsApp configurado. Enviar e disparar mensagens fica indisponível até lá.";

/** A recusa de canal: 409 com o código `canal_nao_configurado`. */
export function ehCanalNaoConfigurado(erro: unknown): boolean {
  return statusDoErro(erro) === 409 && codigoDoErro(erro) === "canal_nao_configurado";
}

export interface RegistroDeCanal {
  marcarSemCanal(empresaId: number): void;
  limpar(empresaId: number): void;
  semCanal(empresaId: number): boolean;
  /** Chamado quando o conjunto muda; devolve a função que cancela. */
  assinar(aoMudar: () => void): () => void;
}

export function criarRegistroDeCanal(): RegistroDeCanal {
  const semCanal = new Set<number>();
  const ouvintes = new Set<() => void>();
  const avisar = () => ouvintes.forEach((ouvinte) => ouvinte());
  return {
    marcarSemCanal(empresaId) {
      if (semCanal.has(empresaId)) return;
      semCanal.add(empresaId);
      avisar();
    },
    limpar(empresaId) {
      if (semCanal.delete(empresaId)) avisar();
    },
    semCanal: (empresaId) => semCanal.has(empresaId),
    assinar(aoMudar) {
      ouvintes.add(aoMudar);
      return () => ouvintes.delete(aoMudar);
    },
  };
}
