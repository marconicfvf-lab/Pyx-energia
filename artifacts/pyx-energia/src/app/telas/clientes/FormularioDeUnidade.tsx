import { useState, type FormEvent } from "react";
import {
  BrazilState,
  getListDistribuidorasQueryKey,
  useCreateUnidade,
  useListDistribuidoras,
  useUpdateUnidade,
  type UnidadeConsumidora,
} from "@workspace/api-client-react";
import { Botao, Campo, CampoSelecao, Folha } from "../../componentes";
import { codigoDoErro, mensagemDoErro } from "../../lib/erros";
import { useFoco } from "../../lib/useFoco";
import { mascararEntrada } from "./documento";
import {
  alvoDaRecusaDaUnidade,
  camposDaUnidade,
  CAMPOS_VAZIOS_DA_UNIDADE,
  mudarUf,
  validarUnidade,
  type AlvoDaUnidade,
  type CamposDaUnidade,
  type ErrosDaUnidade,
} from "./formularioDeUnidade";
import { useAposGravarCliente } from "./useAposGravarCliente";
import { useEnvioUnico } from "../../lib/useEnvioUnico";

const UFS: readonly string[] = Object.values(BrazilState);

interface FormularioDeUnidadeProps {
  clienteId: number;
  /** Sem unidade: cadastro novo. Com unidade: edição. */
  unidade?: UnidadeConsumidora;
  aberta: boolean;
  aoFechar: () => void;
}

function camposIniciais(unidade: UnidadeConsumidora | undefined): CamposDaUnidade {
  return unidade ? camposDaUnidade(unidade) : CAMPOS_VAZIOS_DA_UNIDADE;
}

/**
 * Cadastro e edição da unidade consumidora (administrador). A UF vem primeiro: a distribuidora é
 * escolhida entre as da UF, e trocar a UF limpa a distribuidora. O número repetido numa mesma
 * distribuidora é recusado pelo servidor e a mensagem aparece junto do número.
 */
