import { useId, useState, type CSSProperties, type FormEvent } from "react";
import { useUpdateEmpresa, type Marca as MarcaDaEmpresa } from "@workspace/api-client-react";
import { Aviso, Botao, Campo, Cartao, NomeDaMarca } from "../../componentes";
import { codigoDoErro, mensagemDoErro } from "../../lib/erros";
import { DICA_SOMENTE_LEITURA } from "../../lib/somenteLeitura";
import { useEnvioUnico } from "../../lib/useEnvioUnico";
import { useSessao } from "../../sessao/Sessao";
import { variaveisDaMarca } from "../../tema/tema";
import { useFoco } from "../../lib/useFoco";
import {
  avisosDeContraste,
  camposDaMarca,
  LIMITE_DO_NOME,
  marcaCandidata,
  mudouAMarca,
  normalizarCor,
  NOTA_DO_CONTRASTE,
  validarMarca,
  type CamposDaMarca,
  type CorDaMarca,
  type ErrosDaMarca,
} from "./marca";
import { useAposGravarEmpresa } from "./useAposGravarEmpresa";

interface CampoDeCorProps {
  rotulo: string;
  valor: string;
  /** A cor salva: o seletor de cor usa ela enquanto o texto ainda não é uma cor completa. */
  salva: string;
  erro?: string;
  aoMudar: (valor: string) => void;
  campoRef: (el: HTMLElement | null) => void;
}

/** Uma cor: o seletor do sistema e o texto `#RRGGBB`, sempre iguais um ao outro. */
function CampoDeCor({ rotulo, valor, salva, erro, aoMudar, campoRef }: CampoDeCorProps) {
  const idDoSeletor = useId();
  const cor = normalizarCor(valor) ?? salva;
  return (
    <div className="emp-cor">
      <input
        id={idDoSeletor}
        type="color"
        className="emp-cor-seletor"
        aria-label={`Escolher ${rotulo.toLowerCase()}`}
        value={cor.toLowerCase()}
        onChange={(e) => aoMudar(e.target.value.toUpperCase())}
      />
      <Campo
        ref={campoRef as (el: HTMLInputElement | null) => void}
        rotulo={rotulo}
        value={valor}
        erro={erro}
        maxLength={7}
        spellCheck={false}
        autoComplete="off"
        autoCapitalize="characters"
        onChange={(e) => aoMudar(e.target.value)}
      />
    </div>
  );
}

/**
 * A prévia: botão, etiqueta, cartão e a barra de baixo com as cores candidatas, só dentro desta
 * caixa. O resto do app não muda até salvar. A caixa é um `.app` aninhado, então recalcula as
 * cores derivadas (superfície, bordas) a partir das candidatas.
 */
function Previa({ marca }: { marca: MarcaDaEmpresa }) {
  return (
    <div className="app emp-previa" style={variaveisDaMarca(marca) as CSSProperties} aria-hidden="true">
      <div className="emp-previa-menu">
        <NomeDaMarca nome={marca.nomeExibicao} sobrePrimaria />
      </div>
      <div className="emp-previa-corpo">
        <p className="emp-previa-titulo">Título na cor principal</p>
        <p className="adm-nota">Texto secundário sobre o fundo da página.</p>
        <div className="app-cartao">
          <div className="emp-previa-linha">
            <strong>Cartão de exemplo</strong>
            <span className="emp-previa-etiqueta">Etiqueta</span>
          </div>
          <p className="adm-nota">Assim ficam os cartões das listas.</p>
          <div className="emp-previa-linha">
            <span className="app-botao" data-variante="primario">
              Botão principal
            </span>
            <span className="app-botao" data-variante="secundario">
              Secundário
            </span>
          </div>
        </div>
        <div className="emp-previa-barra">
          <span className="app-barra-item" aria-current="page">
            <span className="app-barra-icone">●</span>
            Leads
          </span>
          <span className="app-barra-item">
            <span className="app-barra-icone">●</span>
            Clientes
          </span>
          <span className="app-barra-item">
            <span className="app-barra-icone">●</span>
            Mais
          </span>
        </div>
      </div>
    </div>
  );
}

type Alvo = keyof CamposDaMarca | "geral";

