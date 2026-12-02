import { useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import {
  getListDistribuidorasQueryKey,
  useExcluirUnidade,
  useListDistribuidoras,
  type ClienteDetalhe,
  type UnidadeConsumidora,
} from "@workspace/api-client-react";
import { Botao, Cartao, Confirmacao, Etiqueta } from "../../componentes";
import { pode } from "../../lib/permissoes";
import { DICA_SOMENTE_LEITURA } from "../../lib/somenteLeitura";
import { useSessao } from "../../sessao/Sessao";
import { localDaUnidade, nomeDaDistribuidora, rotuloDeUnidades } from "./apresentacao";
import { documentoParaExibir } from "./documento";
import { FormularioDeUnidade } from "./FormularioDeUnidade";
import { useAposGravarCliente } from "./useAposGravarCliente";

function LinhaDaUnidade({
  unidade,
  distribuidora,
  podeGravar,
  somenteLeitura,
  aoEditar,
  aoExcluir,
}: {
  unidade: UnidadeConsumidora;
  distribuidora: string;
  podeGravar: boolean;
  somenteLeitura: boolean;
  aoEditar: () => void;
  aoExcluir: () => void;
}) {
  const { perfil } = useSessao();
  const dica = somenteLeitura ? DICA_SOMENTE_LEITURA : undefined;
  const classe = [unidade.classe, unidade.subgrupo].filter(Boolean).join(" · ");
  const titular = [
    unidade.titularNome,
    unidade.titularDocumento ? documentoParaExibir(unidade.titularDocumento, { onde: "ficha", perfil }) : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <li className="cli-unidade">
      <div className="cli-unidade-topo">
        <h3 className="cli-unidade-titulo">Unidade {unidade.numero}</h3>
        {unidade.situacao === "inativo" && <Etiqueta tom="neutro">Inativa</Etiqueta>}
      </div>
      <p className="cli-unidade-linha">
        {distribuidora} · {localDaUnidade(unidade)}
      </p>
      {unidade.endereco && (
        <p className="cli-unidade-linha" data-suave="">
          {unidade.endereco}
        </p>
      )}
      {classe && (
        <p className="cli-unidade-linha" data-suave="">
          Classe: {classe}
        </p>
      )}
      {titular && (
        <p className="cli-unidade-linha" data-suave="">
          Titular: {titular}
        </p>
      )}
      {podeGravar && (
        <div className="cli-unidade-acoes">
          <Botao
            variante="secundario"
            icone={<Pencil size={16} aria-hidden="true" />}
            onClick={aoEditar}
            disabled={somenteLeitura}
            title={dica}
            aria-label={`Editar a unidade ${unidade.numero}`}
          >
            Editar
          </Botao>
          <Botao
            variante="secundario"
            icone={<Trash2 size={16} aria-hidden="true" />}
            onClick={aoExcluir}
            disabled={somenteLeitura}
            title={dica}
            aria-label={`Excluir a unidade ${unidade.numero}`}
          >
            Excluir
          </Botao>
        </div>
      )}
    </li>
  );
}

/**
 * As unidades consumidoras do cliente. O administrador cadastra, edita e exclui; o vendedor só
 * consulta (sem botão de gravar). Excluir pede uma confirmação simples; se o servidor recusar, a
 * mensagem aparece dentro dela e ela continua aberta.
 */
export function Unidades({ cliente }: { cliente: ClienteDetalhe }) {
  const { perfil, somenteLeitura } = useSessao();
  const podeGravar = pode(perfil, "cliente.gravar");
  const distribuidoras = useListDistribuidoras(undefined, { query: { queryKey: getListDistribuidorasQueryKey() } });
  const excluir = useExcluirUnidade();
  const { aposGravar } = useAposGravarCliente();

  const [nova, setNova] = useState(false);
  const [emEdicao, setEmEdicao] = useState<UnidadeConsumidora | null>(null);
  const [formularioAberto, setFormularioAberto] = useState(false);
  const [paraExcluir, setParaExcluir] = useState<UnidadeConsumidora | null>(null);
  const [confirmacaoAberta, setConfirmacaoAberta] = useState(false);

  const abrirFormulario = (unidade: UnidadeConsumidora | null) => {
    setNova(unidade === null);
    setEmEdicao(unidade);
    setFormularioAberto(true);
  };
  const abrirExclusao = (unidade: UnidadeConsumidora) => {
    setParaExcluir(unidade);
    setConfirmacaoAberta(true);
  };

  const unidades = cliente.unidades;
  return (
    <Cartao
      titulo={`Unidades consumidoras (${unidades.length})`}
      acoes={
        podeGravar && (
          <Botao
            variante="secundario"
            icone={<Plus size={16} aria-hidden="true" />}
            onClick={() => abrirFormulario(null)}
            disabled={somenteLeitura}
            title={somenteLeitura ? DICA_SOMENTE_LEITURA : undefined}
          >
            Adicionar
          </Botao>
        )
      }
    >
      {unidades.length === 0 ? (
        <p className="cli-nota">
          {rotuloDeUnidades(0)} cadastrada.
          {podeGravar ? " Cadastre a primeira para acompanhar a distribuidora e a conta de energia." : ""}
        </p>
      ) : (
        <ul className="cli-unidades" aria-label="Unidades consumidoras">
          {unidades.map((u) => (
            <LinhaDaUnidade
              key={u.id}
              unidade={u}
              distribuidora={nomeDaDistribuidora(u.distribuidoraId, distribuidoras.data)}
              podeGravar={podeGravar}
              somenteLeitura={somenteLeitura}
              aoEditar={() => abrirFormulario(u)}
              aoExcluir={() => abrirExclusao(u)}
            />
          ))}
        </ul>
      )}
      {podeGravar && (nova || emEdicao) && (
        <FormularioDeUnidade
          key={emEdicao?.id ?? "nova"}
          clienteId={cliente.id}
          unidade={emEdicao ?? undefined}
          aberta={formularioAberto}
          aoFechar={() => setFormularioAberto(false)}
        />
      )}
      {podeGravar && paraExcluir && (
        <Confirmacao
          aberta={confirmacaoAberta}
          aoFechar={() => setConfirmacaoAberta(false)}
          titulo="Excluir esta unidade?"
          texto={`A unidade ${paraExcluir.numero} (${localDaUnidade(paraExcluir)}) sai do cadastro de ${cliente.nome}. Não dá para desfazer.`}
          rotuloConfirmar="Excluir unidade"
          perigo
          aoConfirmar={async () => {
            try {
              await excluir.mutateAsync({ id: paraExcluir.id });
            } catch (erro) {
              // Já não existe (outra pessoa a excluiu): a ficha se atualiza e a mensagem aparece.
              await aposGravar(cliente.id);
              throw erro;
            }
            await aposGravar(cliente.id);
          }}
        />
      )}
    </Cartao>
  );
}
