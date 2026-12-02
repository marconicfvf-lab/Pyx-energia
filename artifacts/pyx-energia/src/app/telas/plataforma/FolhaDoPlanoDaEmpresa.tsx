import { useState } from "react";
import type { EmpresaDaPlataforma, Plano } from "@workspace/api-client-react";
import { Botao, CampoSelecao, Folha } from "../../componentes";

interface Props {
  empresa: EmpresaDaPlataforma | null;
  planos: Plano[];
  aoFechar: () => void;
  /** A pessoa escolheu um plano: a confirmação (com as consequências) vem a seguir. */
  aoContinuar: (empresa: EmpresaDaPlataforma, plano: Plano) => void;
}

/** Escolha do plano novo de uma empresa; a gravação só acontece depois da confirmação. */
export function FolhaDoPlanoDaEmpresa({ empresa, planos, aoFechar, aoContinuar }: Props) {
  const [planoId, setPlanoId] = useState("");
  const [erro, setErro] = useState<string | null>(null);

  // Cada vez que a folha abre para uma empresa, a escolha recomeça.
  const [anterior, setAnterior] = useState<number | null>(null);
  const atual = empresa?.id ?? null;
  if (atual !== anterior) {
    setAnterior(atual);
    if (atual !== null) {
      setPlanoId("");
      setErro(null);
    }
  }

  function continuar() {
    const plano = planos.find((p) => String(p.id) === planoId);
    if (!empresa || !plano) {
      setErro("Escolha o plano novo.");
      return;
    }
    aoContinuar(empresa, plano);
  }

  return (
    <Folha
      aberta={empresa !== null}
      aoMudar={(a) => !a && aoFechar()}
      titulo={empresa ? `Trocar o plano de ${empresa.nome}` : "Trocar o plano"}
      descricao={empresa ? `Plano atual: ${empresa.plano.nome}.` : undefined}
      rodape={
        <>
          <Botao variante="secundario" onClick={aoFechar}>
            Cancelar
          </Botao>
          <Botao onClick={continuar}>Continuar</Botao>
        </>
      }
    >
      <div className="adm-formulario">
        <CampoSelecao
          rotulo="Plano novo"
          vazio="Escolha o plano"
          value={planoId}
          erro={erro}
          opcoes={planos.map((p) => ({
            valor: String(p.id),
            rotulo: p.id === empresa?.plano.id ? `${p.nome} (atual)` : p.nome,
            desabilitada: p.id === empresa?.plano.id,
          }))}
          onChange={(e) => {
            setPlanoId(e.target.value);
            setErro(null);
          }}
        />
        <p className="adm-nota">Antes de trocar, o painel mostra o que muda e pede a sua confirmação.</p>
      </div>
    </Folha>
  );
}
