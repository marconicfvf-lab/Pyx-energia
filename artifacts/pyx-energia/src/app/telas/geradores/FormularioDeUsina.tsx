import { useState, type FormEvent } from "react";
import {
  BrazilState,
  getListDistribuidorasQueryKey,
  useCreateUsina,
  useListDistribuidoras,
  useUpdateUsina,
  type GeradorDetalhe,
  type Usina,
} from "@workspace/api-client-react";
import { Botao, Campo, CampoSelecao, Folha } from "../../componentes";
import { codigoDoErro, mensagemDoErro } from "../../lib/erros";
import { percentual } from "../../lib/formato";
import { mudarUf } from "../clientes/formularioDeUnidade";
import { useFoco } from "../../lib/useFoco";
import { rotuloDaModalidade } from "./apresentacao";
import {
  alvoDaRecusaDaUsina,
  camposDaUsina,
  CAMPOS_VAZIOS_DA_USINA,
  validarUsina,
  type AlvoDaUsina,
  type CamposDaUsina,
  type ErrosDaUsina,
} from "./formularioDeUsina";
import { LIMITES } from "./margens";
import { useAposGravarGerador } from "./useAposGravarGerador";
import { useEnvioUnico } from "../../lib/useEnvioUnico";

const UFS: readonly string[] = Object.values(BrazilState);

interface FormularioDeUsinaProps {
  /** O gerador da usina: seus padrões são o que ela herda quando margem e piso próprios ficam vazios. */
  gerador: GeradorDetalhe;
  /** Sem usina: cadastro novo. Com usina: edição. */
  usina?: Usina;
  aberta: boolean;
  aoFechar: () => void;
}

function camposIniciais(usina: Usina | undefined): CamposDaUsina {
  return usina ? camposDaUsina(usina) : CAMPOS_VAZIOS_DA_USINA;
}

/**
 * Cadastro e edição da usina (administrador). A UF vem primeiro: a distribuidora é escolhida entre
 * as da UF, e trocar a UF limpa a distribuidora. Margem e piso próprios em branco herdam os do
 * gerador. A recusa `valores_invalidos` aparece com a mensagem do servidor junto do piso.
 */
