import { useState } from "react";
import { Pencil, Plus } from "lucide-react";
import { getListDistribuidorasQueryKey, useListDistribuidoras, type Distribuidora } from "@workspace/api-client-react";
import { Aviso, Botao, CampoSelecao, Carregando, ErroDeTela, EstadoVazio, useTelaGrande } from "../../componentes";
import type { Uf } from "../../lib/ufs";
import { codigoDoErro } from "../../lib/erros";
import { filtrarPorUf, mensagemDoCatalogoRecusado, NOTA_SEM_EMPRESA, opcoesDeUf } from "./distribuidoras";
import { FolhaDeDistribuidora } from "./FolhaDeDistribuidora";

function BotaoDeEditar({ d, aoClicar }: { d: Distribuidora; aoClicar: () => void }) {
  return (
    <Botao variante="secundario" icone={<Pencil size={16} aria-hidden="true" />} aria-label={`Corrigir ${d.nome}`} onClick={aoClicar}>
      Corrigir
    </Botao>
  );
}

function Lista({ lista, aoEditar }: { lista: Distribuidora[]; aoEditar: (d: Distribuidora) => void }) {
  const grande = useTelaGrande();
  if (grande) {
    return (
      <div className="adm-tabela-caixa">
        <table className="adm-tabela">
          <caption className="app-so-leitor">Distribuidoras</caption>
          <thead>
            <tr>
              <th scope="col">Distribuidora</th>
              <th scope="col">Estado</th>
              <th scope="col">
                <span className="app-so-leitor">Ações</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {lista.map((d) => (
              <tr key={d.id}>
                <td>
                  <span className="adm-tabela-nome">{d.nome}</span>
                </td>
                <td>{d.uf}</td>
                <td data-acoes="">
                  <BotaoDeEditar d={d} aoClicar={() => aoEditar(d)} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  return (
    <ul className="adm-lista" aria-label="Distribuidoras">
      {lista.map((d) => (
        <li key={d.id}>
          <div className="adm-item plat-linha">
            <div>
              <h3 className="adm-item-nome">{d.nome}</h3>
              <p className="adm-item-linha">{d.uf}</p>
            </div>
            <BotaoDeEditar d={d} aoClicar={() => aoEditar(d)} />
          </div>
        </li>
      ))}
    </ul>
  );
}

interface Props {
  /** Sem empresa ativa (modo só a plataforma): o catálogo não está disponível. */
  semEmpresa: boolean;
  /** Filtro de estado (vem da URL). */
  uf: Uf | "";
  aoMudarUf: (uf: string) => void;
}

/** Incluir e corrigir nome e estado, listado por estado. */
function Catalogo({ uf, aoMudarUf }: Omit<Props, "semEmpresa">) {
  // Uma consulta só, sem filtro: o filtro e as contagens por estado são feitos aqui (o catálogo é pequeno).
  const consulta = useListDistribuidoras(undefined, { query: { queryKey: getListDistribuidorasQueryKey() } });
  const [aberta, setAberta] = useState(false);
  // Enquanto a folha fecha (animação), ela ainda mostra a última distribuidora.
  const [editando, setEditando] = useState<Distribuidora | null>(null);

  const todas = consulta.data ?? [];
  const visiveis = filtrarPorUf(todas, uf);
  const abrir = (d: Distribuidora | null) => {
    setEditando(d);
    setAberta(true);
  };

  return (
    <div className="adm-pilha">
      <Aviso tom="neutro" titulo="Catálogo compartilhado.">
        Todas as empresas usam esta mesma lista ao cadastrar unidades e usinas. Aqui só dá para incluir e corrigir; não existe exclusão.
      </Aviso>
      <div className="plat-barra-de-ferramentas">
        <div className="plat-filtro">
          <CampoSelecao rotulo="Estado" value={uf} opcoes={opcoesDeUf(todas, uf)} onChange={(e) => aoMudarUf(e.target.value)} disabled={!consulta.data} />
        </div>
        <Botao icone={<Plus size={18} aria-hidden="true" />} onClick={() => abrir(null)}>
          Nova distribuidora
        </Botao>
      </div>
      <div>
        {consulta.isLoading ? (
          <Carregando rotulo="Carregando as distribuidoras…" />
        ) : consulta.isError && mensagemDoCatalogoRecusado(codigoDoErro(consulta.error)) ? (
          <Aviso tom="neutro" titulo="Catálogo indisponível para o seu perfil.">
            {mensagemDoCatalogoRecusado(codigoDoErro(consulta.error))}
          </Aviso>
        ) : consulta.isError ? (
          <ErroDeTela erro={consulta.error} tentarDeNovo={() => void consulta.refetch()} />
        ) : visiveis.length === 0 ? (
          <EstadoVazio
            titulo={uf ? `Nenhuma distribuidora em ${uf}` : "Nenhuma distribuidora ainda"}
            texto="Inclua a primeira para as empresas poderem escolher."
          />
        ) : (
          <Lista lista={visiveis} aoEditar={abrir} />
        )}
      </div>
      <FolhaDeDistribuidora aberta={aberta} aoFechar={() => setAberta(false)} distribuidora={editando} ufInicial={uf} />
    </div>
  );
}

/** O catálogo de distribuidoras, listado por estado. Sem empresa ativa, só uma nota (a rota é de empresa). */
export function Distribuidoras({ semEmpresa, ...resto }: Props) {
  if (semEmpresa) return <Aviso tom="neutro">{NOTA_SEM_EMPRESA}</Aviso>;
  return <Catalogo {...resto} />;
}
