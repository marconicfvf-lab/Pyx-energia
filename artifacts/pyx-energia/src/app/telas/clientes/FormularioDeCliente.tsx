import { useState, type FormEvent } from "react";
import {
  getListEntidadesFaturadorasQueryKey,
  getListMembrosQueryKey,
  useCreateCliente,
  useListEntidadesFaturadoras,
  useListMembros,
  useUpdateCliente,
  type Cliente,
} from "@workspace/api-client-react";
import { Botao, Campo, CampoSelecao, Folha } from "../../componentes";
import { codigoDoErro, mensagemDoErro } from "../../lib/erros";
import { mascararTelefone } from "../leads/formulario";
import { useFoco } from "../../lib/useFoco";
import { SITUACOES_DO_CLIENTE } from "./apresentacao";
import { mascararEntrada } from "./documento";
import {
  alvoDaRecusaDoCliente,
  camposDoCliente,
  CAMPOS_VAZIOS_DO_CLIENTE,
  opcoesDeResponsavel,
  validarCliente,
  type AlvoDoCliente,
  type CamposDoCliente,
  type ErrosDoCliente,
} from "./formularioDeCliente";
import { useAposGravarCliente } from "./useAposGravarCliente";
import { useEnvioUnico } from "../../lib/useEnvioUnico";

interface FormularioDeClienteProps {
  /** Sem cliente: cadastro novo. Com cliente: edição. */
  cliente?: Cliente;
  aberta: boolean;
  aoFechar: () => void;
  /** Chamada depois de gravado (com o cliente que a API devolveu). */
  aoGravar?: (cliente: Cliente) => void;
}

function camposIniciais(cliente: Cliente | undefined): CamposDoCliente {
  return cliente ? camposDoCliente(cliente) : CAMPOS_VAZIOS_DO_CLIENTE;
}

/**
 * Cadastro e edição do cliente (administrador), numa folha que sobe de baixo no celular. Recusas do
 * servidor: documento, responsável e entidade junto do campo; o limite do plano no topo. O que a
 * pessoa digitou fica, e o foco vai para onde a mensagem apareceu.
 */
