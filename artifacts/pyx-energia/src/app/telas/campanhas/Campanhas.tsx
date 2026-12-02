import { useState } from "react";
import { Megaphone } from "lucide-react";
import { useListCampaigns } from "@workspace/api-client-react";
import {
  Aviso,
  AvisoDeCanal,
  Botao,
  BotaoFlutuante,
  Carregando,
  ErroDeTela,
  EstadoVazio,
  Pagina,
} from "../../componentes";
import { DICA_SOMENTE_LEITURA } from "../../lib/somenteLeitura";
import { useCanal } from "../../lib/useCanal";
import { useSessao } from "../../sessao/Sessao";
import { CartaoDeCampanha } from "./CartaoDeCampanha";
import { ImportarContatos } from "./ImportarContatos";
import { NovaCampanha } from "./NovaCampanha";
import "./campanhas.css";

function subtitulo(total: number | undefined): string | undefined {
  if (total === undefined) return undefined;
  if (total === 0) return "Nenhuma campanha";
  return total === 1 ? "1 campanha" : `${total} campanhas`;
}

/** Campanhas de prospecção (só administrador; o shell já barra os demais perfis). */
export default function Campanhas({ titulo: _titulo }: { titulo: string }) {
  const { somenteLeitura } = useSessao();
  const canal = useCanal();
  const consulta = useListCampaigns();
  const [nova, setNova] = useState(false);
  const [criada, setCriada] = useState<string | null>(null);
  const [importando, setImportando] = useState<{ id: number; name: string } | null>(null);

  const campanhas = consulta.data;
  const dica = somenteLeitura ? DICA_SOMENTE_LEITURA : undefined;
  const abrirNova = () => {
    setCriada(null);
    setNova(true);
  };

  let corpo;
  if (consulta.isLoading) corpo = <Carregando rotulo="Carregando as campanhas…" />;
  else if (consulta.isError) corpo = <ErroDeTela erro={consulta.error} tentarDeNovo={() => void consulta.refetch()} />;
  else if (!campanhas || campanhas.length === 0) {
    corpo = (
      <EstadoVazio
        icone={<Megaphone size={26} />}
        titulo="Nenhuma campanha ainda"
        texto="Crie uma campanha com um modelo pronto, importe os contatos e dispare com calma: uma mensagem por vez, no ritmo do servidor."
        acao={
          <Botao onClick={abrirNova} disabled={somenteLeitura} title={dica}>
            Nova campanha
          </Botao>
        }
      />
    );
  } else {
    corpo = (
      <div className="camp-grade">
        {campanhas.map((c) => (
          <CartaoDeCampanha key={c.id} campanha={c} aoImportar={setImportando} />
        ))}
      </div>
    );
  }

  return (
    <Pagina
      titulo="Campanhas"
      subtitulo={subtitulo(campanhas?.length)}
      acoes={
        <span className="camp-acao-do-topo">
          <Botao onClick={abrirNova} disabled={somenteLeitura} title={dica}>
            Nova campanha
          </Botao>
        </span>
      }
    >
      {canal.semCanal && <AvisoDeCanal />}
      {criada && (
        <Aviso tom="verde" papel="status">
          Campanha "{criada}" criada. Importe os contatos e ative quando estiver pronta.
        </Aviso>
      )}
      {corpo}
      <BotaoFlutuante rotulo="Nova campanha" aoClicar={abrirNova} desabilitado={somenteLeitura} dica={dica} />
      <NovaCampanha aberta={nova} aoFechar={() => setNova(false)} aoCriar={setCriada} />
      <ImportarContatos campanha={importando} aoFechar={() => setImportando(null)} />
    </Pagina>
  );
}
