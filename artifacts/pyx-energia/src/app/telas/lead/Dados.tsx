import { useState, type FormEvent } from "react";
import { Link } from "wouter";
import { Pencil } from "lucide-react";
import { BrazilState, useUpdateLead, type LeadDetail } from "@workspace/api-client-react";
import { Botao, Campo, CampoSelecao, CampoTextoLongo, Cartao, Folha } from "../../componentes";
import { codigoDoErro, mensagemDoErro } from "../../lib/erros";
import { dataHora, dinheiro, telefone } from "../../lib/formato";
import { pode } from "../../lib/permissoes";
import { DICA_SOMENTE_LEITURA } from "../../lib/somenteLeitura";
import { useSessao } from "../../sessao/Sessao";
import { mascararTelefone } from "../leads/formulario";
import { alvoDaRecusaDaEdicao, camposDoLead, documentoParaExibir, validarEdicao, type CamposDoLead, type ErrosDoLead } from "./dados";
import { useAposGravar } from "./useAposGravar";
import { useFoco } from "./useFoco";
import { useEnvioUnico } from "../../lib/useEnvioUnico";

const TODAS_AS_UFS: readonly string[] = Object.values(BrazilState);

type Alvo = keyof CamposDoLead | "geral";

function idDoLeadExistente(erro: unknown): number | null {
  const corpo = erro && typeof erro === "object" && "data" in erro ? (erro as { data: unknown }).data : null;
  const id = corpo && typeof corpo === "object" ? (corpo as { leadId?: unknown }).leadId : null;
  return typeof id === "number" && Number.isInteger(id) && id > 0 ? id : null;
}

function FolhaDeDados({ lead, aberta, aoFechar }: { lead: LeadDetail; aberta: boolean; aoFechar: () => void }) {
  const { configuracoes } = useSessao();
  const atualizar = useUpdateLead();
  const { aposGravar } = useAposGravar();
  const { guardar, focar } = useFoco<Alvo>();
  const [campos, setCampos] = useState<CamposDoLead>(() => camposDoLead(lead));
  const [erros, setErros] = useState<ErrosDoLead>({});
  const [geral, setGeral] = useState<string | null>(null);
  const [existente, setExistente] = useState<number | null>(null);

  const ufsDaEmpresa = configuracoes.estadosAtendidos;
  const ufs = ufsDaEmpresa && ufsDaEmpresa.length > 0 ? ufsDaEmpresa : TODAS_AS_UFS;

  // Cada vez que a folha abre, os campos voltam ao que o lead tem agora.
  const [anterior, setAnterior] = useState(aberta);
  if (aberta !== anterior) {
    setAnterior(aberta);
    if (aberta) {
      setCampos(camposDoLead(lead));
      setErros({});
      setGeral(null);
      setExistente(null);
    }
  }

  const mudar = (campo: keyof CamposDoLead, valor: string) => {
    setCampos((atual) => ({ ...atual, [campo]: valor }));
    setErros((atual) => (atual[campo] ? { ...atual, [campo]: undefined } : atual));
    if (campo === "telefone") setExistente(null);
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
    setExistente(null);
    const { erros: novos, dados } = validarEdicao(campos, lead, { ufsValidas: ufs });
    setErros(novos);
    if (!dados) {
      const primeiro = (Object.keys(novos) as (keyof CamposDoLead)[])[0];
      if (primeiro) focar(primeiro);
      return;
    }
    if (Object.keys(dados).length === 0) {
      aoFechar();
      return;
    }
    try {
      await atualizar.mutateAsync({ id: lead.id, data: dados });
      await aposGravar(lead.id);
      aoFechar();
    } catch (e) {
      const onde = alvoDaRecusaDaEdicao(codigoDoErro(e));
      const mensagem = mensagemDoErro(e);
      if (onde === "telefone") {
        setErros({ telefone: mensagem });
        if (codigoDoErro(e) === "lead_ja_existe") setExistente(idDoLeadExistente(e));
        focar("telefone");
      } else {
        setGeral(mensagem);
        focar("geral");
      }
    }
  }

  const idDoFormulario = `dados-lead-${lead.id}`;
  return (
    <Folha
      aberta={aberta}
      aoMudar={(a) => !a && !ocupado && aoFechar()}
      titulo="Editar dados do lead"
      rodape={
        <>
          <Botao variante="secundario" onClick={aoFechar} disabled={ocupado}>
            Cancelar
          </Botao>
          <Botao type="submit" form={idDoFormulario} ocupado={ocupado}>
            Salvar
          </Botao>
        </>
      }
    >
      <form id={idDoFormulario} className="lead-formulario" onSubmit={enviar} noValidate>
        {geral && (
          <p ref={guardar("geral")} className="lead-aviso" data-tom="vermelho" role="alert" tabIndex={-1}>
            {geral}
          </p>
        )}
        <Campo
          ref={guardar("nome")}
          rotulo="Nome"
          value={campos.nome}
          erro={erros.nome}
          onChange={(e) => mudar("nome", e.target.value)}
          autoComplete="off"
        />
        <Campo
          ref={guardar("telefone")}
          rotulo="Telefone (com DDD)"
          type="tel"
          inputMode="tel"
          value={campos.telefone}
          erro={erros.telefone}
          onChange={(e) => mudar("telefone", mascararTelefone(e.target.value))}
          autoComplete="off"
        />
        {existente !== null && (
          <Link href={`/leads/${existente}`} className="lead-link" onClick={aoFechar}>
            Abrir o lead que já tem este telefone
          </Link>
        )}
        <Campo
          ref={guardar("empresa")}
          rotulo="Empresa"
          value={campos.empresa}
          erro={erros.empresa}
          onChange={(e) => mudar("empresa", e.target.value)}
          autoComplete="off"
        />
        <div className="lead-duas">
          <CampoSelecao
            ref={guardar("tipo")}
            rotulo="Tipo de cliente"
            vazio="Não informado"
            value={campos.tipo}
            onChange={(e) => mudar("tipo", e.target.value)}
            opcoes={[
              { valor: "CPF", rotulo: "Pessoa física (CPF)" },
              { valor: "CNPJ", rotulo: "Pessoa jurídica (CNPJ)" },
            ]}
          />
          <Campo
            ref={guardar("documento")}
            rotulo="CPF ou CNPJ"
            inputMode="numeric"
            value={campos.documento}
            erro={erros.documento}
            onChange={(e) => mudar("documento", e.target.value)}
            autoComplete="off"
          />
        </div>
        <div className="lead-duas">
          <CampoSelecao
            ref={guardar("uf")}
            rotulo="UF"
            vazio="Não informada"
            value={campos.uf}
            erro={erros.uf}
            onChange={(e) => mudar("uf", e.target.value)}
            opcoes={ufs.map((u) => ({ valor: u, rotulo: u }))}
          />
          <Campo
            ref={guardar("cidade")}
            rotulo="Cidade"
            value={campos.cidade}
            erro={erros.cidade}
            onChange={(e) => mudar("cidade", e.target.value)}
            autoComplete="off"
          />
        </div>
        <Campo
          ref={guardar("distribuidora")}
          rotulo="Distribuidora de energia"
          value={campos.distribuidora}
          erro={erros.distribuidora}
          onChange={(e) => mudar("distribuidora", e.target.value)}
          autoComplete="off"
        />
        <Campo
          ref={guardar("valorDaConta")}
          rotulo="Valor médio da conta (R$)"
          inputMode="decimal"
          value={campos.valorDaConta}
          erro={erros.valorDaConta}
          onChange={(e) => mudar("valorDaConta", e.target.value)}
          placeholder="1.234,56"
          autoComplete="off"
        />
        <CampoTextoLongo
          ref={guardar("observacoes")}
          rotulo="Observações"
          rows={4}
          value={campos.observacoes}
          erro={erros.observacoes}
          onChange={(e) => mudar("observacoes", e.target.value)}
        />
      </form>
    </Folha>
  );
}

