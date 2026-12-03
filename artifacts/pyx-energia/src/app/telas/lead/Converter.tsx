import { useState, type FormEvent } from "react";
import { Link } from "wouter";
import {
  getListEntidadesFaturadorasQueryKey,
  useConverterLeadEmCliente,
  useListEntidadesFaturadoras,
  type LeadDetail,
} from "@workspace/api-client-react";
import { Botao, Campo, CampoSelecao, Cartao, Folha } from "../../componentes";
import { codigoDoErro, mensagemDoErro } from "../../lib/erros";
import { pode } from "../../lib/permissoes";
import { DICA_SOMENTE_LEITURA } from "../../lib/somenteLeitura";
import { useSessao } from "../../sessao/Sessao";
import {
  alvoDaRecusaDaConversao,
  camposIniciaisDaConversao,
  motivoDeNaoConverter,
  podeConverter,
  validarConversao,
  type CamposDaConversao,
  type ErrosDaConversao,
} from "./conversao";
import { useAposGravar } from "./useAposGravar";
import { useFoco } from "../../lib/useFoco";
import { useEnvioUnico } from "../../lib/useEnvioUnico";

type Alvo = keyof CamposDaConversao | "geral";

interface FolhaDeConversaoProps {
  lead: Pick<LeadDetail, "id" | "name" | "cpfCnpj">;
  aberta: boolean;
  aoFechar: () => void;
  /** Chamada depois de criado o cliente (com o id dele). */
  aoConverter?: (clienteId: number) => void;
}

/**
 * Folha de converter lead em cliente: nome, CPF/CNPJ, e-mail e (havendo mais de uma) a entidade
 * faturadora. O que sobrar em branco vem do lead. As recusas do servidor aparecem junto do campo
 * (documento, entidade) ou no topo (limite de clientes do plano).
 */
