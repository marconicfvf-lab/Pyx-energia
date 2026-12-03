import { AlertTriangle } from "lucide-react";
import { mensagemDoErro } from "../lib/erros";
import { Botao } from "./Botao";
import { EstadoVazio } from "./EstadoVazio";

/** Uma consulta da tela falhou: a mensagem da API (ou a padrão) e "Tentar de novo". */
export function ErroDeTela({ erro, tentarDeNovo }: { erro: unknown; tentarDeNovo?: () => void }) {
  return (
    <div role="alert">
      <EstadoVazio
        icone={<AlertTriangle size={26} />}
        titulo="Algo deu errado"
        texto={mensagemDoErro(erro)}
        acao={
          tentarDeNovo && (
            <Botao variante="secundario" onClick={tentarDeNovo}>
              Tentar de novo
            </Botao>
          )
        }
      />
    </div>
  );
}