function Dado({ rotulo, valor, largo }: { rotulo: string; valor: string | null | undefined; largo?: boolean }) {
  return (
    <div className="lead-dado" data-largo={largo ? "" : undefined}>
      <dt>{rotulo}</dt>
      <dd>{valor && valor.trim() ? valor : "—"}</dd>
    </div>
  );
}

const SEGMENTOS: Record<string, string> = { farmacia: "Farmácia", clinica: "Clínica", mercado: "Mercado", outro: "Outro" };

/** Os dados do lead; quem pode editar (administrador e vendedor) abre a folha de edição. */
export function Dados({ lead }: { lead: LeadDetail }) {
  const { perfil, somenteLeitura } = useSessao();
  const [editando, setEditando] = useState(false);
  const podeEditar = pode(perfil, "lead.editar");

  const local = [lead.city, lead.state].filter(Boolean).join(" / ");

  return (
    <Cartao
      titulo="Dados"
      acoes={
        podeEditar && (
          <Botao
            variante="secundario"
            icone={<Pencil size={16} aria-hidden="true" />}
            onClick={() => setEditando(true)}
            disabled={somenteLeitura}
            title={somenteLeitura ? DICA_SOMENTE_LEITURA : undefined}
          >
            Editar
          </Botao>
        )
      }
    >
      <dl className="lead-dados">
        <Dado rotulo="Telefone" valor={telefone(lead.phone)} />
        <Dado rotulo="Empresa" valor={lead.company} />
        <Dado rotulo="Tipo de cliente" valor={lead.customerType === "CPF" ? "Pessoa física (CPF)" : lead.customerType === "CNPJ" ? "Pessoa jurídica (CNPJ)" : null} />
        <Dado rotulo="CPF ou CNPJ" valor={documentoParaExibir(lead)} />
        <Dado rotulo="Cidade / UF" valor={local} />
        <Dado rotulo="Distribuidora" valor={lead.distributor} />
        <Dado rotulo="Valor médio da conta" valor={typeof lead.averageBill === "number" ? dinheiro(lead.averageBill) : null} />
        <Dado rotulo="Segmento" valor={lead.segment ? (SEGMENTOS[lead.segment] ?? lead.segment) : null} />
        <Dado rotulo="Origem" valor={lead.origem} />
        <Dado rotulo="Cadastrado em" valor={dataHora(lead.createdAt)} />
        <Dado rotulo="Observações" valor={lead.notes} largo />
      </dl>
      {podeEditar && <FolhaDeDados lead={lead} aberta={editando} aoFechar={() => setEditando(false)} />}
    </Cartao>
  );
}
