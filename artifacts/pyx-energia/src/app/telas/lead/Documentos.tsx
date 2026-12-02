import { useState } from "react";
import { Download } from "lucide-react";
import {
  downloadDocument,
  getListLeadDocumentsQueryKey,
  useListLeadDocuments,
  type LeadDetail,
  type LeadDocument,
} from "@workspace/api-client-react";
import { Botao, Carregando, Cartao } from "../../componentes";
import { mensagemDoErro } from "../../lib/erros";
import { descricaoDoDocumento, nomeDoDocumento, nomeParaBaixar } from "./documentos";

/** Baixa o arquivo pela função gerada (um Blob) e entrega ao navegador por um endereço temporário. */
async function baixar(doc: LeadDocument): Promise<void> {
  const arquivo = await downloadDocument(doc.id, { responseType: "blob" });
  const endereco = URL.createObjectURL(arquivo);
  try {
    const a = document.createElement("a");
    a.href = endereco;
    a.download = nomeParaBaixar(doc);
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    // O download já começou; soltar o endereço logo depois libera a memória.
    setTimeout(() => URL.revokeObjectURL(endereco), 10_000);
  }
}

function Linha({ doc }: { doc: LeadDocument }) {
  const [baixando, setBaixando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const nome = nomeDoDocumento(doc);

  async function aoBaixar() {
    setErro(null);
    setBaixando(true);
    try {
      await baixar(doc);
    } catch (e) {
      setErro(mensagemDoErro(e));
    } finally {
      setBaixando(false);
    }
  }

  return (
    <li className="lead-linha" data-vertical>
      <div className="lead-linha-texto">
        <span className="lead-linha-titulo">{nome}</span>
        <span className="lead-linha-sub">{descricaoDoDocumento(doc)}</span>
      </div>
      <Botao
        variante="secundario"
        icone={<Download size={16} aria-hidden="true" />}
        onClick={aoBaixar}
        ocupado={baixando}
        aria-label={`Baixar ${nome}`}
      >
        Baixar
      </Botao>
      {erro && (
        <p className="app-campo-erro lead-linha-erro" role="alert">
          {erro}
        </p>
      )}
    </li>
  );
}

/** Faturas e documentos que o lead mandou: lista e baixar (enviar arquivo pelo painel fica para depois). */
export function Documentos({ lead }: { lead: LeadDetail }) {
  const consulta = useListLeadDocuments(lead.id, { query: { queryKey: getListLeadDocumentsQueryKey(lead.id) } });

  let corpo;
  if (consulta.isLoading) {
    corpo = <Carregando rotulo="Carregando os documentos…" />;
  } else if (consulta.isError) {
    corpo = (
      <div role="alert">
        <p className="app-campo-erro">{mensagemDoErro(consulta.error)}</p>
        <Botao variante="secundario" onClick={() => void consulta.refetch()}>
          Tentar de novo
        </Botao>
      </div>
    );
  } else if (!consulta.data || consulta.data.length === 0) {
    corpo = <p className="lead-nota">Este lead ainda não mandou nenhum documento.</p>;
  } else {
    corpo = (
      <ul className="lead-linhas" aria-label="Documentos do lead">
        {consulta.data.map((doc) => (
          <Linha key={doc.id} doc={doc} />
        ))}
      </ul>
    );
  }
  return <Cartao titulo="Documentos">{corpo}</Cartao>;
}