export function FormularioDeCliente({ cliente, aberta, aoFechar, aoGravar }: FormularioDeClienteProps) {
  const criar = useCreateCliente();
  const atualizar = useUpdateCliente();
  const { aposGravar } = useAposGravarCliente();
  const { guardar, focar } = useFoco<AlvoDoCliente>();
  const membros = useListMembros({ query: { queryKey: getListMembrosQueryKey(), enabled: aberta } });
  const entidades = useListEntidadesFaturadoras({
    query: { queryKey: getListEntidadesFaturadorasQueryKey(), enabled: aberta },
  });
  const [campos, setCampos] = useState<CamposDoCliente>(() => camposIniciais(cliente));
  const [erros, setErros] = useState<ErrosDoCliente>({});
  const [geral, setGeral] = useState<string | null>(null);

  // Cada vez que a folha abre, os campos voltam ao que o cliente tem agora (ou ficam vazios).
  const [anterior, setAnterior] = useState(aberta);
  if (aberta !== anterior) {
    setAnterior(aberta);
    if (aberta) {
      setCampos(camposIniciais(cliente));
      setErros({});
      setGeral(null);
    }
  }

  const mudar = (campo: keyof CamposDoCliente, valor: string) => {
    setCampos((atual) => ({ ...atual, [campo]: valor }));
    setErros((atual) => (atual[campo] ? { ...atual, [campo]: undefined } : atual));
  };

  const opcoesDeMembro = opcoesDeResponsavel(membros.data ?? [], cliente?.responsavelMembroId ?? null);
  // Com uma só entidade (a da própria empresa) não há o que escolher: o servidor usa a dela.
  const opcoesDeEntidade = entidades.data && entidades.data.length > 1 ? entidades.data : [];
  const seletorDeResponsavel = opcoesDeMembro.length > 0;
  const seletorDeEntidade = opcoesDeEntidade.length > 0;

  // A trava cobre a gravação e o recarregamento depois dela: a folha só reabilita no fim.
  const envioUnico = useEnvioUnico(gravar);
  const ocupado = envioUnico.ocupado;

  function enviar(evento: FormEvent) {
    evento.preventDefault();
    void envioUnico.enviar();
  }

  async function gravar() {
    setGeral(null);
    const resultado = cliente
      ? validarCliente(campos, { modo: "editar", original: cliente })
      : validarCliente(campos, { modo: "criar" });
    setErros(resultado.erros);
    if (!resultado.dados) {
      const primeiro = (Object.keys(resultado.erros) as (keyof CamposDoCliente)[])[0];
      if (primeiro) focar(primeiro);
      return;
    }
    try {
      let gravado: Cliente;
      if (cliente) {
        // Nada mudou: não há o que mandar, a folha só fecha.
        if (Object.keys(resultado.dados).length === 0) {
          aoFechar();
          return;
        }
        gravado = await atualizar.mutateAsync({ id: cliente.id, data: resultado.dados });
      } else {
        gravado = await criar.mutateAsync({ data: resultado.dados as Parameters<typeof criar.mutateAsync>[0]["data"] });
      }
      await aposGravar(gravado.id);
      aoGravar?.(gravado);
      aoFechar();
    } catch (e) {
      const alvo = alvoDaRecusaDoCliente(codigoDoErro(e), { seletorDeResponsavel, seletorDeEntidade });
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

  const idDoFormulario = cliente ? `editar-cliente-${cliente.id}` : "novo-cliente";

  return (
    <Folha
      aberta={aberta}
      aoMudar={(a) => !a && !ocupado && aoFechar()}
      titulo={cliente ? "Editar cliente" : "Novo cliente"}
      descricao={
        cliente
          ? undefined
          : "Cadastre quem já fechou contrato. Para quem ainda é lead, use Converter em cliente na ficha do lead."
      }
      rodape={
        <>
          <Botao variante="secundario" onClick={aoFechar} disabled={ocupado}>
            Cancelar
          </Botao>
          <Botao type="submit" form={idDoFormulario} ocupado={ocupado}>
            {cliente ? "Salvar" : "Cadastrar"}
          </Botao>
        </>
      }
    >
      <form id={idDoFormulario} className="cli-formulario" onSubmit={enviar} noValidate>
        {geral && (
          <p ref={guardar("geral")} className="cli-aviso" data-tom="vermelho" role="alert" tabIndex={-1}>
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
          onChange={(e) => mudar("cpfCnpj", mascararEntrada(e.target.value))}
          autoComplete="off"
        />
        <div className="cli-duas">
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
          <Campo
            ref={guardar("telefone")}
            rotulo="Telefone (opcional)"
            type="tel"
            inputMode="tel"
            value={campos.telefone}
            erro={erros.telefone}
            onChange={(e) => mudar("telefone", mascararTelefone(e.target.value))}
            autoComplete="off"
          />
        </div>
        {seletorDeResponsavel && (
          <CampoSelecao
            ref={guardar("responsavelId")}
            rotulo="Responsável"
            vazio="Sem responsável"
            value={campos.responsavelId}
            erro={erros.responsavelId}
            onChange={(e) => mudar("responsavelId", e.target.value)}
            opcoes={opcoesDeMembro.map((o) => ({ valor: o.valor, rotulo: o.rotulo }))}
          />
        )}
        {seletorDeEntidade && (
          <CampoSelecao
            ref={guardar("entidadeId")}
            rotulo="Entidade faturadora"
            vazio={cliente ? undefined : "A própria empresa (padrão)"}
            value={campos.entidadeId}
            erro={erros.entidadeId}
            onChange={(e) => mudar("entidadeId", e.target.value)}
            opcoes={opcoesDeEntidade.map((en) => ({ valor: String(en.id), rotulo: en.nome }))}
          />
        )}
        {cliente && (
          <CampoSelecao
            ref={guardar("situacao")}
            rotulo="Situação"
            value={campos.situacao}
            erro={erros.situacao}
            onChange={(e) => mudar("situacao", e.target.value)}
            opcoes={SITUACOES_DO_CLIENTE.map((s) => ({ valor: s.id, rotulo: s.rotulo }))}
            ajuda="Reativar um cliente inativo conta de novo no limite de clientes do plano."
          />
        )}
      </form>
    </Folha>
  );
}
