import { useState, type FormEvent } from "react";
import type { EmpresaDaPlataforma } from "@workspace/api-client-react";
import { Botao, Campo, Folha } from "../../componentes";
import { diaDoVencimento, lerDataDigitada, vencimentoDoDia } from "./vencimento";

interface Props {
  empresa: EmpresaDaPlataforma | null;
  aoFechar: () => void;
  /** O vencimento novo (instante ISO) ou nulo para tirar; a confirmação vem a seguir. */
  aoContinuar: (empresa: EmpresaDaPlataforma, para: string | null) => void;
}

/** Escolha da data de vencimento da assinatura (campo de data do aparelho); a gravação vem depois da confirmação. */
export function FolhaDoVencimento({ empresa, aoFechar, aoContinuar }: Props) {
  const [dia, setDia] = useState("");
  const [erro, setErro] = useState<string | null>(null);

  const [anterior, setAnterior] = useState<number | null>(null);
  const atual = empresa?.id ?? null;
  if (atual !== anterior) {
    setAnterior(atual);
    if (atual !== null) {
      setDia(empresa?.assinaturaVenceEm ? diaDoVencimento(empresa.assinaturaVenceEm) : "");
      setErro(null);
    }
  }

  function continuar(evento: FormEvent) {
    evento.preventDefault();
    if (!empresa) return;
    const lido = lerDataDigitada(dia);
    if ("erro" in lido) {
      setErro(lido.erro);
      return;
    }
    if (empresa.assinaturaVenceEm && diaDoVencimento(empresa.assinaturaVenceEm) === lido.dia) {
      setErro("Esta já é a data do vencimento.");
      return;
    }
    aoContinuar(empresa, vencimentoDoDia(lido.dia));
  }

  return (
    <Folha
      aberta={empresa !== null}
      aoMudar={(a) => !a && aoFechar()}
      titulo={empresa ? `Vencimento de ${empresa.nome}` : "Vencimento da assinatura"}
      descricao="A empresa grava normalmente até o fim do dia escolhido (horário de Recife)."
      rodape={
        <>
          <Botao variante="secundario" onClick={aoFechar}>
            Cancelar
          </Botao>
          {empresa?.assinaturaVenceEm && (
            <Botao variante="secundario" onClick={() => aoContinuar(empresa, null)}>
              Tirar o vencimento
            </Botao>
          )}
          <Botao type="submit" form="vencimento-da-empresa">
            Continuar
          </Botao>
        </>
      }
    >
      <form id="vencimento-da-empresa" className="adm-formulario" onSubmit={continuar} noValidate>
        <Campo
          rotulo="Vence em"
          type="date"
          value={dia}
          erro={erro}
          ajuda="Escolha no calendário ou digite o dia."
          onChange={(e) => {
            setDia(e.target.value);
            setErro(null);
          }}
        />
        <p className="adm-nota">Antes de gravar, o painel mostra o que muda e pede a sua confirmação.</p>
      </form>
    </Folha>
  );
}
