import { useState, type FormEvent } from "react";
import { useCreatePlataformaPlano, useUpdatePlataformaPlano, type Plano } from "@workspace/api-client-react";
import { Botao, Campo, Folha } from "../../componentes";
import { codigoDoErro, mensagemDoErro } from "../../lib/erros";
import { useEnvioUnico } from "../../lib/useEnvioUnico";
import { useFoco } from "../../lib/useFoco";
import {
  alvoDaRecusaDoPlano,
  camposDoPlano,
  CAMPOS_VAZIOS_DO_PLANO,
  mudancasDoPlano,
  validarPlano,
  type CamposDoPlano,
  type ErrosDoPlano,
} from "./planos";
import { useAposGravarPlataforma } from "./useAposGravarPlataforma";

type Alvo = keyof CamposDoPlano | "geral";

interface FolhaDePlanoProps {
  aberta: boolean;
  aoFechar: () => void;
  /** Sem plano: cria um novo. Com plano: corrige o nome e os limites. */
  plano?: Plano | null;
  /** Quantas empresas usam o plano (só para avisar quem muda os limites). */
  empresasNoPlano?: number;
}

const LIMITES: { campo: Exclude<keyof CamposDoPlano, "nome">; rotulo: string; ajuda?: string }[] = [
  { campo: "limiteUsuarios", rotulo: "Limite de usuários" },
  { campo: "limiteClientes", rotulo: "Limite de clientes" },
  {
    campo: "limiteMensagensMes",
    rotulo: "Limite de mensagens por mês",
    ajuda: "Ainda não é conferido pelo sistema: passa a valer quando o envio de mensagens por plano for ligado.",
  },
];

/** Plano novo ou correção de um plano: nome e limites (campo vazio = sem limite). */
export function FolhaDePlano({ aberta, aoFechar, plano, empresasNoPlano = 0 }: FolhaDePlanoProps) {
  const criar = useCreatePlataformaPlano();
  const atualizar = useUpdatePlataformaPlano();
  const { aposPlano } = useAposGravarPlataforma();
  const { guardar, focar } = useFoco<Alvo>();
  const [campos, setCampos] = useState<CamposDoPlano>(CAMPOS_VAZIOS_DO_PLANO);
  const [erros, setErros] = useState<ErrosDoPlano>({});
  const [geral, setGeral] = useState<string | null>(null);

  const [anterior, setAnterior] = useState(aberta);
  if (aberta !== anterior) {
    setAnterior(aberta);
    if (aberta) {
      setCampos(plano ? camposDoPlano(plano) : CAMPOS_VAZIOS_DO_PLANO);
      setErros({});
      setGeral(null);
    }
  }

  const { enviar, ocupado } = useEnvioUnico(async (dados: NonNullable<ReturnType<typeof validarPlano>["dados"]>) => {
    if (plano) {
      const mudancas = mudancasDoPlano(plano, dados);
      // Nada mudou: não há o que gravar.
      if (Object.keys(mudancas).length > 0) await atualizar.mutateAsync({ id: plano.id, data: mudancas });
    } else {
      await criar.mutateAsync({ data: dados });
    }
    await aposPlano();
    return true;
  });

  async function submeter(evento: FormEvent) {
    evento.preventDefault();
    setGeral(null);
    const lido = validarPlano(campos);
    setErros(lido.erros);
    if (!lido.dados) {
      focar((["nome", "limiteUsuarios", "limiteClientes", "limiteMensagensMes"] as const).find((c) => lido.erros[c]) ?? "geral");
      return;
    }
    try {
      if (await enviar(lido.dados)) aoFechar();
    } catch (e) {
      const mensagem = mensagemDoErro(e);
      if (alvoDaRecusaDoPlano(codigoDoErro(e)) === "nome") {
        setErros({ nome: mensagem });
        focar("nome");
      } else {
        setGeral(mensagem);
        focar("geral");
      }
    }
  }

  const mudar = (campo: keyof CamposDoPlano, valor: string) => {
    setCampos((c) => ({ ...c, [campo]: valor }));
    setErros((er) => ({ ...er, [campo]: undefined }));
  };

  return (
    <Folha
      aberta={aberta}
      aoMudar={(a) => !a && !ocupado && aoFechar()}
      titulo={plano ? `Corrigir o plano ${plano.nome}` : "Novo plano"}
      rodape={
        <>
          <Botao variante="secundario" onClick={aoFechar} disabled={ocupado}>
            Cancelar
          </Botao>
          <Botao type="submit" form="formulario-de-plano" ocupado={ocupado}>
            {plano ? "Salvar" : "Criar plano"}
          </Botao>
        </>
      }
    >
      <form id="formulario-de-plano" className="adm-formulario" onSubmit={submeter} noValidate>
        {plano && (
          <p className="adm-nota">
            {empresasNoPlano === 0
              ? "Nenhuma empresa usa este plano agora."
              : `${empresasNoPlano === 1 ? "1 empresa usa" : `${empresasNoPlano} empresas usam`} este plano e passa${empresasNoPlano === 1 ? "" : "m"} a valer os limites novos a partir de agora.`}{" "}
            Os limites só são conferidos ao acrescentar (convidar usuário, cadastrar cliente): nada que já existe é apagado nem desativado.
          </p>
        )}
        {geral && (
          <p ref={guardar("geral")} className="adm-aviso" data-tom="vermelho" role="alert" tabIndex={-1}>
            {geral}
          </p>
        )}
        <Campo
          ref={guardar("nome")}
          rotulo="Nome do plano"
          autoComplete="off"
          value={campos.nome}
          erro={erros.nome}
          onChange={(e) => mudar("nome", e.target.value)}
        />
        {LIMITES.map(({ campo, rotulo, ajuda }) => (
          <Campo
            key={campo}
            ref={guardar(campo)}
            rotulo={rotulo}
            inputMode="numeric"
            autoComplete="off"
            placeholder="Sem limite"
            value={campos[campo]}
            erro={erros[campo]}
            ajuda={ajuda ?? "Deixe vazio para não ter limite."}
            onChange={(e) => mudar(campo, e.target.value)}
          />
        ))}
      </form>
    </Folha>
  );
}
