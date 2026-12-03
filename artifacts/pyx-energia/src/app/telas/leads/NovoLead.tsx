import { useState, type FormEvent } from "react";
import { Link, useLocation } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import {
  BrazilState,
  getGetLeadsResumoQueryKey,
  getListLeadsQueryKey,
  useCadastrarLead,
} from "@workspace/api-client-react";
import { Botao, BotaoLink, Campo, CampoSelecao, CampoTextoLongo, Pagina } from "../../componentes";
import { codigoDoErro, idDoLeadExistente, mensagemDoErro } from "../../lib/erros";
import { pode } from "../../lib/permissoes";
import { DICA_SOMENTE_LEITURA } from "../../lib/somenteLeitura";
import { useSessao } from "../../sessao/Sessao";
import {
  mascararTelefone,
  validarCadastro,
  type CamposDoCadastro,
  type ErrosDoCadastro,
} from "./formulario";
import "./leads.css";
import { useEnvioUnico } from "../../lib/useEnvioUnico";
import { useFoco } from "../../lib/useFoco";

const VAZIO: CamposDoCadastro = {
  nome: "",
  telefone: "",
  origem: "",
  tipo: "",
  documento: "",
  empresa: "",
  uf: "",
  cidade: "",
  valorDaConta: "",
  observacao: "",
};

const TODAS_AS_UFS: readonly string[] = Object.values(BrazilState);

const TEXTO_CONTATO_EM_ATENDIMENTO = "Este contato já está em atendimento na empresa. O administrador foi avisado.";

type Alvo = keyof CamposDoCadastro | "aviso";

