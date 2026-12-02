// Equipe: convite (formulário, link, mensagem de WhatsApp), regras do que a tela oferece para cada
// membro, os textos das confirmações e o destino de cada recusa do servidor. Arquivo puro (sem
// React): testado com `node --test`.
import type { Membro, Perfil } from "@workspace/api-client-react";
import { ROTULO_DO_PERFIL } from "../../lib/permissoes.ts";

export const PERFIS_DO_CONVITE: readonly { valor: Perfil; rotulo: string }[] = [
  { valor: "vendedor", rotulo: "Vendedor" },
  { valor: "administrador", rotulo: "Administrador" },
  { valor: "gerador", rotulo: "Gerador" },
  { valor: "cliente", rotulo: "Cliente" },
];

/** Perfis para os quais o app ainda não tem telas (a pessoa entra e vê só a tela "sem telas"). */
export const PERFIS_SEM_TELAS: readonly Perfil[] = ["gerador", "cliente"];

export interface CamposDoConvite {
  email: string;
  perfil: Perfil | "";
}

export type ErrosDoConvite = Partial<Record<keyof CamposDoConvite, string>>;

export const CAMPOS_VAZIOS_DO_CONVITE: CamposDoConvite = { email: "", perfil: "vendedor" };

/** O mesmo formato que o servidor confere. */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validarConvite(campos: CamposDoConvite): { erros: ErrosDoConvite; dados?: { email: string; perfil: Perfil } } {
  const erros: ErrosDoConvite = {};
  const email = campos.email.trim().toLowerCase();
  if (!EMAIL.test(email)) erros.email = "Informe um e-mail válido, como nome@empresa.com.br.";
  else if (email.length > 254) erros.email = "O e-mail pode ter até 254 caracteres.";
  if (campos.perfil === "") erros.perfil = "Escolha o perfil da pessoa.";
  if (Object.keys(erros).length > 0 || campos.perfil === "") return { erros };
  return { erros, dados: { email, perfil: campos.perfil } };
}

export type AlvoDoConvite = "email" | "perfil" | "geral";

export function alvoDaRecusaDoConvite(codigo: string | null): AlvoDoConvite {
  return codigo === "ja_e_membro" || codigo === "corpo_invalido" ? "email" : "geral";
}

export function mensagemDoConviteNoWhatsapp({ link, empresa }: { link: string; empresa: string }): string {
  return `Olá! Você foi convidado para entrar na equipe da ${empresa}. Crie o seu acesso por este link: ${link}`;
}

/** O endereço que abre o WhatsApp com a mensagem pronta (a pessoa escolhe para quem mandar). */
export function linkDoConviteNoWhatsapp(dados: { link: string; empresa: string }): string {
  return `https://wa.me/?text=${encodeURIComponent(mensagemDoConviteNoWhatsapp(dados))}`;
}

export interface AcoesDoMembro {
  ehVoce: boolean;
  /** O seletor de perfil só aparece para quem está ativo (reativar vem antes). */
  podeMudarPerfil: boolean;
  situacao: "desativar" | "reativar";
}

/**
 * O que a tela oferece para uma linha. Não esconde nada por ser o único administrador: a regra é
 * do servidor, que responde `ultimo_administrador`, e a tela mostra a recusa.
 */
export function acoesDoMembro(membro: Pick<Membro, "email" | "ativo">, meuEmail: string): AcoesDoMembro {
  return {
    ehVoce: membro.email.trim().toLowerCase() === meuEmail.trim().toLowerCase(),
    podeMudarPerfil: membro.ativo,
    situacao: membro.ativo ? "desativar" : "reativar",
  };
}

export function nomeDoMembro(membro: Pick<Membro, "nome" | "email">): string {
  return membro.nome?.trim() || membro.email;
}

export function textoDeMudarPerfil({ nome, de, para, ehVoce }: { nome: string; de: Perfil; para: Perfil; ehVoce: boolean }): string {
  const troca = `${nome} passa de ${ROTULO_DO_PERFIL[de]} para ${ROTULO_DO_PERFIL[para]}. O que a pessoa pode ver e fazer muda assim que ela abrir ou atualizar uma tela.`;
  if (ehVoce && de === "administrador" && para !== "administrador") {
    return `${troca} Como é você, as telas de administração (Equipe, Empresa, Avisos, Auditoria) somem para você e só outro administrador pode devolvê-las.`;
  }
  return troca;
}

/**
 * Confere com o servidor: quem sai deixa de entrar na hora (o vínculo ativo é lido a cada pedido); os leads
 * continuam no nome da pessoa (nada reatribui); os convites que ela criou e ninguém aceitou são revogados.
 */
export function textoDeDesativar({ nome, ehVoce }: { nome: string; ehVoce: boolean }): string {
  const leads = "Os leads dessa pessoa continuam com ela até você trocar o responsável. Os convites que ela mandou e ninguém aceitou ainda deixam de valer.";
  if (ehVoce) return `Você deixa de entrar nesta empresa e perde o acesso agora. ${leads}`;
  return `${nome} deixa de entrar nesta empresa. ${leads}`;
}

export function textoDeReativar({ nome }: { nome: string }): string {
  return `${nome} volta a entrar nesta empresa, com o perfil que tinha. Isso usa uma vaga de usuário do plano.`;
}

/** O convite é só do banco: o link que já saiu pode até abrir, mas a pessoa não entra na empresa. */
export function textoDeRevogar({ email }: { email: string }): string {
  return `O convite para ${email} deixa de valer: mesmo que a pessoa abra o link, não entra nesta empresa. Você pode convidar de novo quando quiser.`;
}

/** As recusas que o administrador mais vê, com o que fazer em seguida; as demais seguem como a API mandou. */
export function mensagemDaRecusaDoMembro(codigo: string | null, mensagemDaApi: string): string {
  if (codigo === "ultimo_administrador") {
    return "Esta é a única pessoa com perfil de administrador ativo. Torne outra pessoa administradora antes de mudar ou desativar este acesso.";
  }
  if (codigo === "limite_do_plano") {
    return "O plano da empresa não tem mais vaga para usuários. Desative outro membro ou revogue um convite pendente e tente de novo.";
  }
  return mensagemDaApi;
}

/** Um erro no formato da API (`data.erro` e `data.error`), para a confirmação mostrar o texto que a tela escolheu. */
export function recusaComMensagem(mensagem: string, codigo: string | null): Error & { data: { erro: string | null; error: string } } {
  return Object.assign(new Error(mensagem), { data: { erro: codigo, error: mensagem } });
}