export function FormularioDeUnidade({ clienteId, unidade, aberta, aoFechar }: FormularioDeUnidadeProps) {
  const criar = useCreateUnidade();
  const atualizar = useUpdateUnidade();
  const { aposGravar } = useAposGravarCliente();
  const { guardar, focar } = useFoco<AlvoDaUnidade>();
  const [campos, setCampos] = useState<CamposDaUnidade>(() => camposIniciais(unidade));
  const [erros, setErros] = useState<ErrosDaUnidade>({});
  const [geral, setGeral] = useState<string | null>(null);

  const uf = campos.uf === "" ? undefined : campos.uf;
  const distribuidoras = useListDistribuidoras(uf ? { uf } : undefined, {
    query: { queryKey: getListDistribuidorasQueryKey(uf ? { uf } : undefined), enabled: aberta && uf !== undefined },
  });

  const [anterior, setAnterior] = useState(aberta);
  if (aberta !== anterior) {
    setAnterior(aberta);
    if (aberta) {
      setCampos(camposIniciais(unidade));
      setErros({});
      setGeral(null);
    }
  }

  const mudar = (campo: keyof CamposDaUnidade, valor: string) => {
    setCampos((atual) => ({ ...atual, [campo]: valor }));
    setErros((atual) => (atual[campo] ? { ...atual, [campo]: undefined } : atual));
  };

  const trocarUf = (nova: string) => {
    setCampos((atual) => mudarUf(atual, nova));
    setErros((atual) => ({ ...atual, uf: undefined, distribuidoraId: undefined }));
  };

  // A trava cobre a gravação e o recarregamento depois dela: a folha só reabilita no fim.
  const envioUnico = useEnvioUnico(gravar);
  const ocupado = envioUnico.ocupado;

  function enviar(evento: FormEvent) {
    evento.preventDefault();
    void envioUnico.enviar();
  }

  async function gravar() {
    setGeral(null);
    const resultado = unidade
      ? validarUnidade(campos, { modo: "editar", original: unidade })
      : validarUnidade(campos, { modo: "criar" });
    setErros(resultado.erros);
    if (!resultado.dados) {
      const primeiro = (Object.keys(resultado.erros) as (keyof CamposDaUnidade)[])[0];
      if (primeiro) focar(primeiro);
      return;
    }
    try {
      if (unidade) {
        if (Object.keys(resultado.dados).length === 0) {
          aoFechar();
          return;
        }
        await atualizar.mutateAsync({ id: unidade.id, data: resultado.dados });
      } else {
        await criar.mutateAsync({ id: clienteId, data: resultado.dados as Parameters<typeof criar.mutateAsync>[0]["data"] });
      }
      await aposGravar(clienteId);
      aoFechar();
    } catch (e) {
      const alvo = alvoDaRecusaDaUnidade(codigoDoErro(e));
      const mensagem = mensagemDoErro(e);
      if (alvo === "geral") {
        setGeral(mensagem);
        focar("geral");
      } else {
        setErros({ [alvo]: mensagem });
        focar(alvo);
      }
    }
  }

  const idDoFormulario = unidade ? `editar-unidade-${unidade.id}` : `nova-unidade-${clienteId}`;
  const opcoesDeDistribuidora = (distribuidoras.data ?? []).map((d) => ({ valor: String(d.id), rotulo: d.nome }));
  // Enquanto o catálogo da UF não chegou, a unidade que se edita continua escolhida.
  const aindaCarregando = uf !== undefined && distribuidoras.isLoading;
  const semDistribuidoras = uf !== undefined && distribuidoras.isSuccess && opcoesDeDistribuidora.length === 0;

  return (
    <Folha
      aberta={aberta}
      aoMudar={(a) => !a && !ocupado && aoFechar()}
      titulo={unidade ? "Editar unidade consumidora" : "Nova unidade consumidora"}
      rodape={
        <>
          <Botao variante="secundario" onClick={aoFechar} disabled={ocupado}>
            Cancelar
          </Botao>
          <Botao type="submit" form={idDoFormulario} ocupado={ocupado}>
            {unidade ? "Salvar" : "Cadastrar"}
          </Botao>
        </>
      }
    >
      <form id={idDoFormulario} className="cli-formulario" onSubmit={enviar} noValidate>
        {geral && (
          <p ref={guardar("geral")} className="cli-aviso" data-tom="vermelho" role="alert" tabIndex={-1}>
            {geral}
          </p>
        )}
                  <CampoSelecao
            ref={guardar("uf")}
            rotulo="UF"
            vazio="Escolha a UF"
            value={campos.uf}
            erro={erros.uf}
            onChange={(e) => trocarUf(e.target.value)}
            opcoes={UFS.map((u) => ({ valor: u, rotulo: u }))}
          />
          <CampoSelecao
            ref={guardar("distribuidoraId")}
            rotulo="Distribuidora"
            vazio={uf === undefined ? "Escolha a UF primeiro" : aindaCarregando ? "Carregando…" : "Escolha a distribuidora"}
            value={campos.distribuidoraId}
            erro={erros.distribuidoraId ?? (distribuidoras.isError ? mensagemDoErro(distribuidoras.error) : undefined)}
            ajuda={semDistribuidoras ? "Nenhuma distribuidora cadastrada para esta UF." : undefined}
            disabled={uf === undefined}
            onChange={(e) => mudar("distribuidoraId", e.target.value)}
            opcoes={opcoesDeDistribuidora}
          />
        <Campo
          ref={guardar("numero")}
          rotulo="Número da unidade consumidora"
          inputMode="numeric"
          value={campos.numero}
          erro={erros.numero}
          onChange={(e) => mudar("numero", e.target.value)}
          autoComplete="off"
        />
        <Campo
          ref={guardar("cidade")}
          rotulo="Cidade"
          value={campos.cidade}
          erro={erros.cidade}
          onChange={(e) => mudar("cidade", e.target.value)}
          autoComplete="off"
        />
        <Campo
          ref={guardar("endereco")}
          rotulo="Endereço (opcional)"
          value={campos.endereco}
          erro={erros.endereco}
          onChange={(e) => mudar("endereco", e.target.value)}
          autoComplete="off"
        />
        <div className="cli-duas">
          <Campo
            ref={guardar("classe")}
            rotulo="Classe (opcional)"
            value={campos.classe}
            erro={erros.classe}
            ajuda="Ex.: Residencial, Comercial."
            onChange={(e) => mudar("classe", e.target.value)}
            autoComplete="off"
          />
          <Campo
            ref={guardar("subgrupo")}
            rotulo="Subgrupo (opcional)"
            value={campos.subgrupo}
            erro={erros.subgrupo}
            ajuda="Ex.: B1, B3, A4."
            onChange={(e) => mudar("subgrupo", e.target.value)}
            autoComplete="off"
          />
        </div>
        <Campo
          ref={guardar("titularNome")}
          rotulo="Titular da conta (opcional)"
          value={campos.titularNome}
          erro={erros.titularNome}
          onChange={(e) => mudar("titularNome", e.target.value)}
          autoComplete="off"
        />
        <Campo
          ref={guardar("titularDocumento")}
          rotulo="CPF ou CNPJ do titular (opcional)"
          inputMode="numeric"
          value={campos.titularDocumento}
          erro={erros.titularDocumento}
          onChange={(e) => mudar("titularDocumento", mascararEntrada(e.target.value))}
          autoComplete="off"
        />
        {unidade && (
          <CampoSelecao
            ref={guardar("situacao")}
            rotulo="Situação"
            value={campos.situacao}
            erro={erros.situacao}
            onChange={(e) => mudar("situacao", e.target.value)}
            opcoes={[
              { valor: "ativo", rotulo: "Ativa" },
              { valor: "inativo", rotulo: "Inativa" },
            ]}
          />
        )}
      </form>
    </Folha>
  );
}