export function FormularioDeUsina({ gerador, usina, aberta, aoFechar }: FormularioDeUsinaProps) {
  const criar = useCreateUsina();
  const atualizar = useUpdateUsina();
  const aposGravar = useAposGravarGerador();
  const { guardar, focar } = useFoco<AlvoDaUsina>();
  const [campos, setCampos] = useState<CamposDaUsina>(() => camposIniciais(usina));
  const [erros, setErros] = useState<ErrosDaUsina>({});
  const [geral, setGeral] = useState<string | null>(null);

  const uf = campos.uf === "" ? undefined : campos.uf;
  const distribuidoras = useListDistribuidoras(uf ? { uf } : undefined, {
    query: { queryKey: getListDistribuidorasQueryKey(uf ? { uf } : undefined), enabled: aberta && uf !== undefined },
  });

  const [anterior, setAnterior] = useState(aberta);
  if (aberta !== anterior) {
    setAnterior(aberta);
    if (aberta) {
      setCampos(camposIniciais(usina));
      setErros({});
      setGeral(null);
    }
  }

  const mudar = (campo: keyof CamposDaUsina, valor: string) => {
    setCampos((atual) => ({ ...atual, [campo]: valor }));
    // Margem e piso se conferem entre si: mexer em um limpa a mensagem do outro.
    setErros((atual) =>
      campo === "margemMaxima" || campo === "pisoSpread"
        ? { ...atual, margemMaxima: undefined, pisoSpread: undefined }
        : atual[campo]
          ? { ...atual, [campo]: undefined }
          : atual,
    );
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
    const resultado = usina
      ? validarUsina(campos, { modo: "editar", original: usina, gerador })
      : validarUsina(campos, { modo: "criar", gerador });
    setErros(resultado.erros);
    if (!resultado.dados) {
      const primeiro = (Object.keys(resultado.erros) as (keyof CamposDaUsina)[])[0];
      if (primeiro) focar(primeiro);
      return;
    }
    try {
      if (usina) {
        if (Object.keys(resultado.dados).length === 0) {
          aoFechar();
          return;
        }
        await atualizar.mutateAsync({ id: usina.id, data: resultado.dados });
      } else {
        await criar.mutateAsync({ id: gerador.id, data: resultado.dados as Parameters<typeof criar.mutateAsync>[0]["data"] });
      }
      await aposGravar(gerador.id);
      aoFechar();
    } catch (e) {
      const alvo = alvoDaRecusaDaUsina(codigoDoErro(e));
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

  const idDoFormulario = usina ? `editar-usina-${usina.id}` : `nova-usina-${gerador.id}`;
  const opcoesDeDistribuidora = (distribuidoras.data ?? []).map((d) => ({ valor: String(d.id), rotulo: d.nome }));
  const aindaCarregando = uf !== undefined && distribuidoras.isLoading;
  const semDistribuidoras = uf !== undefined && distribuidoras.isSuccess && opcoesDeDistribuidora.length === 0;

  return (
    <Folha
      aberta={aberta}
      aoMudar={(a) => !a && !ocupado && aoFechar()}
      titulo={usina ? "Editar usina" : "Nova usina"}
      descricao={`Do gerador ${gerador.nome}`}
      rodape={
        <>
          <Botao variante="secundario" onClick={aoFechar} disabled={ocupado}>
            Cancelar
          </Botao>
          <Botao type="submit" form={idDoFormulario} ocupado={ocupado}>
            {usina ? "Salvar" : "Cadastrar"}
          </Botao>
        </>
      }
    >
      <form id={idDoFormulario} className="ger-formulario" onSubmit={enviar} noValidate>
        {geral && (
          <p ref={guardar("geral")} className="ger-aviso" data-tom="vermelho" role="alert" tabIndex={-1}>
            {geral}
          </p>
        )}
        <Campo
          ref={guardar("nome")}
          rotulo="Nome da usina"
          value={campos.nome}
          erro={erros.nome}
          maxLength={LIMITES.nome}
          onChange={(e) => mudar("nome", e.target.value)}
          autoComplete="off"
        />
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
          ref={guardar("capacidadeKwp")}
          rotulo="Capacidade (kWp)"
          inputMode="decimal"
          value={campos.capacidadeKwp}
          erro={erros.capacidadeKwp}
          ajuda="Ex.: 1.250,5."
          onChange={(e) => mudar("capacidadeKwp", e.target.value)}
          autoComplete="off"
        />
        <div className="ger-duas">
          <Campo
            ref={guardar("geracaoPrevistaKwhMes")}
            rotulo="Geração prevista (kWh por mês)"
            inputMode="decimal"
            value={campos.geracaoPrevistaKwhMes}
            erro={erros.geracaoPrevistaKwhMes}
            onChange={(e) => mudar("geracaoPrevistaKwhMes", e.target.value)}
            autoComplete="off"
          />
          <Campo
            ref={guardar("energiaLivreKwhMes")}
            rotulo="Energia livre (kWh por mês)"
            inputMode="decimal"
            value={campos.energiaLivreKwhMes}
            erro={erros.energiaLivreKwhMes}
            ajuda="O que ainda não está comprometido. Não passa da geração prevista."
            onChange={(e) => mudar("energiaLivreKwhMes", e.target.value)}
            autoComplete="off"
          />
        </div>
        <CampoSelecao
          ref={guardar("modalidade")}
          rotulo="Modalidade"
          value={campos.modalidade}
          onChange={(e) => mudar("modalidade", e.target.value)}
          opcoes={(["gd1", "gd2"] as const).map((m) => ({ valor: m, rotulo: rotuloDaModalidade(m) }))}
        />
        <div className="ger-duas">
          <Campo
            ref={guardar("margemMaxima")}
            rotulo="Margem máxima própria (%)"
            inputMode="decimal"
            value={campos.margemMaxima}
            erro={erros.margemMaxima}
            placeholder={`Herda: ${percentual(gerador.margemPadrao, 2)}`}
            ajuda={`Em branco: herda do gerador (${percentual(gerador.margemPadrao, 2)}). Não passa disso.`}
            onChange={(e) => mudar("margemMaxima", e.target.value)}
            autoComplete="off"
          />
          <Campo
            ref={guardar("pisoSpread")}
            rotulo="Piso de spread próprio (%)"
            inputMode="decimal"
            value={campos.pisoSpread}
            erro={erros.pisoSpread}
            placeholder={`Herda: ${percentual(gerador.pisoSpreadPadrao, 2)}`}
            ajuda={`Em branco: herda do gerador (${percentual(gerador.pisoSpreadPadrao, 2)}).`}
            onChange={(e) => mudar("pisoSpread", e.target.value)}
            autoComplete="off"
          />
        </div>
        {usina && (
          <CampoSelecao
            ref={guardar("situacao")}
            rotulo="Situação"
            value={campos.situacao}
            erro={erros.situacao}
            ajuda="Usina inativa não é retirada do cadastro; só deixa de ser oferecida."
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
