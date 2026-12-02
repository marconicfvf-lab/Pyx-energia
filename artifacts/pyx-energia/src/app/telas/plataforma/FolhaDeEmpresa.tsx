import { useEffect, useRef, useState, type FormEvent } from "react";
import { Check, Copy, MessageCircle } from "lucide-react";
import { useCreatePlataformaEmpresa, type EmpresaCriada, type Plano } from "@workspace/api-client-react";
import { Aviso, Botao, Campo, CampoSelecao, Folha } from "../../componentes";
import { copiarComPlanoB } from "../../lib/copiar";
import { codigoDoErro, mensagemDoErro } from "../../lib/erros";
import { data } from "../../lib/formato";
import { useEnvioUnico } from "../../lib/useEnvioUnico";
import { linkDoConviteNoWhatsapp } from "../equipe/equipe";
import { useFoco } from "../../lib/useFoco";
import {
  alvoDaRecusaDaEmpresa,
  CAMPOS_VAZIOS_DA_EMPRESA,
  mensagemDaRecusaDaEmpresa,
  sugerirSlug,
  validarEmpresaNova,
  type CamposDaEmpresa,
  type ErrosDaEmpresa,
} from "./empresas";
import { useAposGravarPlataforma } from "./useAposGravarPlataforma";

type Alvo = keyof CamposDaEmpresa | "geral";

interface FolhaDeEmpresaProps {
  aberta: boolean;
  aoFechar: () => void;
  planos: Plano[];
}

/** Depois de criar: o que foi criado e o próximo passo (o convite do primeiro administrador). */
function EmpresaCriadaNaTela({ criada, email }: { criada: EmpresaCriada; email: string }) {
  const campo = useRef<HTMLInputElement>(null);
  const [aviso, setAviso] = useState<"copiado" | "selecionado" | null>(null);
  const temporizador = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(temporizador.current), []);
  const { empresa, convite } = criada;

  async function copiar() {
    if (!convite.link) return;
    const resultado = await copiarComPlanoB(convite.link, {
      escrever: navigator.clipboard?.writeText ? (t) => navigator.clipboard.writeText(t) : undefined,
      selecionar: () => {
        campo.current?.focus();
        campo.current?.select();
      },
    });
    setAviso(resultado);
    window.clearTimeout(temporizador.current);
    if (resultado === "copiado") temporizador.current = window.setTimeout(() => setAviso(null), 4000);
  }

  return (
    <div className="adm-pilha">
      <p>
        <strong>{empresa.nome}</strong> foi criada, no plano {empresa.plano.nome}, com o identificador{" "}
        <strong>{empresa.slug}</strong>, ativa e sem vencimento de assinatura.
      </p>
      <p>
        <strong>Próximo passo:</strong> a pessoa <strong>{email}</strong> precisa entrar para ser a administradora. Um convite
        como administradora já está registrado e vale até {data(convite.expiraEm)}. Você não é membro desta empresa: ela
        e a equipe dela se organizam depois pela tela Equipe, que só a administradora da própria empresa abre.
      </p>
      {convite.link ? (
        <>
          <Campo
            ref={campo}
            rotulo="Link do convite"
            value={convite.link}
            readOnly
            onFocus={(e) => e.currentTarget.select()}
            ajuda="A pessoa abre o link, cria o acesso com este e-mail e já entra na empresa."
          />
          <div className="adm-acoes">
            <Botao onClick={() => void copiar()} icone={aviso === "copiado" ? <Check size={18} aria-hidden="true" /> : <Copy size={18} aria-hidden="true" />}>
              Copiar
            </Botao>
            <a
              className="app-botao"
              data-variante="secundario"
              href={linkDoConviteNoWhatsapp({ link: convite.link, empresa: empresa.nome })}
              target="_blank"
              rel="noopener noreferrer"
            >
              <MessageCircle size={18} aria-hidden="true" />
              <span>Mandar pelo WhatsApp</span>
            </a>
          </div>
          <p role="status" className="adm-nota">
            {aviso === "copiado" && <strong>Copiado.</strong>}
            {aviso === "selecionado" &&
              "Não deu para copiar sozinho: o link ficou selecionado. Copie pelo menu do aparelho (segure o dedo sobre o campo) ou use o WhatsApp."}
          </p>
        </>
      ) : (
        <Aviso titulo="Nenhum link foi gerado para este convite.">
          O convite ficou registrado, mas o endereço para a pessoa entrar não veio do serviço de acesso (no ambiente de
          desenvolvimento isso é normal; em produção quer dizer que o serviço não respondeu e a plataforma não tem outra
          rota para reenviar). Quando a pessoa criar o acesso com o e-mail {email}, o convite a coloca na empresa como
          administradora.
        </Aviso>
      )}
    </div>
  );
}

