import { useEffect, useRef, useState, type FormEvent } from "react";
import { Check, Copy, MessageCircle } from "lucide-react";
import { useCreateConvite, type ConviteCriado, type Perfil } from "@workspace/api-client-react";
import { Aviso, Botao, Campo, CampoSelecao, Folha } from "../../componentes";
import { copiarComPlanoB } from "../../lib/copiar";
import { codigoDoErro, mensagemDoErro } from "../../lib/erros";
import { data } from "../../lib/formato";
import { ROTULO_DO_PERFIL } from "../../lib/permissoes";
import { useEnvioUnico } from "../../lib/useEnvioUnico";
import { useFoco } from "../../lib/useFoco";
import { useSessao } from "../../sessao/Sessao";
import {
  alvoDaRecusaDoConvite,
  CAMPOS_VAZIOS_DO_CONVITE,
  linkDoConviteNoWhatsapp,
  PERFIS_DO_CONVITE,
  PERFIS_SEM_TELAS,
  validarConvite,
  type AlvoDoConvite,
  type CamposDoConvite,
  type ErrosDoConvite,
} from "./equipe";
import { useAposGravarEquipe } from "./useAposGravarEquipe";

interface FolhaDeConviteProps {
  aberta: boolean;
  aoFechar: () => void;
}

/** Depois de criar: o link para copiar ou mandar pelo WhatsApp (quando a API devolve um). */
function ConviteCriadoNaTela({ convite, empresa }: { convite: ConviteCriado; empresa: string }) {
  const campo = useRef<HTMLInputElement>(null);
  const [aviso, setAviso] = useState<"copiado" | "selecionado" | null>(null);
  const temporizador = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(temporizador.current), []);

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
        Convite para <strong>{convite.email}</strong> como {ROTULO_DO_PERFIL[convite.perfil]}. Vale até{" "}
        {data(convite.expiraEm)}.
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
              href={linkDoConviteNoWhatsapp({ link: convite.link, empresa })}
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
          desenvolvimento isso é normal; em produção quer dizer que o serviço não respondeu). Para tentar de novo, convide o
          mesmo e-mail outra vez: o novo convite substitui este.
        </Aviso>
      )}
    </div>
  );
}

/** Novo convite (e-mail e perfil). Ao criar, a mesma folha passa a mostrar o link. */
export function FolhaDeConvite({ aberta, aoFechar }: FolhaDeConviteProps) {
  const { empresa } = useSessao();
  const criar = useCreateConvite();
  const { aposConvite } = useAposGravarEquipe();
  const { guardar, focar } = useFoco<AlvoDoConvite>();
  const [campos, setCampos] = useState<CamposDoConvite>(CAMPOS_VAZIOS_DO_CONVITE);
  const [erros, setErros] = useState<ErrosDoConvite>({});
  const [geral, setGeral] = useState<string | null>(null);
  const [criado, setCriado] = useState<ConviteCriado | null>(null);

  // Cada vez que a folha abre, o formulário volta ao começo.
  const [anterior, setAnterior] = useState(aberta);
  if (aberta !== anterior) {
    setAnterior(aberta);
    if (aberta) {
      setCampos(CAMPOS_VAZIOS_DO_CONVITE);
      setErros({});
      setGeral(null);
      setCriado(null);
    }
  }

  const { enviar, ocupado } = useEnvioUnico(async (dados: { email: string; perfil: Perfil }) => {
    const convite = await criar.mutateAsync({ data: dados });
    await aposConvite();
    return convite;
  });

  async function submeter(evento: FormEvent) {
    evento.preventDefault();
    setGeral(null);
    const resultado = validarConvite(campos);
    setErros(resultado.erros);
    if (!resultado.dados) {
      focar(resultado.erros.email ? "email" : "perfil");
      return;
    }
    try {
      const convite = await enviar(resultado.dados);
      if (convite) setCriado(convite);
    } catch (e) {
      const alvo = alvoDaRecusaDoConvite(codigoDoErro(e));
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

  const semTelas = campos.perfil !== "" && PERFIS_SEM_TELAS.includes(campos.perfil);

  return (
    <Folha
      aberta={aberta}
      aoMudar={(a) => !a && !ocupado && aoFechar()}
      titulo={criado ? "Convite criado" : "Convidar para a equipe"}
      rodape={
        criado ? (
          <Botao onClick={aoFechar}>Concluir</Botao>
        ) : (
          <>
            <Botao variante="secundario" onClick={aoFechar} disabled={ocupado}>
              Cancelar
            </Botao>
            <Botao type="submit" form="novo-convite" ocupado={ocupado}>
              Criar convite
            </Botao>
          </>
        )
      }
    >
      {criado ? (
        <ConviteCriadoNaTela convite={criado} empresa={empresa.nome} />
      ) : (
        <form id="novo-convite" className="adm-formulario" onSubmit={submeter} noValidate>
          {geral && (
            <p ref={guardar("geral")} className="adm-aviso" data-tom="vermelho" role="alert" tabIndex={-1}>
              {geral}
            </p>
          )}
          <Campo
            ref={guardar("email")}
            rotulo="E-mail da pessoa"
            type="email"
            inputMode="email"
            autoComplete="off"
            value={campos.email}
            erro={erros.email}
            onChange={(e) => {
              setCampos((c) => ({ ...c, email: e.target.value }));
              setErros((er) => ({ ...er, email: undefined }));
            }}
          />
          <CampoSelecao
            ref={guardar("perfil")}
            rotulo="Perfil"
            value={campos.perfil}
            erro={erros.perfil}
            opcoes={PERFIS_DO_CONVITE}
            ajuda={
              semTelas
                ? "Neste momento o app ainda não tem telas para este perfil: a pessoa entra e vê um aviso."
                : "O administrador vê e faz tudo; o vendedor trabalha só com os leads dele."
            }
            onChange={(e) => setCampos((c) => ({ ...c, perfil: e.target.value as Perfil }))}
          />
        </form>
      )}
    </Folha>
  );
}
