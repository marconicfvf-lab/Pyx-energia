import type { Convite } from "@workspace/api-client-react";
import { Botao, EstadoVazio, useTelaGrande } from "../../componentes";
import { data } from "../../lib/formato";
import { ROTULO_DO_PERFIL } from "../../lib/permissoes";
import { DICA_SOMENTE_LEITURA } from "../../lib/somenteLeitura";

interface ConvitesProps {
  convites: Convite[];
  somenteLeitura: boolean;
  aoRevogar: (convite: Convite) => void;
}

function BotaoRevogar({ convite, somenteLeitura, aoRevogar }: { convite: Convite; somenteLeitura: boolean; aoRevogar: () => void }) {
  return (
    <Botao
      variante="secundario"
      onClick={aoRevogar}
      disabled={somenteLeitura}
      title={somenteLeitura ? DICA_SOMENTE_LEITURA : undefined}
      aria-label={`Revogar o convite para ${convite.email}`}
    >
      Revogar
    </Botao>
  );
}

/** Convites que ainda não foram aceitos nem passaram da validade. */
export function Convites({ convites, somenteLeitura, aoRevogar }: ConvitesProps) {
  const grande = useTelaGrande();
  if (convites.length === 0) {
    return <EstadoVazio titulo="Nenhum convite pendente" texto="Os convites que você mandar e ninguém aceitou ainda aparecem aqui." />;
  }
  if (grande) {
    return (
      <div className="adm-tabela-caixa">
        <table className="adm-tabela">
          <caption className="app-so-leitor">Convites pendentes</caption>
          <thead>
            <tr>
              <th scope="col">E-mail</th>
              <th scope="col">Perfil</th>
              <th scope="col">Enviado em</th>
              <th scope="col">Vale até</th>
              <th scope="col">
                <span className="app-so-leitor">Ações</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {convites.map((c) => (
              <tr key={c.id}>
                <td className="adm-tabela-nome">{c.email}</td>
                <td>{ROTULO_DO_PERFIL[c.perfil]}</td>
                <td>{data(c.criadoEm)}</td>
                <td>{data(c.expiraEm)}</td>
                <td data-acoes="">
                  <BotaoRevogar convite={c} somenteLeitura={somenteLeitura} aoRevogar={() => aoRevogar(c)} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  return (
    <ul className="adm-lista" aria-label="Convites pendentes">
      {convites.map((c) => (
        <li key={c.id}>
          <div className="adm-item">
            <h3 className="adm-item-nome">{c.email}</h3>
            <p className="adm-item-linha">
              {ROTULO_DO_PERFIL[c.perfil]} · enviado em {data(c.criadoEm)} · vale até {data(c.expiraEm)}
            </p>
            <div className="adm-acoes">
              <BotaoRevogar convite={c} somenteLeitura={somenteLeitura} aoRevogar={() => aoRevogar(c)} />
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}