export default function NovoLead({ titulo }: { titulo: string }) {
  const { perfil, somenteLeitura, configuracoes } = useSessao();
  // Lead cadastrado pelo vendedor já nasce dele, com a origem dele (o servidor decide): só quem
  // escolhe o responsável escolhe também a origem.
  const administrador = pode(perfil, "lead.responsavel");
  const [, navegar] = useLocation();
  const cliente = useQueryClient();
  const cadastrar = useCadastrarLead();

  const [campos, setCampos] = useState<CamposDoCadastro>(VAZIO);
  const [erros, setErros] = useState<ErrosDoCadastro>({});
  const [aviso, setAviso] = useState<{ tom: "ambar" | "vermelho"; texto: string } | null>(null);
  const [leadExistente, setLeadExistente] = useState<number | null>(null);
  const { guardar, focar } = useFoco<Alvo>();

  const ufsDaEmpresa = configuracoes.estadosAtendidos;
  const ufsValidas = ufsDaEmpresa && ufsDaEmpresa.length > 0 ? ufsDaEmpresa : TODAS_AS_UFS;

  const mudar = (campo: keyof CamposDoCadastro, valor: string) => {
    setCampos((atual) => ({ ...atual, [campo]: valor }));
    setErros((atual) => {
      if (!atual[campo]) return atual;
      const { [campo]: _tirado, ...resto } = atual;
      return resto;
    });
    if (campo === "telefone") setLeadExistente(null);
    if (campo === "telefone" || campo === "origem") setAviso(null);
  };

  // A trava cobre a gravação e o recarregamento depois dela (até sair para a ficha).
  const envioUnico = useEnvioUnico(gravar);
  const ocupado = envioUnico.ocupado;

  function enviar(evento: FormEvent) {
    evento.preventDefault();
    void envioUnico.enviar();
  }

  async function gravar() {
    if (somenteLeitura) return;
    setAviso(null);
    setLeadExistente(null);

    const { erros: conferidos, dados } = validarCadastro(campos, { administrador, ufsValidas });
    if (!dados) {
      setErros(conferidos);
      const ordem: Alvo[] = ["nome", "telefone", "origem", "tipo", "documento", "empresa", "uf", "cidade", "valorDaConta", "observacao"];
      focar(ordem.find((c) => c !== "aviso" && conferidos[c]) ?? "nome");
      return;
    }
    setErros({});

    try {
      const lead = await cadastrar.mutateAsync({ data: dados });
      await Promise.all([
        cliente.invalidateQueries({ queryKey: getListLeadsQueryKey() }),
        cliente.invalidateQueries({ queryKey: getGetLeadsResumoQueryKey() }),
      ]);
      navegar(`/leads/${lead.id}`);
    } catch (erro) {
      // O formulário continua como está; a recusa aparece junto do campo que a causou.
      const codigo = codigoDoErro(erro);
      if (codigo === "telefone_invalido") {
        setErros({ telefone: mensagemDoErro(erro) });
        focar("telefone");
      } else if (codigo === "origem_invalida") {
        setErros({ origem: mensagemDoErro(erro) });
        focar("origem");
      } else if (codigo === "lead_ja_existe") {
        setErros({ telefone: mensagemDoErro(erro) });
        setLeadExistente(idDoLeadExistente(erro));
        focar("telefone");
      } else if (codigo === "contato_em_atendimento") {
        setAviso({ tom: "ambar", texto: TEXTO_CONTATO_EM_ATENDIMENTO });
        focar("aviso");
      } else {
        setAviso({ tom: "vermelho", texto: mensagemDoErro(erro) });
        focar("aviso");
      }
    }
  }

  return (
    <Pagina titulo={titulo}>
      <form className="leads-form" onSubmit={enviar} noValidate aria-label="Cadastro de lead">
        {somenteLeitura && (
          <p className="leads-aviso" data-tom="ambar" role="status">
            {DICA_SOMENTE_LEITURA} Fale com o administrador da empresa.
          </p>
        )}
        {aviso && (
          <p className="leads-aviso" data-tom={aviso.tom} role="alert" tabIndex={-1} ref={guardar("aviso")}>
            {aviso.texto}
          </p>
        )}

        <fieldset disabled={somenteLeitura}>
          <legend>Contato</legend>
          <Campo
            ref={guardar("nome")}
            rotulo="Nome"
            value={campos.nome}
            onChange={(e) => mudar("nome", e.target.value)}
            erro={erros.nome}
            autoComplete="off"
            autoCapitalize="words"
            maxLength={200}
            required
          />
          <div className="app-pilha" style={{ gap: 0 }}>
            <Campo
              ref={guardar("telefone")}
              rotulo="Telefone"
              type="tel"
              inputMode="tel"
              autoComplete="off"
              placeholder="(81) 99999-0001"
              value={campos.telefone}
              onChange={(e) => mudar("telefone", mascararTelefone(e.target.value))}
              erro={erros.telefone}
              ajuda={erros.telefone ? undefined : "Com DDD. Pode digitar do jeito que preferir."}
              required
            />
            {leadExistente !== null && (
              <Link href={`/leads/${leadExistente}`} className="leads-link-existente">
                Abrir o lead
              </Link>
            )}
          </div>
          {administrador && (
            <CampoSelecao
              ref={guardar("origem")}
              rotulo="Origem"
              vazio="Escolha a origem"
              opcoes={configuracoes.origensLead.map((o) => ({ valor: o, rotulo: o }))}
              value={campos.origem}
              onChange={(e) => mudar("origem", e.target.value)}
              erro={erros.origem}
              required
            />
          )}
        </fieldset>

        <fieldset disabled={somenteLeitura}>
          <legend>Sobre o cliente</legend>
          <div className="leads-form-linha" data-duas="">
            <CampoSelecao
              ref={guardar("tipo")}
              rotulo="Tipo"
              vazio="Não informado"
              opcoes={[
                { valor: "CPF", rotulo: "Pessoa física (CPF)" },
                { valor: "CNPJ", rotulo: "Empresa (CNPJ)" },
              ]}
              value={campos.tipo}
              onChange={(e) => mudar("tipo", e.target.value)}
            />
            <Campo
              ref={guardar("documento")}
              rotulo={campos.tipo === "CNPJ" ? "CNPJ" : campos.tipo === "CPF" ? "CPF" : "CPF ou CNPJ"}
              inputMode="numeric"
              autoComplete="off"
              value={campos.documento}
              onChange={(e) => mudar("documento", e.target.value)}
              erro={erros.documento}
              maxLength={30}
            />
          </div>
          <Campo
            ref={guardar("empresa")}
            rotulo="Empresa"
            autoComplete="off"
            value={campos.empresa}
            onChange={(e) => mudar("empresa", e.target.value)}
            erro={erros.empresa}
            maxLength={200}
          />
          <div className="leads-form-linha" data-duas="">
            {ufsDaEmpresa && ufsDaEmpresa.length > 0 ? (
              <CampoSelecao
                ref={guardar("uf")}
                rotulo="UF"
                vazio="Escolha"
                opcoes={ufsDaEmpresa.map((u) => ({ valor: u, rotulo: u }))}
                value={campos.uf}
                onChange={(e) => mudar("uf", e.target.value)}
                erro={erros.uf}
              />
            ) : (
              <Campo
                ref={guardar("uf")}
                rotulo="UF"
                autoComplete="off"
                autoCapitalize="characters"
                maxLength={2}
                placeholder="PE"
                value={campos.uf}
                onChange={(e) => mudar("uf", e.target.value.toUpperCase())}
                erro={erros.uf}
              />
            )}
            <Campo
              ref={guardar("cidade")}
              rotulo="Cidade"
              autoComplete="off"
              value={campos.cidade}
              onChange={(e) => mudar("cidade", e.target.value)}
              erro={erros.cidade}
              maxLength={120}
            />
          </div>
          <Campo
            ref={guardar("valorDaConta")}
            rotulo="Valor da conta de luz (R$)"
            inputMode="decimal"
            autoComplete="off"
            placeholder="1.234,56"
            value={campos.valorDaConta}
            onChange={(e) => mudar("valorDaConta", e.target.value)}
            erro={erros.valorDaConta}
          />
          <CampoTextoLongo
            ref={guardar("observacao")}
            rotulo="Observação"
            value={campos.observacao}
            onChange={(e) => mudar("observacao", e.target.value)}
            erro={erros.observacao}
            maxLength={5000}
          />
        </fieldset>

        <div className="leads-form-acoes">
          <BotaoLink para="/leads" variante="secundario">
            Cancelar
          </BotaoLink>
          <Botao
            type="submit"
            ocupado={ocupado}
            disabled={somenteLeitura}
            title={somenteLeitura ? DICA_SOMENTE_LEITURA : undefined}
          >
            Cadastrar lead
          </Botao>
        </div>
      </form>
    </Pagina>
  );
}
