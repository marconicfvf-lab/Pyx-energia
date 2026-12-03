import type { Membro, Perfil } from "@workspace/api-client-react";
import { Botao, CampoSelecao, Etiqueta, useTelaGrande } from "../../componentes";
import { data } from "../../lib/formato";
import { ROTULO_DO_PERFIL } from "../../lib/permissoes";
import { DICA_SOMENTE_LEITURA } from "../../lib/somenteLeitura";
import { acoesDoMembro, nomeDoMembro, PERFIS_DO_CONVITE } from "./equipe";

interface MembrosProps {
  membros: Membro[];
  meuEmail: string;
  somenteLeitura: boolean;
  aoMudarPerfil: (membro: Membro, para: Perfil) => void;
  aoMudarSituacao: (membro: Membro) => void;
}

const OPCOES = PERFIS_DO_CONVITE.map((p) => ({ valor: p.valor, rotulo: p.rotulo }));

function Etiquetas({ membro, ehVoce }: { membro: Membro; ehVoce: boolean }) {
  return (
    <div className="adm-etiquetas">
      {ehVoce && <Etiqueta tom="verde">Você</Etiqueta>}
      {!membro.ativo && <Etiqueta tom="ambar">Inativo</Etiqueta>}
    </div>
  );
}

function BotaoDeSituacao({ membro, acao, somenteLeitura, aoClicar }: { membro: Membro; acao: "desativar" | "reativar"; somenteLeitura: boolean; aoClicar: () => void }) {
  const nome = nomeDoMembro(membro);
  return (
    <Botao
      variante={acao === "desativar" ? "secundario" : "primario"}
      onClick={aoClicar}
      disabled={somenteLeitura}
      title={somenteLeitura ? DICA_SOMENTE_LEITURA : undefined}
      aria-label={`${acao === "desativar" ? "Desativar" : "Reativar"} ${nome}`}
    >
      {acao === "desativar" ? "Desativar" : "Reativar"}
    </Botao>
  );
}

/** Os membros da empresa: cartões no celular, tabela no computador. */
export function Membros({ membros, meuEmail, somenteLeitura, aoMudarPerfil, aoMudarSituacao }: MembrosProps) {
  const grande = useTelaGrande();

  if (grande) {
    return (
      <div className="adm-tabela-caixa">
        <table className="adm-tabela">
          <caption className="app-so-leitor">Membros da empresa</caption>
          <thead>
            <tr>
              <th scope="col">Nome</th>
              <th scope="col">E-mail</th>
              <th scope="col">Perfil</th>
              <th scope="col">Situação</th>
              <th scope="col">
                <span className="app-so-leitor">Ações</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {membros.map((m) => {
              const acoes = acoesDoMembro(m, meuEmail);
              const nome = nomeDoMembro(m);
              return (
                <tr key={m.id}>
                  <td>
                    <span className="adm-tabela-nome">{m.nome?.trim() || "—"}</span>
                    {acoes.ehVoce && (
                      <>
                        {" "}
                        <Etiqueta tom="verde">Você</Etiqueta>
                      </>
                    )}
                  </td>
                  <td className="adm-item-linha">{m.email}</td>
                  <td>
                    {acoes.podeMudarPerfil ? (
                      <select
                        className="app-controle"
                        aria-label={`Perfil de ${nome}`}
                        value={m.perfil}
                        disabled={somenteLeitura}
                        title={somenteLeitura ? DICA_SOMENTE_LEITURA : undefined}
                        onChange={(e) => aoMudarPerfil(m, e.target.value as Perfil)}
                      >
                        {OPCOES.map((o) => (
                          <option key={o.valor} value={o.valor}>
                            {o.rotulo}
                          </option>
                        ))}
                      </select>
                    ) : (
                      ROTULO_DO_PERFIL[m.perfil]
                    )}
                  </td>
                  <td>{m.ativo ? <Etiqueta tom="verde">Ativo</Etiqueta> : <Etiqueta tom="ambar">Inativo</Etiqueta>}</td>
                  <td data-acoes="">
                    <BotaoDeSituacao membro={m} acao={acoes.situacao} somenteLeitura={somenteLeitura} aoClicar={() => aoMudarSituacao(m)} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <ul className="adm-lista" aria-label="Membros da empresa">
      {membros.map((m) => {
        const acoes = acoesDoMembro(m, meuEmail);
        return (
          <li key={m.id}>
            <div className="adm-item">
              <div className="adm-item-topo">
                <div>
                  <h3 className="adm-item-nome">{nomeDoMembro(m)}</h3>
                  {m.nome?.trim() && <p className="adm-item-linha">{m.email}</p>}
                </div>
                <Etiquetas membro={m} ehVoce={acoes.ehVoce} />
              </div>
              <p className="adm-item-linha">
                {ROTULO_DO_PERFIL[m.perfil]} · na equipe desde {data(m.criadoEm)}
              </p>
              <div className="adm-acoes">
                {acoes.podeMudarPerfil && (
                  <CampoSelecao
                    rotulo="Perfil"
                    // O nome acessível começa pelo texto visível e diz de quem é (um seletor por membro).
                    aria-label={`Perfil de ${nomeDoMembro(m)}`}
                    value={m.perfil}
                    opcoes={OPCOES}
                    disabled={somenteLeitura}
                    title={somenteLeitura ? DICA_SOMENTE_LEITURA : undefined}
                    onChange={(e) => aoMudarPerfil(m, e.target.value as Perfil)}
                  />
                )}
                <BotaoDeSituacao membro={m} acao={acoes.situacao} somenteLeitura={somenteLeitura} aoClicar={() => aoMudarSituacao(m)} />
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
