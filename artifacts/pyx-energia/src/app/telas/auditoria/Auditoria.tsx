import { useMemo, useState } from "react";
import { ScrollText } from "lucide-react";
import {
  getListAuditoriaQueryKey,
  getListMembrosQueryKey,
  useListAuditoria,
  useListMembros,
  type EntradaDeAuditoria,
} from "@workspace/api-client-react";
import { Botao, Carregando, ErroDeTela, EstadoVazio, Pagina, useTelaGrande } from "../../componentes";
import { dataHora } from "../../lib/formato";
import { LIMITE_DA_PAGINA, cursoresAposMudarLayout, opcoesDaConsultaDaPagina, proximoCursor, quemFez } from "./auditoria";
import { descreverAuditoria, type OpcoesDaDescricao } from "./descricao";
import "../administracao.css";
import "./auditoria.css";

function Linhas({ entradas, opcoes, grande }: { entradas: EntradaDeAuditoria[]; opcoes: OpcoesDaDescricao; grande: boolean }) {
  return (
    <>
      {entradas.map((e) =>
        grande ? (
          <tr key={e.id}>
            <td className="aud-quando">{dataHora(e.quando)}</td>
            <td className="aud-quem">{quemFez(e)}</td>
            <td>{descreverAuditoria(e, opcoes)}</td>
          </tr>
        ) : (
          <li key={e.id} className="aud-item">
            <p className="aud-frase">{descreverAuditoria(e, opcoes)}</p>
            <p className="adm-item-linha">
              {quemFez(e)} · {dataHora(e.quando)}
            </p>
          </li>
        ),
      )}
    </>
  );
}

interface LoteProps {
  /** Só as entradas mais antigas que esta (o `antesDe` da API); sem ele, a página mais recente. */
  antesDe?: number;
  ultimo: boolean;
  opcoes: OpcoesDaDescricao;
  grande: boolean;
  aoCarregarMais: (cursor: number) => void;
}

/** Uma página da auditoria: cada lote consulta a sua página; o botão fica no último. */
function Lote({ antesDe, ultimo, opcoes, grande, aoCarregarMais }: LoteProps) {
  const parametros = { limite: LIMITE_DA_PAGINA, ...(antesDe !== undefined ? { antesDe } : {}) };
  // Como e por que cada página se recarrega (ou não): `opcoesDaConsultaDaPagina`.
  const consulta = useListAuditoria(parametros, {
    query: { queryKey: getListAuditoriaQueryKey(parametros), ...opcoesDaConsultaDaPagina(antesDe) },
  });

  if (consulta.isLoading) {
    return grande ? (
      <tr>
        <td colSpan={3}>
          <Carregando rotulo="Carregando…" />
        </td>
      </tr>
    ) : (
      <li>
        <Carregando rotulo="Carregando…" />
      </li>
    );
  }
  if (consulta.isError) {
    const erro = <ErroDeTela erro={consulta.error} tentarDeNovo={() => void consulta.refetch()} />;
    return grande ? (
      <tr>
        <td colSpan={3}>{erro}</td>
      </tr>
    ) : (
      <li>{erro}</li>
    );
  }
  const entradas = consulta.data ?? [];
  const cursor = proximoCursor(entradas, LIMITE_DA_PAGINA);
  const vazia = entradas.length === 0 && antesDe === undefined;
  const rodape = ultimo && !vazia && (
    <div className="aud-rodape">
      {cursor !== null ? (
        <Botao variante="secundario" onClick={() => aoCarregarMais(cursor)}>
          Carregar mais
        </Botao>
      ) : (
        <p className="adm-nota">Este é o começo do histórico.</p>
      )}
    </div>
  );
  return (
    <>
      {vazia && ultimo ? (
        grande ? (
          <tr>
            <td colSpan={3}>
              <EstadoVazio icone={<ScrollText size={28} />} titulo="Nada registrado ainda" texto="As ações da equipe vão aparecendo aqui." />
            </td>
          </tr>
        ) : (
          <li>
            <EstadoVazio icone={<ScrollText size={28} />} titulo="Nada registrado ainda" texto="As ações da equipe vão aparecendo aqui." />
          </li>
        )
      ) : (
        <Linhas entradas={entradas} opcoes={opcoes} grande={grande} />
      )}
      {rodape &&
        (grande ? (
          <tr>
            <td colSpan={3}>{rodape}</td>
          </tr>
        ) : (
          <li>{rodape}</li>
        ))}
    </>
  );
}

/** O histórico de ações da empresa (só administrador), do mais novo para o mais antigo. */
export default function Auditoria({ titulo }: { titulo: string }) {
  const grande = useTelaGrande();
  // Os cursores das páginas já pedidas: [undefined] é a primeira (a mais recente).
  const [cursores, setCursores] = useState<(number | undefined)[]>([undefined]);
  // Trocar o layout remonta as páginas; ver `cursoresAposMudarLayout`. Ajuste durante a renderização.
  const [grandeAntes, setGrandeAntes] = useState(grande);
  if (grande !== grandeAntes) {
    setGrandeAntes(grande);
    setCursores(cursoresAposMudarLayout(grandeAntes, grande, cursores));
  }
  const membros = useListMembros({ query: { queryKey: getListMembrosQueryKey() } });
  const opcoes = useMemo<OpcoesDaDescricao>(() => {
    const nomes = new Map((membros.data ?? []).map((m) => [m.id, m.nome?.trim() || m.email]));
    return { nomeDoMembro: (id) => nomes.get(id) };
  }, [membros.data]);

  const lotes = cursores.map((c, i) => (
    <Lote
      key={c ?? "primeira"}
      antesDe={c}
      ultimo={i === cursores.length - 1}
      opcoes={opcoes}
      grande={grande}
      aoCarregarMais={(cursor) => setCursores((atual) => (atual.includes(cursor) ? atual : [...atual, cursor]))}
    />
  ));

  return (
    <Pagina titulo={titulo} subtitulo="O que cada pessoa fez, do mais recente para o mais antigo">
      <div className="adm-pilha aud-coluna">
        <p className="adm-nota">
          O histórico mostra quem fez cada coisa, mas não os valores de dados pessoais (telefone, documento, e-mail, endereço…): desses guarda só que foram alterados.
        </p>
        {grande ? (
          <div className="adm-tabela-caixa">
            <table className="adm-tabela aud-tabela">
              <caption className="app-so-leitor">Histórico de ações</caption>
              <thead>
                <tr>
                  <th scope="col">Quando</th>
                  <th scope="col">Quem</th>
                  <th scope="col">O que foi feito</th>
                </tr>
              </thead>
              <tbody>{lotes}</tbody>
            </table>
          </div>
        ) : (
          <ul className="adm-lista aud-lista" aria-label="Histórico de ações">
            {lotes}
          </ul>
        )}
      </div>
    </Pagina>
  );
}
