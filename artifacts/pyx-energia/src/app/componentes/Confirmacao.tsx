import { useEffect, useState, type ReactNode } from "react";
import { mensagemDoErro } from "../lib/erros";
import { Botao } from "./Botao";
import { Campo } from "./Campo";
import { Folha } from "./Folha";

interface ConfirmacaoProps {
  aberta: boolean;
  aoFechar: () => void;
  titulo: string;
  texto?: ReactNode;
  rotuloConfirmar: string;
  /** Ação destrutiva: botão vermelho. */
  perigo?: boolean;
  /** Só libera o botão quando a pessoa digita exatamente este texto (ex.: o nome do lead). */
  exigirTexto?: string;
  /** Pode devolver uma Promise; se ela falhar, a mensagem da API aparece e a folha continua aberta. */
  aoConfirmar: () => unknown | Promise<unknown>;
}

export function Confirmacao({
  aberta,
  aoFechar,
  titulo,
  texto,
  rotuloConfirmar,
  perigo = false,
  exigirTexto,
  aoConfirmar,
}: ConfirmacaoProps) {
  const [digitado, setDigitado] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    if (aberta) {
      setDigitado("");
      setErro(null);
    }
  }, [aberta]);

  const liberado = exigirTexto === undefined || digitado.trim() === exigirTexto.trim();

  async function confirmar() {
    setOcupado(true);
    setErro(null);
    try {
      await aoConfirmar();
      aoFechar();
    } catch (e) {
      setErro(mensagemDoErro(e));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <Folha
      aberta={aberta}
      aoMudar={(a) => !a && !ocupado && aoFechar()}
      titulo={titulo}
      descricao={texto}
      rodape={
        <>
          <Botao variante="secundario" onClick={aoFechar} disabled={ocupado}>
            Cancelar
          </Botao>
          <Botao variante={perigo ? "perigo" : "primario"} onClick={confirmar} disabled={!liberado} ocupado={ocupado}>
            {rotuloConfirmar}
          </Botao>
        </>
      }
    >
      {exigirTexto !== undefined && (
        <Campo
          rotulo={`Para confirmar, digite: ${exigirTexto}`}
          value={digitado}
          onChange={(e) => setDigitado(e.target.value)}
          autoComplete="off"
        />
      )}
      {erro && (
        <p className="app-campo-erro" role="alert">
          {erro}
        </p>
      )}
    </Folha>
  );
}