/** Nome de exibição, as três cores e a prévia ao vivo. Salvar muda o app inteiro, sem recarregar. */
export function Marca() {
  const { empresa, somenteLeitura } = useSessao();
  const salva = empresa.marca;
  const atualizar = useUpdateEmpresa();
  const { aposAjustes } = useAposGravarEmpresa();
  const { guardar, focar } = useFoco<Alvo>();
  const [campos, setCampos] = useState<CamposDaMarca>(() => camposDaMarca(salva));
  const [erros, setErros] = useState<ErrosDaMarca>({});
  const [geral, setGeral] = useState<string | null>(null);
  const [gravada, setGravada] = useState(false);

  const { enviar, ocupado } = useEnvioUnico(async (marca: MarcaDaEmpresa) => {
    await atualizar.mutateAsync({ data: { marca } });
    await aposAjustes();
    return true;
  });

  const candidata = marcaCandidata(campos, salva);
  const contraste = avisosDeContraste(candidata);
  const mudou = mudouAMarca(campos, salva);

  const mudar = (campo: keyof CamposDaMarca, valor: string | boolean) => {
    setCampos((c) => ({ ...c, [campo]: valor }));
    setErros((e) => ({ ...e, [campo]: undefined }));
    setGravada(false);
  };

  async function submeter(evento: FormEvent) {
    evento.preventDefault();
    setGeral(null);
    const resultado = validarMarca(campos);
    setErros(resultado.erros);
    if (!resultado.dados) {
      const primeiro = (Object.keys(resultado.erros) as (keyof CamposDaMarca)[])[0];
      if (primeiro) focar(primeiro);
      return;
    }
    try {
      const feito = await enviar(resultado.dados);
      if (feito) {
        setCampos(camposDaMarca(resultado.dados));
        setGravada(true);
      }
    } catch (e) {
      setGeral(codigoDoErro(e) === "corpo_invalido" ? "O servidor recusou estas cores ou este nome. Confira e tente de novo." : mensagemDoErro(e));
      focar("geral");
    }
  }

  const cores: { campo: CorDaMarca; rotulo: string }[] = [
    { campo: "corPrimaria", rotulo: "Cor principal" },
    { campo: "corFundo", rotulo: "Cor de fundo" },
    { campo: "corDestaque", rotulo: "Cor de destaque" },
  ];

  return (
    <Cartao titulo="Marca">
      <form className="adm-formulario" onSubmit={submeter} noValidate>
        <p className="adm-nota">O nome e as cores aparecem no app de toda a equipe. Ajuste e confira na prévia antes de salvar.</p>
        {geral && (
          <p ref={guardar("geral")} className="adm-aviso" data-tom="vermelho" role="alert" tabIndex={-1}>
            {geral}
          </p>
        )}
        <Campo
          ref={guardar("nomeExibicao")}
          rotulo="Nome de exibição"
          value={campos.nomeExibicao}
          erro={erros.nomeExibicao}
          maxLength={LIMITE_DO_NOME}
          autoComplete="off"
          onChange={(e) => mudar("nomeExibicao", e.target.value)}
        />
        <div className="emp-cores">
          {cores.map(({ campo, rotulo }) => (
            <CampoDeCor
              key={campo}
              rotulo={rotulo}
              valor={campos[campo]}
              salva={salva[campo]}
              erro={erros[campo]}
              campoRef={guardar(campo)}
              aoMudar={(valor) => mudar(campo, valor)}
            />
          ))}
        </div>
        <label className="emp-caixa">
          <input type="checkbox" checked={campos.feitoComPyx} onChange={(e) => mudar("feitoComPyx", e.target.checked)} />
          <span>Mostrar “Feito com PYX” no rodapé</span>
        </label>

        <div className="adm-pilha">
          <h3 className="app-subtitulo">Prévia</h3>
          <Previa marca={candidata} />
          {contraste.length > 0 && (
            <div className="adm-aviso" data-tom="ambar" role="status">
              <strong>Atenção às cores.</strong>
              <ul className="emp-avisos">
                {contraste.map((a) => (
                  <li key={a.id}>{a.texto}</li>
                ))}
              </ul>
              <p>{NOTA_DO_CONTRASTE}</p>
            </div>
          )}
        </div>

        {gravada && !mudou && <Aviso tom="verde" papel="status">Marca salva. O app já está com as cores novas.</Aviso>}
        <div className="adm-acoes">
          <Botao
            type="submit"
            ocupado={ocupado}
            disabled={somenteLeitura || !mudou}
            title={somenteLeitura ? DICA_SOMENTE_LEITURA : undefined}
          >
            Salvar marca
          </Botao>
          {mudou && (
            <Botao
              variante="secundario"
              disabled={ocupado}
              onClick={() => {
                setCampos(camposDaMarca(salva));
                setErros({});
                setGeral(null);
              }}
            >
              Descartar
            </Botao>
          )}
        </div>
      </form>
    </Cartao>
  );
}
