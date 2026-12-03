import { useState, type FormEvent } from "react";
import { useCreateGerador, useUpdateGerador, type Gerador, type GeradorDetalhe } from "@workspace/api-client-react";
import { Botao, Campo, CampoSelecao, Folha } from "../../componentes";
import { codigoDoErro, mensagemDoErro } from "../../lib/erros";
import { mascararEntrada } from "../clientes/documento";
import { useFoco } from "../../lib/useFoco";
import { mascararTelefone } from "../leads/formulario";
import {
  alvoDaRecusaDoGerador,
  camposDoGerador,
  CAMPOS_VAZIOS_DO_GERADOR,
  validarGerador,
  type AlvoDoGerador,
  type CamposDoGerador,
  type ErrosDoGerador,
} from "./formularioDeGerador";
import { LIMITES } from "./margens";
import { useAposGravarGerador } from "./useAposGravarGerador";
import { useEnvioUnico } from "../../lib/useEnvioUnico";

interface FormularioDeGeradorProps {
  /** Sem gerador: cadastro novo. Com gerador: edição (com as usinas, para conferir o novo padrão). */
  gerador?: GeradorDetalhe;
  aberta: boolean;
  aoFechar: () => void;
  /** Chamada depois de gravado (com o gerador que a API devolveu). */
  aoGravar?: (gerador: Gerador) => void;
}

function camposIniciais(gerador: GeradorDetalhe | undefined): CamposDoGerador {
  return gerador ? camposDoGerador(gerador) : CAMPOS_VAZIOS_DO_GERADOR;
}

/**
 * Cadastro e edição do gerador (administrador). Margem e piso são percentuais digitados com vírgula;
 * a recusa `valores_invalidos` do servidor aparece com a mensagem dele junto do piso, e a de CNPJ
 * junto do CNPJ. O que a pessoa digitou fica, e o foco vai para onde a mensagem apareceu.
 */