export function FolhaDeConversao({ lead, aberta, aoFechar, aoConverter }: FolhaDeConversaoProps) {
  const converter = useConverterLeadEmCliente();
  const { aposGravar } = useAposGravar();
  const { guardar, focar } = useFoco<Alvo>();
  const entidades = useListEntidadesFaturadoras({
    query: { queryKey: getListEntidadesFaturadorasQueryKey(), enabled: aberta },
  });
  const [campos, setCampos] = useState<CamposDaConversao>(() => camposIniciaisDaConversao(lead));
  const [erros, setErros] = useState<ErrosDaConversao>({});
  const [geral, setGeral] = useState<string | null>(null);

  const [anterior, setAnterior] = useState(aberta);
  if (aberta !== anterior) {
    setAnterior(aberta);
    if (aberta) {
      setCampos(camposIniciaisDaConversao(lead));
      setErros({});
      setGeral(null);
    }
  }

  const mudar = (campo: keyof CamposDaConversao, valor: string) => {
    setCampos((atual) => ({ ...atual, [campo]: valor }));
    setErros((atual) => (atual[campo] ? { ...atual, [campo]: undefined } : atual));
  };

  // Com uma só entidade (a da própria empresa) não há o que escolher: o servidor usa a dela.
  const opcoesDeEntidade = entidades.data && entidades.data.length > 1 ? entidades.data : [];

  // A trava cobre a gravação e o recarregamento depois dela: a folha só reabilita no fim.
  const envioUnico = useEnvioUnico(gravar);
  const ocupado = envioUnico.ocupado;

  function enviar(evento: FormEvent) {
    evento.preventDefault();
    void envioUnico.enviar();
  }

  async function gravar() {
    setGeral(null);
    const { erros: novos, dados } = validarConversao(campos, lead.cpfCnpj);
    setErros(novos);
    if (!dados) {
      const primeiro = (Object.keys(novos) as (keyof CamposDaConversao)[])[0];
      if (primeiro) focar(primeiro);
      return;
    }
    try {
      const cliente = await converter.mutateAsync({ id: lead.id, data: dados });
      await aposGravar(lead.id, { clientes: true });
      aoConverter?.(cliente.id);
      aoFechar();
    } catch (e) {
      const alvo = alvoDaRecusaDaConversao(codigoDoErro(e), { seletorDeEntidade: opcoesDeEntidade.length > 0 });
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

  const idDoFormulario = `converter-lead-${lead.id}`;

  return (
    <Folha
      aberta={aberta}
      aoMudar={(a) => !a && !ocupado && aoFechar()}
      titulo="Converter em cliente"
      descricao="Confira os dados que vão para o cadastro do cliente. O histórico do lead continua na ficha dele."
      rodape={
        <>
          <Botao variante="secundario" onClick={aoFechar} disabled={ocupado}>
            Cancelar
          </Botao>
          <Botao type="submit" form={idDoFormulario} ocupado={ocupado}>
            Converter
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
          rotulo="Nome do cliente"
          value={campos.nome}
          erro={erros.nome}
          onChange={(e) => mudar("nome", e.target.value)}
          autoComplete="off"
        />
        <Campo
          ref={guardar("cpfCnpj")}
          rotulo="CPF ou CNPJ"
          inputMode="numeric"
          value={campos.cpfCnpj}
          erro={erros.cpfCnpj}
          onChange={(e) => mudar("cpfCnpj", e.target.value)}
          autoComplete="off"
        />
        <Campo
          ref={guardar("email")}
          rotulo="E-mail (opcional)"
          type="email"
          inputMode="email"
          value={campos.email}
          erro={erros.email}
          onChange={(e) => mudar("email", e.target.value)}
          autoComplete="off"
        />
        {opcoesDeEntidade.length > 0 && (
          <CampoSelecao
            ref={guardar("entidadeId")}
            rotulo="Entidade faturadora"
            vazio="A própria empresa (padrão)"
            value={campos.entidadeId}
            erro={erros.entidadeId}
            onChange={(e) => mudar("entidadeId", e.target.value)}
            opcoes={opcoesDeEntidade.map((en) => ({ valor: String(en.id), rotulo: en.nome }))}
          />
        )}
      </form>
    </Folha>
  );
}

/**
 * Seção "Cliente": o botão de converter (administrador, quando a etapa permite) ou o link para a
 * ficha do cliente. Quem não converte (vendedor) só vê que o lead já é cliente, sem o link.
 */
export function Converter({ lead }: { lead: LeadDetail }) {
  const { perfil, somenteLeitura } = useSessao();
  const [aberta, setAberta] = useState(false);
  const [recemConvertido, setRecemConvertido] = useState(false);
  const administrador = pode(perfil, "lead.converter");

  if (lead.clienteId !== null) {
    return (
      <Cartao titulo="Cliente">
        {recemConvertido && (
          <p className="lead-aviso" data-tom="verde" role="status" style={{ marginBottom: 12 }}>
            Lead convertido em cliente.
            {administrador && lead.etapa !== "cliente_ativo" ? " Agora você já pode mover o lead para Cliente ativo." : ""}
          </p>
        )}
        <p style={{ marginBottom: 4 }}>Este lead já é cliente.</p>
        {/* O vendedor só abre a ficha de cliente da própria carteira, e a API não diz se este é:
            o link fica só para o administrador (sem link que leve a "não encontrado"). */}
        {administrador && (
          <Link href={`/clientes/${lead.clienteId}`} className="lead-link">
            Abrir a ficha do cliente
          </Link>
        )}
      </Cartao>
    );
  }

  if (!administrador) return null;

  const motivo = motivoDeNaoConverter(lead);
  return (
    <Cartao titulo="Cliente">
      {motivo ? (
        <p className="lead-nota">{motivo}</p>
      ) : (
        <>
          <p style={{ marginBottom: 12 }}>
            Transforme este lead em cliente para cadastrar as unidades e poder marcá-lo como Cliente ativo.
          </p>
          <Botao
            onClick={() => setAberta(true)}
            disabled={somenteLeitura || !podeConverter(lead)}
            title={somenteLeitura ? DICA_SOMENTE_LEITURA : undefined}
          >
            Converter em cliente
          </Botao>
        </>
      )}
      <FolhaDeConversao
        lead={lead}
        aberta={aberta}
        aoFechar={() => setAberta(false)}
        aoConverter={() => setRecemConvertido(true)}
      />
    </Cartao>
  );
}
