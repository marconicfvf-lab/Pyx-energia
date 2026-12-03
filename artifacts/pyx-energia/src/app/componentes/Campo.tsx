import {
  forwardRef,
  useId,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";

interface Rotulagem {
  /** Texto do rótulo (todo campo tem rótulo). */
  rotulo: string;
  /** Dica abaixo do campo. */
  ajuda?: string;
  /** Mensagem de erro (por exemplo a recusa do servidor); deixa o campo marcado como inválido. */
  erro?: string | null;
}

/** Rótulo, dica e erro ligados ao controle por id e aria-describedby. */
function Rotulado({
  rotulo,
  ajuda,
  erro,
  id,
  children,
}: Rotulagem & { id: string; children: (aria: Record<string, string | boolean | undefined>) => ReactNode }) {
  const idAjuda = ajuda ? `${id}-ajuda` : undefined;
  const idErro = erro ? `${id}-erro` : undefined;
  const descrito = [idErro, idAjuda].filter(Boolean).join(" ") || undefined;
  return (
    <div className="app-campo" data-invalido={erro ? "" : undefined}>
      <label htmlFor={id} className="app-campo-rotulo">
        {rotulo}
      </label>
      {children({ id, "aria-describedby": descrito, "aria-invalid": erro ? true : undefined })}
      {erro && (
        <p id={idErro} className="app-campo-erro" role="alert">
          {erro}
        </p>
      )}
      {ajuda && (
        <p id={idAjuda} className="app-campo-ajuda">
          {ajuda}
        </p>
      )}
    </div>
  );
}

type PropsDeInput = Rotulagem & Omit<InputHTMLAttributes<HTMLInputElement>, "children">;

/** Campo de texto de uma linha (aceita `register` do react-hook-form por ref). */
export const Campo = forwardRef<HTMLInputElement, PropsDeInput>(function Campo(
  { rotulo, ajuda, erro, id, className, ...resto },
  ref,
) {
  const gerado = useId();
  return (
    <Rotulado rotulo={rotulo} ajuda={ajuda} erro={erro} id={id ?? gerado}>
      {(aria) => <input ref={ref} className={["app-controle", className].filter(Boolean).join(" ")} {...aria} {...resto} />}
    </Rotulado>
  );
});

type PropsDeTexto = Rotulagem & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "children">;

/** Texto de várias linhas. */
export const CampoTextoLongo = forwardRef<HTMLTextAreaElement, PropsDeTexto>(function CampoTextoLongo(
  { rotulo, ajuda, erro, id, className, rows = 4, ...resto },
  ref,
) {
  const gerado = useId();
  return (
    <Rotulado rotulo={rotulo} ajuda={ajuda} erro={erro} id={id ?? gerado}>
      {(aria) => (
        <textarea ref={ref} rows={rows} className={["app-controle", className].filter(Boolean).join(" ")} {...aria} {...resto} />
      )}
    </Rotulado>
  );
});

export interface Opcao {
  valor: string;
  rotulo: string;
  /** Aparece na lista, mas não dá para escolher (diga o motivo no próprio rótulo). */
  desabilitada?: boolean;
}

type PropsDeSelecao = Rotulagem &
  Omit<SelectHTMLAttributes<HTMLSelectElement>, "children"> & {
    opcoes: readonly Opcao[];
    /** Primeira linha vazia ("Escolha…"); sem ela, a primeira opção já vem marcada. */
    vazio?: string;
  };

/** Seleção nativa: no celular abre o seletor do próprio sistema, o melhor para o polegar. */
export const CampoSelecao = forwardRef<HTMLSelectElement, PropsDeSelecao>(function CampoSelecao(
  { rotulo, ajuda, erro, id, className, opcoes, vazio, ...resto },
  ref,
) {
  const gerado = useId();
  return (
    <Rotulado rotulo={rotulo} ajuda={ajuda} erro={erro} id={id ?? gerado}>
      {(aria) => (
        <select ref={ref} className={["app-controle", className].filter(Boolean).join(" ")} {...aria} {...resto}>
          {vazio !== undefined && <option value="">{vazio}</option>}
          {opcoes.map((o) => (
            <option key={o.valor} value={o.valor} disabled={o.desabilitada}>
              {o.rotulo}
            </option>
          ))}
        </select>
      )}
    </Rotulado>
  );
});