/** Nova empresa: cria a empresa e convida o primeiro administrador. Ao criar, a mesma folha mostra o próximo passo. */
export function FolhaDeEmpresa({ aberta, aoFechar, planos }: FolhaDeEmpresaProps) {
  const criar = useCreatePlataformaEmpresa();
  const { aposEmpresaNova } = useAposGravarPlataforma();
  const { guardar, focar } = useFoco<Alvo>();
  const [campos, setCampos] = useState<CamposDaEmpresa>(CAMPOS_VAZIOS_DA_EMPRESA);
  const [slugEditado, setSlugEditado] = useState(false);
  const [erros, setErros] = useState<ErrosDaEmpresa>({});
  const [geral, setGeral] = useState<string | null>(null);
  const [criada, setCriada] = useState<{ resultado: EmpresaCriada; email: string } | null>(null);

  const [anterior, setAnterior] = useState(aberta);
  if (aberta !== anterior) {
    setAnterior(aberta);
    if (aberta) {
      setCampos(CAMPOS_VAZIOS_DA_EMPRESA);
      setSlugEditado(false);
      setErros({});
      setGeral(null);
      setCriada(null);
    }
  }

  const { enviar, ocupado } = useEnvioUnico(async (dados: NonNullable<ReturnType<typeof validarEmpresaNova>["dados"]>) => {
    const resultado = await criar.mutateAsync({ data: dados });
    await aposEmpresaNova();
    return resultado;
  });

  async function submeter(evento: FormEvent) {
    evento.preventDefault();
    setGeral(null);
    const lido = validarEmpresaNova(campos);
    setErros(lido.erros);
    if (!lido.dados) {
      focar((["nome", "slug", "planoId", "administradorEmail"] as const).find((c) => lido.erros[c]) ?? "geral");
      return;
    }
    try {
      const resultado = await enviar(lido.dados);
      if (resultado) setCriada({ resultado, email: lido.dados.administradorEmail });
    } catch (e) {
      const codigo = codigoDoErro(e);
      const mensagem = mensagemDaRecusaDaEmpresa(codigo, mensagemDoErro(e));
      const alvo = alvoDaRecusaDaEmpresa(codigo);
      if (alvo === "slug") {
        setErros({ slug: mensagem });
        focar("slug");
      } else {
        setGeral(mensagem);
        focar("geral");
      }
    }
  }

  return (
    <Folha
      aberta={aberta}
      aoMudar={(a) => !a && !ocupado && aoFechar()}
      titulo={criada ? "Empresa criada" : "Nova empresa"}
      rodape={
        criada ? (
          <Botao onClick={aoFechar}>Concluir</Botao>
        ) : (
          <>
            <Botao variante="secundario" onClick={aoFechar} disabled={ocupado}>
              Cancelar
            </Botao>
            <Botao type="submit" form="nova-empresa" ocupado={ocupado}>
              Criar empresa
            </Botao>
          </>
        )
      }
    >
      {criada ? (
        <EmpresaCriadaNaTela criada={criada.resultado} email={criada.email} />
      ) : (
        <form id="nova-empresa" className="adm-formulario" onSubmit={submeter} noValidate>
          <p className="adm-nota">
            A empresa nasce ativa, sem vencimento de assinatura, com a marca e as configurações padrão. O primeiro
            administrador recebe um convite.
          </p>
          {geral && (
            <p ref={guardar("geral")} className="adm-aviso" data-tom="vermelho" role="alert" tabIndex={-1}>
              {geral}
            </p>
          )}
          <Campo
            ref={guardar("nome")}
            rotulo="Nome da empresa"
            autoComplete="off"
            value={campos.nome}
            erro={erros.nome}
            onChange={(e) => {
              const nome = e.target.value;
              setCampos((c) => ({ ...c, nome, ...(slugEditado ? {} : { slug: sugerirSlug(nome) }) }));
              setErros((er) => ({ ...er, nome: undefined, ...(slugEditado ? {} : { slug: undefined }) }));
            }}
          />
          <Campo
            ref={guardar("slug")}
            rotulo="Identificador"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            value={campos.slug}
            erro={erros.slug}
            ajuda="Só letras minúsculas, números e hífen. Identifica a empresa no sistema e não dá para mudar depois por aqui."
            onChange={(e) => {
              const slug = e.target.value;
              setSlugEditado(slug !== "");
              setCampos((c) => ({ ...c, slug }));
              setErros((er) => ({ ...er, slug: undefined }));
            }}
          />
          <CampoSelecao
            ref={guardar("planoId")}
            rotulo="Plano"
            vazio="Escolha o plano"
            value={campos.planoId}
            erro={erros.planoId}
            opcoes={planos.map((p) => ({ valor: String(p.id), rotulo: p.nome }))}
            onChange={(e) => {
              setCampos((c) => ({ ...c, planoId: e.target.value }));
              setErros((er) => ({ ...er, planoId: undefined }));
            }}
          />
          <Campo
            ref={guardar("administradorEmail")}
            rotulo="E-mail do primeiro administrador"
            type="email"
            inputMode="email"
            autoComplete="off"
            value={campos.administradorEmail}
            erro={erros.administradorEmail}
            ajuda="Essa pessoa recebe o convite para entrar na empresa como administradora."
            onChange={(e) => {
              setCampos((c) => ({ ...c, administradorEmail: e.target.value }));
              setErros((er) => ({ ...er, administradorEmail: undefined }));
            }}
          />
        </form>
      )}
    </Folha>
  );
}
