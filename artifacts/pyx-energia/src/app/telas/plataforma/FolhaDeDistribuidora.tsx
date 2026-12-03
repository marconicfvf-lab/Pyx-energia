import { useState, type FormEvent } from "react";
import {
  useCreatePlataformaDistribuidora,
  useUpdatePlataformaDistribuidora,
  type BrazilState,
  type Distribuidora,
} from "@workspace/api-client-react";
import { Botao, Campo, CampoSelecao, Folha } from "../../componentes";
import { codigoDoErro, mensagemDoErro } from "../../lib/erros";
import { UFS } from "../../lib/ufs";
import { useEnvioUnico } from "../../lib/useEnvioUnico";
import { useFoco } from "../../lib/useFoco";
import { alvoDaRecusaDaDistribuidora, mudancasDaDistribuidora, validarDistribuidora, type CamposDaDistribuidora } from "./distribuidoras";
import { useAposGravarPlataforma } from "./useAposGravarPlataforma";

type Alvo = keyof CamposDaDistribuidora | "geral";

interface FolhaDeDistribuidoraProps {
  aberta: boolean;
  aoFechar: () => void;
  /** Sem distribuidora: inclui uma nova. Com ela: corrige nome e estado. */
  distribuidora?: Distribuidora | null;
  /** Estado já escolhido no filtro da lista; vem preenchido na inclusão. */
  ufInicial?: string;
}

const OPCOES_DE_UF = UFS.map((uf) => ({ valor: uf, rotulo: uf }));

/** Distribuidora nova ou correção de nome e estado, no catálogo compartilhado por todas as empresas. */
export function FolhaDeDistribuidora({ aberta, aoFechar, distribuidora, ufInicial = "" }: FolhaDeDistribuidoraProps) {
  const criar = useCreatePlataformaDistribuidora();
  const atualizar = useUpdatePlataformaDistribuidora();
  const { aposDistribuidora } = useAposGravarPlataforma();
  const { guardar, focar } = useFoco<Alvo>();
  const [campos, setCampos] = useState<CamposDaDistribuidora>({ nome: "", uf: "" });
  const [erros, setErros] = useState<{ nome?: string; uf?: string }>({});
  const [geral, setGeral] = useState<string | null>(null);

  const [anterior, setAnterior] = useState(aberta);
  if (aberta !== anterior) {
    setAnterior(aberta);
    if (aberta) {
      setCampos(distribuidora ? { nome: distribuidora.nome, uf: distribuidora.uf } : { nome: "", uf: ufInicial });
      setErros({});
      setGeral(null);
    }
  }

  const { enviar, ocupado } = useEnvioUnico(async (dados: { nome: string; uf: string }) => {
    if (distribuidora) {
      const mudancas = mudancasDaDistribuidora(distribuidora, dados);
      if (Object.keys(mudancas).length > 0) {
        await atualizar.mutateAsync({
          id: distribuidora.id,
          data: { ...(mudancas.nome !== undefined ? { nome: mudancas.nome } : {}), ...(mudancas.uf !== undefined ? { uf: mudancas.uf as BrazilState } : {}) },
        });
      }
    } else {
      await criar.mutateAsync({ data: { nome: dados.nome, uf: dados.uf as BrazilState } });
    }
    await aposDistribuidora();
    return true;
  });

  async function submeter(evento: FormEvent) {
    evento.preventDefault();
    setGeral(null);
    const lido = validarDistribuidora(campos);
    setErros(lido.erros);
    if (!lido.dados) {
      focar(lido.erros.nome ? "nome" : "uf");
      return;
    }
    try {
      if (await enviar(lido.dados)) aoFechar();
    } catch (e) {
      const mensagem = mensagemDoErro(e);
      if (alvoDaRecusaDaDistribuidora(codigoDoErro(e)) === "nome") {
        setErros({ nome: mensagem });
        focar("nome");
      } else {
        setGeral(mensagem);
        focar("geral");
      }
    }
  }

  return (
    <Folha
      aberta={aberta}
      aoMudar={(a) => !a && !ocupado && aoFechar()}
      titulo={distribuidora ? `Corrigir ${distribuidora.nome}` : "Nova distribuidora"}
      descricao="O catálogo é um só, compartilhado por todas as empresas: o que mudar aqui vale para todas."
      rodape={
        <>
          <Botao variante="secundario" onClick={aoFechar} disabled={ocupado}>
            Cancelar
          </Botao>
          <Botao type="submit" form="formulario-de-distribuidora" ocupado={ocupado}>
            {distribuidora ? "Salvar" : "Incluir"}
          </Botao>
        </>
      }
    >
      <form id="formulario-de-distribuidora" className="adm-formulario" onSubmit={submeter} noValidate>
        {geral && (
          <p ref={guardar("geral")} className="adm-aviso" data-tom="vermelho" role="alert" tabIndex={-1}>
            {geral}
          </p>
        )}
        <Campo
          ref={guardar("nome")}
          rotulo="Nome da distribuidora"
          autoComplete="off"
          value={campos.nome}
          erro={erros.nome}
          onChange={(e) => {
            setCampos((c) => ({ ...c, nome: e.target.value }));
            setErros((er) => ({ ...er, nome: undefined }));
          }}
        />
        <CampoSelecao
          ref={guardar("uf")}
          rotulo="Estado (UF)"
          vazio="Escolha o estado"
          value={campos.uf}
          erro={erros.uf}
          opcoes={OPCOES_DE_UF}
          onChange={(e) => {
            setCampos((c) => ({ ...c, uf: e.target.value }));
            setErros((er) => ({ ...er, uf: undefined }));
          }}
        />
      </form>
    </Folha>
  );
}
