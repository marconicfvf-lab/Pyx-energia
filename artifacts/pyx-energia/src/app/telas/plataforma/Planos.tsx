import { useState } from "react";
import { Pencil, Plus } from "lucide-react";
import {
  getListPlataformaEmpresasQueryKey,
  getListPlataformaPlanosQueryKey,
  useListPlataformaEmpresas,
  useListPlataformaPlanos,
  type Plano,
} from "@workspace/api-client-react";
import { Botao, Carregando, ErroDeTela, EstadoVazio, useTelaGrande } from "../../componentes";
import { FolhaDePlano } from "./FolhaDePlano";
import { empresasNoPlano, textoDoLimite } from "./planos";

function BotaoDeEditar({ plano, aoClicar }: { plano: Plano; aoClicar: () => void }) {
  return (
    <Botao variante="secundario" icone={<Pencil size={16} aria-hidden="true" />} aria-label={`Corrigir o plano ${plano.nome}`} onClick={aoClicar}>
      Corrigir
    </Botao>
  );
}

function Lista({ planos, empresas, aoEditar }: { planos: Plano[]; empresas: { plano: { id: number } }[] | undefined; aoEditar: (p: Plano) => void }) {
  const grande = useTelaGrande();
  const uso = (p: Plano) => (empresas ? String(empresasNoPlano(empresas, p.id)) : "—");

  if (grande) {
    return (
      <div className="adm-tabela-caixa">
        <table className="adm-tabela">
          <caption className="app-so-leitor">Planos</caption>
          <thead>
            <tr>
              <th scope="col">Plano</th>
              <th scope="col">Usuários</th>
              <th scope="col">Clientes</th>
              <th scope="col">Mensagens por mês</th>
              <th scope="col">Empresas</th>
              <th scope="col">
                <span className="app-so-leitor">Ações</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {planos.map((p) => (
              <tr key={p.id}>
                <td>
                  <span className="adm-tabela-nome">{p.nome}</span>
                </td>
                <td>{textoDoLimite(p.limiteUsuarios)}</td>
                <td>{textoDoLimite(p.limiteClientes)}</td>
                <td>{textoDoLimite(p.limiteMensagensMes)}</td>
                <td>{uso(p)}</td>
                <td data-acoes="">
                  <BotaoDeEditar plano={p} aoClicar={() => aoEditar(p)} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <ul className="adm-lista" aria-label="Planos">
      {planos.map((p) => (
        <li key={p.id}>
          <div className="adm-item">
            <div className="adm-item-topo">
              <h3 className="adm-item-nome">{p.nome}</h3>
              <span className="adm-item-linha">{empresas ? `${uso(p)} ${uso(p) === "1" ? "empresa" : "empresas"}` : ""}</span>
            </div>
            <dl className="plat-limites">
              <div>
                <dt>Usuários</dt>
                <dd>{textoDoLimite(p.limiteUsuarios)}</dd>
              </div>
              <div>
                <dt>Clientes</dt>
                <dd>{textoDoLimite(p.limiteClientes)}</dd>
              </div>
              <div>
                <dt>Mensagens por mês</dt>
                <dd>{textoDoLimite(p.limiteMensagensMes)}</dd>
              </div>
            </dl>
            <div className="adm-acoes">
              <BotaoDeEditar plano={p} aoClicar={() => aoEditar(p)} />
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Planos: nome e limites (vazio = sem limite). */
export function Planos() {
  const planos = useListPlataformaPlanos({ query: { queryKey: getListPlataformaPlanosQueryKey() } });
  // Só para contar as empresas de cada plano; sem ela a lista aparece do mesmo jeito.
  const empresas = useListPlataformaEmpresas({ query: { queryKey: getListPlataformaEmpresasQueryKey() } });
  const [aberta, setAberta] = useState(false);
  // Enquanto a folha fecha (animação), ela ainda mostra o último plano.
  const [editando, setEditando] = useState<Plano | null>(null);

  const lista = planos.data ?? [];
  const abrir = (plano: Plano | null) => {
    setEditando(plano);
    setAberta(true);
  };

  return (
    <div className="adm-pilha">
      <div className="plat-barra-de-ferramentas">
        <p className="adm-nota">Campo de limite vazio quer dizer sem limite. Os limites valem para todas as empresas do plano.</p>
        <Botao icone={<Plus size={18} aria-hidden="true" />} onClick={() => abrir(null)}>
          Novo plano
        </Botao>
      </div>
      <div>
        {planos.isLoading ? (
          <Carregando rotulo="Carregando os planos…" />
        ) : planos.isError ? (
          <ErroDeTela erro={planos.error} tentarDeNovo={() => void planos.refetch()} />
        ) : lista.length === 0 ? (
          <EstadoVazio titulo="Nenhum plano ainda" texto="Crie um plano para poder criar empresas." />
        ) : (
          <Lista planos={lista} empresas={empresas.data} aoEditar={abrir} />
        )}
      </div>
      <FolhaDePlano
        aberta={aberta}
        aoFechar={() => setAberta(false)}
        plano={editando}
        empresasNoPlano={editando && empresas.data ? empresasNoPlano(empresas.data, editando.id) : 0}
      />
    </div>
  );
}
