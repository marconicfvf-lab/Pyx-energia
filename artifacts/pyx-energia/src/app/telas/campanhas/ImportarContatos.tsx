import { useEffect, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getListCampaignContactsQueryKey,
  getListCampaignsQueryKey,
  useImportCampaignContacts,
  type ContactImportResult,
} from "@workspace/api-client-react";
import { Aviso, Botao, CampoTextoLongo, Folha } from "../../componentes";
import { mensagemDoErro } from "../../lib/erros";
import { useFoco } from "../../lib/useFoco";
import { mensagemDaImportacao } from "./campanhas";
import { useEnvioUnico } from "../../lib/useEnvioUnico";

const EXEMPLO = "nome,telefone,cidade,negocio\nMaria Silva,81999998888,Recife,Padaria";
const LINHAS_DE_ERRO = 8;

interface Props {
  campanha: { id: number; name: string } | null;
  aoFechar: () => void;
}

/**
 * Folha "Importar contatos": cola-se o CSV e o servidor lê (cabeçalho nome,telefone,cidade,negocio,
 * vírgula ou ponto e vírgula; sem cabeçalho vale essa ordem). Repetidos, inválidos e quem pediu
 * para sair são contados pelo servidor; o resultado fica na folha para ler as linhas recusadas.
 */
export function ImportarContatos({ campanha, aoFechar }: Props) {
  const client = useQueryClient();
  const importar = useImportCampaignContacts();
  const { guardar, focar } = useFoco<"csv">();
  const [csv, setCsv] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [resultado, setResultado] = useState<ContactImportResult | null>(null);

  useEffect(() => {
    if (!campanha) return;
    setCsv("");
    setErro(null);
    setResultado(null);
  }, [campanha?.id]);

  // A trava cobre a gravação e o recarregamento depois dela: a folha só reabilita no fim.
  const envioUnico = useEnvioUnico(gravar);
  const ocupado = envioUnico.ocupado;

  function aoSubmeter(evento: FormEvent) {
    evento.preventDefault();
    void envioUnico.enviar();
  }

  async function gravar() {
    if (!campanha || csv.trim() === "") return;
    setErro(null);
    try {
      const r = await importar.mutateAsync({ id: campanha.id, data: { csv } });
      setResultado(r);
      setCsv("");
      await Promise.all([
        client.invalidateQueries({ queryKey: getListCampaignContactsQueryKey(campanha.id) }),
        client.invalidateQueries({ queryKey: getListCampaignsQueryKey() }),
      ]);
    } catch (e) {
      // O CSV colado fica no campo, com a recusa logo abaixo dele.
      setErro(mensagemDoErro(e));
      focar("csv");
    }
  }

  const linhas = resultado?.errors ?? [];
  return (
    <Folha
      aberta={campanha !== null}
      aoMudar={(a) => !a && !ocupado && aoFechar()}
      titulo={campanha ? `Importar contatos: ${campanha.name}` : "Importar contatos"}
      descricao="Cole a lista com uma linha por contato. Aceita vírgula ou ponto e vírgula."
      rodape={
        resultado ? (
          <Botao onClick={aoFechar}>Fechar</Botao>
        ) : (
          <>
            <Botao variante="secundario" onClick={aoFechar} disabled={ocupado}>
              Cancelar
            </Botao>
            <Botao type="submit" form="form-importar" ocupado={ocupado} disabled={csv.trim() === ""}>
              Importar contatos
            </Botao>
          </>
        )
      }
    >
      {resultado ? (
        <div className="camp-formulario">
          <Aviso tom="verde" papel="status">
            {mensagemDaImportacao(resultado)}
          </Aviso>
          {linhas.length > 0 && (
            <details className="camp-detalhes">
              <summary>Ver o que foi recusado ({linhas.length})</summary>
              <ul className="camp-erros-lista">
                {linhas.slice(0, LINHAS_DE_ERRO).map((linha, i) => (
                  <li key={i}>{linha}</li>
                ))}
              </ul>
              {linhas.length > LINHAS_DE_ERRO && <p className="app-campo-ajuda">E mais {linhas.length - LINHAS_DE_ERRO}.</p>}
            </details>
          )}
        </div>
      ) : (
        <form id="form-importar" onSubmit={(e) => void aoSubmeter(e)} className="camp-formulario">
          <CampoTextoLongo
            ref={guardar("csv")}
            rotulo="Contatos (nome, telefone, cidade, negócio)"
            rows={7}
            value={csv}
            onChange={(e) => setCsv(e.target.value)}
            placeholder={EXEMPLO}
            className="camp-csv"
            erro={erro}
            ajuda="A primeira linha pode ser o cabeçalho. Sem cabeçalho, a ordem é nome, telefone, cidade, negócio. Telefones repetidos, inválidos e de quem pediu para sair são pulados."
            autoFocus
            spellCheck={false}
          />
        </form>
      )}
    </Folha>
  );
}