export function FormularioDeGerador({ gerador, aberta, aoFechar, aoGravar }: FormularioDeGeradorProps) {
  const criar = useCreateGerador();
  const atualizar = useUpdateGerador();
  const aposGravar = useAposGravarGerador();
  const { guardar, focar } = useFoco<AlvoDoGerador>();
  const [campos, setCampos] = useState<CamposDoGerador>(() => camposIniciais(gerador));
  const [erros, setErros] = useState<ErrosDoGerador>({});
  const [geral, setGeral] = useState<string | null>(null);

  // Cada vez que a folha abre, os campos voltam ao que o gerador tem agora (ou ficam vazios).
  const [anterior, setAnterior] = useState(aberta);
  if (aberta !== anterior) {
    setAnterior(aberta);
    if (aberta) {
      setCampos(camposIniciais(gerador));
      setErros({});
      setGeral(null);
    }
  }

  const mudar = (campo: keyof CamposDoGerador, valor: string) => {
    setCampos((atual) => ({ ...atual, [campo]: valor }));
    // Margem e piso se conferem entre si: mexer em um limpa a mensagem do outro.
    setErros((atual) =>
      campo === "margemPadrao" || campo === "pisoSpreadPadrao"
        ? { ...atual, margemPadrao: undefined, pisoSpreadPadrao: undefined }
        : atual[campo]
          ? { ...atual, [campo]: undefined }
          : atual,
    );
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
    const resultado = gerador
      ? validarGerador(campos, { modo: "editar", original: gerador, usinas: gerador.usinas })
      : validarGerador(campos, { modo: "criar" });
    setErros(resultado.erros);
    if (!resultado.dados) {
      const primeiro = (Object.keys(resultado.erros) as (keyof CamposDoGerador)[])[0];
      if (primeiro) focar(primeiro);
      return;
    }
    try {
      let gravado: Gerador;
      if (gerador) {
        if (Object.keys(resultado.dados).length === 0) {
          aoFechar();
          return;
        }
        gravado = await atualizar.mutateAsync({ id: gerador.id, data: resultado.dados });
      } else {
        gravado = await criar.mutateAsync({ data: resultado.dados as Parameters<typeof criar.mutateAsync>[0]["data"] });
      }
      await aposGravar(gravado.id);
      aoFechar();
      aoGravar?.(gravado);
    } catch (e) {
      const alvo = alvoDaRecusaDoGerador(codigoDoErro(e));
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

  const idDoFormulario = gerador ? `editar-gerador-${gerador.id}` : "novo-gerador";

  return (
    <Folha
      aberta={aberta}
      aoMudar={(a) => !a && !ocupado && aoFechar()}
      titulo={gerador ? "Editar gerador" : "Novo gerador"}
      rodape={
        <>
          <Botao variante="secundario" onClick={aoFechar} disabled={ocupado}>
            Cancelar
          </Botao>
          <Botao type="submit" form={idDoFormulario} ocupado={ocupado}>
            {gerador ? "Salvar" : "Cadastrar"}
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
          rotulo="Nome do gerador"
          value={campos.nome}
          erro={erros.nome}
          maxLength={LIMITES.nome}
          onChange={(e) => mudar("nome", e.target.value)}
          autoComplete="off"
        />
        <Campo
          ref={guardar("cnpj")}
          rotulo="CNPJ (opcional)"
          inputMode="numeric"
          value={campos.cnpj}
          erro={erros.cnpj}
          onChange={(e) => mudar("cnpj", mascararEntrada(e.target.value))}
          autoComplete="off"
        />
        <Campo
          ref={guardar("contatoNome")}
          rotulo="Contato (opcional)"
          value={campos.contatoNome}
          erro={erros.contatoNome}
          maxLength={LIMITES.contatoNome}
          onChange={(e) => mudar("contatoNome", e.target.value)}
          autoComplete="off"
        />
        <div className="ger-duas">
          <Campo
            ref={guardar("contatoEmail")}
            rotulo="E-mail do contato (opcional)"
            type="email"
            inputMode="email"
            value={campos.contatoEmail}
            erro={erros.contatoEmail}
            maxLength={LIMITES.contatoEmail}
            onChange={(e) => mudar("contatoEmail", e.target.value)}
            autoComplete="off"
          />
          <Campo
            ref={guardar("contatoTelefone")}
            rotulo="Telefone do contato (opcional)"
            type="tel"
            inputMode="tel"
            value={campos.contatoTelefone}
            erro={erros.contatoTelefone}
            onChange={(e) => mudar("contatoTelefone", mascararTelefone(e.target.value))}
            autoComplete="off"
          />
        </div>
        <div className="ger-duas">
          <Campo
            ref={guardar("margemPadrao")}
            rotulo="Margem padrão (%)"
            inputMode="decimal"
            value={campos.margemPadrao}
            erro={erros.margemPadrao}
            ajuda="De 0 a 100, com vírgula. Ex.: 30,5."
            onChange={(e) => mudar("margemPadrao", e.target.value)}
            autoComplete="off"
          />
          <Campo
            ref={guardar("pisoSpreadPadrao")}
            rotulo="Piso de spread padrão (%)"
            inputMode="decimal"
            value={campos.pisoSpreadPadrao}
            erro={erros.pisoSpreadPadrao}
            ajuda="Não pode passar da margem."
            onChange={(e) => mudar("pisoSpreadPadrao", e.target.value)}
            autoComplete="off"
          />
        </div>
        {gerador && (
          <CampoSelecao
            ref={guardar("situacao")}
            rotulo="Situação"
            value={campos.situacao}
            erro={erros.situacao}
            ajuda="Gerador inativo não é retirado do cadastro; só deixa de ser oferecido."
            onChange={(e) => mudar("situacao", e.target.value)}
            opcoes={[
              { valor: "ativo", rotulo: "Ativo" },
              { valor: "inativo", rotulo: "Inativo" },
            ]}
          />
        )}
      </form>
    </Folha>
  );
}
