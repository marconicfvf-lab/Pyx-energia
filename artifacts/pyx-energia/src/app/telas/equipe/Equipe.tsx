import { useState } from "react";
import { UserPlus } from "lucide-react";
import {
  getListConvitesQueryKey,
  getListMembrosQueryKey,
  useListConvites,
  useListMembros,
  useRevokeConvite,
  useUpdateMembro,
  type Convite,
  type Membro,
  type Perfil,
} from "@workspace/api-client-react";
import { Botao, BotaoFlutuante, Cartao, Carregando, Confirmacao, ErroDeTela, Pagina, useTelaGrande } from "../../componentes";
import { codigoDoErro, mensagemDoErro } from "../../lib/erros";
import { ROTULO_DO_PERFIL } from "../../lib/permissoes";
import { DICA_SOMENTE_LEITURA } from "../../lib/somenteLeitura";
import { useEnvioUnico } from "../../lib/useEnvioUnico";
import { useSessao } from "../../sessao/Sessao";
import { Convites } from "./Convites";
import {
  acoesDoMembro,
  mensagemDaRecusaDoMembro,
  nomeDoMembro,
  recusaComMensagem,
  textoDeDesativar,
  textoDeMudarPerfil,
  textoDeReativar,
  textoDeRevogar,
} from "./equipe";
import { FolhaDeConvite } from "./FolhaDeConvite";
import { Membros } from "./Membros";
import { useAposGravarEquipe } from "./useAposGravarEquipe";
import "../administracao.css";

type Pedido =
  | { tipo: "perfil"; membro: Membro; para: Perfil }
  | { tipo: "situacao"; membro: Membro }
  | { tipo: "revogar"; convite: Convite };

/** Membros e convites da empresa (só administrador). */
export default function Equipe({ titulo }: { titulo: string }) {
  const { somenteLeitura, usuario } = useSessao();
  const grande = useTelaGrande();
  const membros = useListMembros({ query: { queryKey: getListMembrosQueryKey() } });
  const convites = useListConvites({ query: { queryKey: getListConvitesQueryKey() } });
  const atualizar = useUpdateMembro();
  const revogar = useRevokeConvite();
  const { aposMembro, aposConvite } = useAposGravarEquipe();
  const [conviteAberto, setConviteAberto] = useState(false);
  const [pedido, setPedido] = useState<Pedido | null>(null);
  // Enquanto a confirmação fecha (animação), ela ainda mostra o último pedido.
  const [ultimo, setUltimo] = useState<Pedido | null>(null);
  const pedir = (p: Pedido) => {
    setUltimo(p);
    setPedido(p);
  };

  const mudarMembro = useEnvioUnico(async (id: number, mudanca: { perfil?: Perfil; ativo?: boolean }) => {
    try {
      await atualizar.mutateAsync({ id, data: mudanca });
    } catch (e) {
      throw recusaComMensagem(mensagemDaRecusaDoMembro(codigoDoErro(e), mensagemDoErro(e)), codigoDoErro(e));
    }
    await aposMembro();
  });
  const revogarConvite = useEnvioUnico(async (id: number) => {
    await revogar.mutateAsync({ id });
    await aposConvite();
  });

  const lista = membros.data ?? [];
  const pendentes = convites.data ?? [];
  const subtitulo = membros.data
    ? `${lista.filter((m) => m.ativo).length} ativos${pendentes.length > 0 ? ` · ${pendentes.length} convite${pendentes.length === 1 ? "" : "s"} pendente${pendentes.length === 1 ? "" : "s"}` : ""}`
    : undefined;

  const convidar = grande && (
    <Botao
      icone={<UserPlus size={18} aria-hidden="true" />}
      onClick={() => setConviteAberto(true)}
      disabled={somenteLeitura}
      title={somenteLeitura ? DICA_SOMENTE_LEITURA : undefined}
    >
      Convidar pessoa
    </Botao>
  );

  let confirmacao = null;
  if (ultimo?.tipo === "perfil") {
    const { membro, para } = ultimo;
    const nome = nomeDoMembro(membro);
    confirmacao = (
      <Confirmacao
        aberta={pedido === ultimo}
        aoFechar={() => setPedido(null)}
        titulo={`Mudar o perfil de ${nome}?`}
        texto={textoDeMudarPerfil({ nome, de: membro.perfil, para, ehVoce: acoesDoMembro(membro, usuario.email).ehVoce })}
        rotuloConfirmar={`Passar para ${ROTULO_DO_PERFIL[para]}`}
        aoConfirmar={() => mudarMembro.enviar(membro.id, { perfil: para })}
      />
    );
  } else if (ultimo?.tipo === "situacao") {
    const { membro } = ultimo;
    const nome = nomeDoMembro(membro);
    const desativar = membro.ativo;
    confirmacao = (
      <Confirmacao
        aberta={pedido === ultimo}
        aoFechar={() => setPedido(null)}
        titulo={desativar ? `Desativar ${nome}?` : `Reativar ${nome}?`}
        texto={desativar ? textoDeDesativar({ nome, ehVoce: acoesDoMembro(membro, usuario.email).ehVoce }) : textoDeReativar({ nome })}
        rotuloConfirmar={desativar ? "Desativar" : "Reativar"}
        perigo={desativar}
        aoConfirmar={() => mudarMembro.enviar(membro.id, { ativo: !desativar })}
      />
    );
  } else if (ultimo?.tipo === "revogar") {
    const { convite } = ultimo;
    confirmacao = (
      <Confirmacao
        aberta={pedido === ultimo}
        aoFechar={() => setPedido(null)}
        titulo="Revogar este convite?"
        texto={textoDeRevogar({ email: convite.email })}
        rotuloConfirmar="Revogar convite"
        perigo
        aoConfirmar={() => revogarConvite.enviar(convite.id)}
      />
    );
  }

  return (
    <Pagina titulo={titulo} subtitulo={subtitulo} acoes={convidar || undefined}>
      <div className="adm-pilha">
        <Cartao titulo="Membros">
          {membros.isLoading ? (
            <Carregando rotulo="Carregando a equipe…" />
          ) : membros.isError ? (
            <ErroDeTela erro={membros.error} tentarDeNovo={() => void membros.refetch()} />
          ) : (
            <Membros
              membros={lista}
              meuEmail={usuario.email}
              somenteLeitura={somenteLeitura}
              aoMudarPerfil={(membro, para) => {
                if (para !== membro.perfil) pedir({ tipo: "perfil", membro, para });
              }}
              aoMudarSituacao={(membro) => pedir({ tipo: "situacao", membro })}
            />
          )}
        </Cartao>
        <Cartao titulo="Convites pendentes">
          {convites.isLoading ? (
            <Carregando rotulo="Carregando convites…" />
          ) : convites.isError ? (
            <ErroDeTela erro={convites.error} tentarDeNovo={() => void convites.refetch()} />
          ) : (
            <Convites convites={pendentes} somenteLeitura={somenteLeitura} aoRevogar={(convite) => pedir({ tipo: "revogar", convite })} />
          )}
        </Cartao>
      </div>
      <FolhaDeConvite aberta={conviteAberto} aoFechar={() => setConviteAberto(false)} />
      {confirmacao}
      {!grande && (
        <BotaoFlutuante
          rotulo="Convidar"
          aoClicar={() => setConviteAberto(true)}
          desabilitado={somenteLeitura}
          dica={DICA_SOMENTE_LEITURA}
          icone={<UserPlus size={20} aria-hidden="true" />}
        />
      )}
    </Pagina>
  );
}
