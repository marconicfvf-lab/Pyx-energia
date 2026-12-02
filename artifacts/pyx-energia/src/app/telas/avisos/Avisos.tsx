import { useState } from "react";
import { BellOff } from "lucide-react";
import { getListAvisosQueryKey, useResolverAviso, type Aviso } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { BotaoLink, Botao, Carregando, ErroDeTela, EstadoVazio, Pagina } from "../../componentes";
import { mensagemDoErro } from "../../lib/erros";
import { dataHora, haQuantoTempo } from "../../lib/formato";
import { DICA_SOMENTE_LEITURA } from "../../lib/somenteLeitura";
import { useEnvioUnico } from "../../lib/useEnvioUnico";
import { useSessao } from "../../sessao/Sessao";
import { caminhoDoLeadDoAviso, fraseDoAviso } from "./avisos";
import { useAvisosAbertosConsulta } from "./useAvisosAbertos";
import "../administracao.css";

function AvisoNaLista({ aviso }: { aviso: Aviso }) {
  const { somenteLeitura } = useSessao();
  const consultas = useQueryClient();
  const resolver = useResolverAviso();
  const [erro, setErro] = useState<string | null>(null);
  const caminho = caminhoDoLeadDoAviso(aviso);

  // Depois de resolver, a lista e o selo do menu (mesma consulta) se atualizam juntos.
  const { enviar, ocupado } = useEnvioUnico(async () => {
    await resolver.mutateAsync({ id: aviso.id });
    await consultas.invalidateQueries({ queryKey: getListAvisosQueryKey() });
  });

  async function marcar() {
    setErro(null);
    try {
      await enviar();
    } catch (e) {
      setErro(mensagemDoErro(e));
    }
  }

  return (
    <li>
      <div className="adm-item">
        <p className="adm-item-nome">{fraseDoAviso(aviso)}</p>
        <p className="adm-item-linha" title={dataHora(aviso.criadoEm)}>
          {haQuantoTempo(aviso.criadoEm)} · {dataHora(aviso.criadoEm)}
        </p>
        {erro && (
          <p className="adm-aviso" data-tom="vermelho" role="alert">
            {erro}
          </p>
        )}
        <div className="adm-acoes">
          {caminho && (
            <BotaoLink para={caminho} variante="secundario">
              Abrir o lead
            </BotaoLink>
          )}
          <Botao onClick={() => void marcar()} ocupado={ocupado} disabled={somenteLeitura} title={somenteLeitura ? DICA_SOMENTE_LEITURA : undefined}>
            Marcar como resolvido
          </Botao>
        </div>
      </div>
    </li>
  );
}

/** Avisos abertos para o administrador, hoje só o de contato repetido ("já é o lead X"). */
export default function Avisos({ titulo }: { titulo: string }) {
  const consulta = useAvisosAbertosConsulta();
  const avisos = consulta.data ?? [];
  const subtitulo = consulta.data ? (avisos.length === 0 ? "Nada em aberto" : `${avisos.length} em aberto`) : undefined;

  let conteudo;
  if (consulta.isLoading) conteudo = <Carregando rotulo="Carregando avisos…" />;
  else if (consulta.isError) conteudo = <ErroDeTela erro={consulta.error} tentarDeNovo={() => void consulta.refetch()} />;
  else if (avisos.length === 0) {
    conteudo = (
      <EstadoVazio
        icone={<BellOff size={28} />}
        titulo="Nenhum aviso aberto"
        texto="Quando um vendedor tentar cadastrar um contato que já está na carteira de outra pessoa, o aviso aparece aqui para você decidir."
      />
    );
  } else {
    conteudo = (
      <ul className="adm-lista" aria-label="Avisos abertos">
        {avisos.map((a) => (
          <AvisoNaLista key={a.id} aviso={a} />
        ))}
      </ul>
    );
  }
  return (
    <Pagina titulo={titulo} subtitulo={subtitulo}>
      <div className="adm-pilha avi-coluna">{conteudo}</div>
    </Pagina>
  );
}
