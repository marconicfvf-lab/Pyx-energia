import { useState } from "react";
import { Pencil, Plus } from "lucide-react";
import {
  getListDistribuidorasQueryKey,
  useListDistribuidoras,
  type GeradorDetalhe,
  type Usina,
} from "@workspace/api-client-react";
import { Botao, Cartao, Etiqueta } from "../../componentes";
import { capacidadeKwp, energiaKwhMes } from "../../lib/formato";
import { DICA_SOMENTE_LEITURA } from "../../lib/somenteLeitura";
import { useSessao } from "../../sessao/Sessao";
import { nomeDaDistribuidora } from "../clientes/apresentacao";
import { razaoDaEnergiaLivre, rotuloDaBarra, rotuloDaModalidade, rotuloDeUsinas, situacaoDoCadastro } from "./apresentacao";
import { FormularioDeUsina } from "./FormularioDeUsina";
import { descricaoDoEfetivo } from "./margens";

function Dado({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <div className="ger-dado">
      <dt>{rotulo}</dt>
      <dd>{valor}</dd>
    </div>
  );
}

/** A barra simples de "energia livre de geração prevista": a fatia da geração que ainda está livre. */
function BarraDeEnergia({ livre, prevista }: { livre: number; prevista: number }) {
  const razao = razaoDaEnergiaLivre(livre, prevista);
  const texto = rotuloDaBarra(livre, prevista);
  return (
    <div className="ger-barra-bloco">
      <p className="ger-barra-titulo">Energia livre de geração prevista</p>
      <div className="ger-barra" role="img" aria-label={`Energia livre de geração prevista: ${texto}`}>
        <div className="ger-barra-cheia" style={{ width: `${razao * 100}%` }} />
      </div>
      <p className="ger-barra-texto">
        {energiaKwhMes(livre)} · {texto}
      </p>
    </div>
  );
}

function CartaoDaUsina({
  usina,
  gerador,
  distribuidora,
  somenteLeitura,
  aoEditar,
}: {
  usina: Usina;
  gerador: GeradorDetalhe;
  distribuidora: string;
  somenteLeitura: boolean;
  aoEditar: () => void;
}) {
  const situacao = situacaoDoCadastro(usina.situacao, "usina");
  return (
    <li className="ger-usina">
      <div className="ger-usina-topo">
        <h3 className="ger-usina-titulo">{usina.nome}</h3>
        <div className="ger-usina-etiquetas">
          <Etiqueta tom="neutro">{rotuloDaModalidade(usina.modalidade)}</Etiqueta>
          <Etiqueta tom={situacao.tom}>{situacao.rotulo}</Etiqueta>
        </div>
      </div>
      <p className="ger-usina-linha">
        {distribuidora} · {usina.uf}
      </p>
      <dl className="ger-dados ger-dados-usina">
        <Dado rotulo="Capacidade" valor={capacidadeKwp(usina.capacidadeKwp)} />
        <Dado rotulo="Geração prevista" valor={energiaKwhMes(usina.geracaoPrevistaKwhMes)} />
        <Dado rotulo="Margem máxima" valor={descricaoDoEfetivo(usina.margemMaxima, gerador.margemPadrao)} />
        <Dado rotulo="Piso de spread" valor={descricaoDoEfetivo(usina.pisoSpread, gerador.pisoSpreadPadrao)} />
      </dl>
      <BarraDeEnergia livre={usina.energiaLivreKwhMes} prevista={usina.geracaoPrevistaKwhMes} />
      <div className="ger-usina-acoes">
        <Botao
          variante="secundario"
          icone={<Pencil size={16} aria-hidden="true" />}
          onClick={aoEditar}
          disabled={somenteLeitura}
          title={somenteLeitura ? DICA_SOMENTE_LEITURA : undefined}
          aria-label={`Editar a usina ${usina.nome}`}
        >
          Editar
        </Botao>
      </div>
    </li>
  );
}

/**
 * As usinas do gerador. O administrador cadastra e edita; não há exclusão (para tirar uma usina de
 * uso, a situação passa a Inativa).
 */
export function Usinas({ gerador }: { gerador: GeradorDetalhe }) {
  const { somenteLeitura } = useSessao();
  const distribuidoras = useListDistribuidoras(undefined, { query: { queryKey: getListDistribuidorasQueryKey() } });
  const [nova, setNova] = useState(false);
  const [emEdicao, setEmEdicao] = useState<Usina | null>(null);
  const [aberta, setAberta] = useState(false);

  const abrir = (usina: Usina | null) => {
    setNova(usina === null);
    setEmEdicao(usina);
    setAberta(true);
  };

  const usinas = gerador.usinas;
  return (
    <Cartao
      titulo={`Usinas (${usinas.length})`}
      acoes={
        <Botao
          variante="secundario"
          icone={<Plus size={16} aria-hidden="true" />}
          onClick={() => abrir(null)}
          disabled={somenteLeitura}
          title={somenteLeitura ? DICA_SOMENTE_LEITURA : undefined}
        >
          Adicionar
        </Botao>
      }
    >
      {usinas.length === 0 ? (
        <p className="ger-nota">{rotuloDeUsinas(0)} cadastrada. Cadastre a primeira para ela entrar nas propostas.</p>
      ) : (
        <ul className="ger-usinas" aria-label="Usinas do gerador">
          {usinas.map((u) => (
            <CartaoDaUsina
              key={u.id}
              usina={u}
              gerador={gerador}
              distribuidora={nomeDaDistribuidora(u.distribuidoraId, distribuidoras.data)}
              somenteLeitura={somenteLeitura}
              aoEditar={() => abrir(u)}
            />
          ))}
        </ul>
      )}
      {(nova || emEdicao) && (
        <FormularioDeUsina
          key={emEdicao?.id ?? "nova"}
          gerador={gerador}
          usina={emEdicao ?? undefined}
          aberta={aberta}
          aoFechar={() => setAberta(false)}
        />
      )}
    </Cartao>
  );
}
