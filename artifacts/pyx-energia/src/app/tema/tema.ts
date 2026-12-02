// Marca da empresa → variáveis CSS do contêiner `.app`, com o texto sobre cada cor calculado
// para dar contraste de leitura (WCAG 4,5:1). Arquivo puro: testado com `node --test`.
import type { Marca } from "@workspace/api-client-react";

type Rgb = [number, number, number];

// Reserva escura neutra para qualquer empresa (quase preto); a cor da marca entra só quando dá
// contraste (veja `preferir`), então a PYX continua com o seu verde.
const ESCURO = "#1A1A1A";
const CLARO = "#FFFFFF";
const LEITURA = 4.5;
/** Para a primária virar a cor do texto corrido, ela precisa sobrar contraste (o secundário é mais claro). */
const LEITURA_FOLGADA = 7;

/** Marca da plataforma, usada antes de se saber a empresa (tela de entrar, carregando, sem acesso). */
export const MARCA_PADRAO: Marca = {
  nomeExibicao: "PYX",
  corPrimaria: "#0E2A22",
  corFundo: "#F6F4EC",
  corDestaque: "#F2A93B",
  feitoComPyx: false,
};

const HEX = /^#[0-9A-Fa-f]{6}$/;

function rgb(cor: string): Rgb {
  if (!HEX.test(cor)) throw new Error(`Cor inválida: ${cor}`);
  return [1, 3, 5].map((i) => parseInt(cor.slice(i, i + 2), 16)) as Rgb;
}

function hex([r, g, b]: Rgb): string {
  return `#${[r, g, b].map((c) => Math.round(c).toString(16).padStart(2, "0")).join("")}`.toUpperCase();
}

function canal(c: number): number {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

function luminancia(cor: string): number {
  const [r, g, b] = rgb(cor).map(canal);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Razão de contraste WCAG entre duas cores `#RRGGBB` (de 1 a 21). */
export function contraste(a: string, b: string): number {
  const [maior, menor] = [luminancia(a), luminancia(b)].sort((x, y) => y - x);
  return (maior + 0.05) / (menor + 0.05);
}

function maisLegivel(cor: string, candidatas: string[]): string {
  return candidatas.reduce((melhor, c) => (contraste(c, cor) > contraste(melhor, cor) ? c : melhor));
}

/**
 * A cor de texto mais legível sobre `cor` entre as candidatas (padrão: quase-preto neutro e branco).
 * Se nenhuma chega a 4,5:1 (cinzas médios), cai para preto ou branco, que sempre chegam.
 */
export function textoSobre(cor: string, candidatas: string[] = [ESCURO, CLARO]): string {
  const escolhida = maisLegivel(cor, candidatas);
  return contraste(escolhida, cor) >= LEITURA ? escolhida : maisLegivel(cor, ["#000000", CLARO]);
}

/** Usa a cor da marca como texto quando ela tem contraste suficiente; senão, a mais legível. */
function preferir(cor: string, preferida: string, minimo: number): string {
  return contraste(preferida, cor) >= minimo ? preferida : textoSobre(cor);
}

/** Espelho de `color-mix(in srgb, a peso, b)`, para conferir em teste o que o app.css deriva. */
export function misturar(a: string, b: string, pesoDeA: number): string {
  const [ca, cb] = [rgb(a), rgb(b)];
  return hex(ca.map((c, i) => c * pesoDeA + cb[i] * (1 - pesoDeA)) as Rgb);
}

/**
 * Texto secundário: a mistura do texto cheio com o fundo, se ainda for legível sobre todos os
 * fundos em que aparece; senão, o próprio texto cheio.
 */
function suave(texto: string, fundo: string, peso: number, fundos: string[]): string {
  const misturado = misturar(texto, fundo, peso);
  return fundos.every((f) => contraste(misturado, f) >= LEITURA) ? misturado : texto;
}

function corOuPadrao(cor: string, padrao: string): string {
  return HEX.test(cor) ? cor.toUpperCase() : padrao;
}

/**
 * Variáveis do contêiner `.app`. Cada cor de fundo `--app-x` tem o seu texto `--app-sobre-x`.
 * As versões `--app-sobre-x-suave` são o texto secundário, já conferido (≥ 4,5:1).
 * `--app-claro` é a base das superfícies (cartões): branco em fundo claro; em fundo escuro,
 * o fundo um pouco mais claro (ou o que mantiver o texto legível). Superfície e bordas saem do app.css.
 */
export function variaveisDaMarca(marca: Marca): Record<`--app-${string}`, string> {
  const fundo = corOuPadrao(marca.corFundo, MARCA_PADRAO.corFundo);
  const primaria = corOuPadrao(marca.corPrimaria, MARCA_PADRAO.corPrimaria);
  const destaque = corOuPadrao(marca.corDestaque, MARCA_PADRAO.corDestaque);
  const sobreFundo = preferir(fundo, primaria, LEITURA_FOLGADA);
  // Base dos cartões: branco em fundo claro; em fundo escuro ou médio, o fundo um pouco mais
  // claro, o próprio fundo ou um pouco mais escuro — o primeiro em que o texto continua legível.
  const fundoClaro = textoSobre(fundo) !== CLARO;
  const bases = fundoClaro ? [CLARO] : [misturar(fundo, CLARO, 0.88), fundo, misturar(fundo, "#000000", 0.88)];
  const superficieDe = (base: string) => misturar(base, destaque, 0.96); // a mesma conta do app.css
  const claro = bases.find((b) => contraste(sobreFundo, superficieDe(b)) >= LEITURA) ?? bases[bases.length - 1];
  const superficie = superficieDe(claro);
  const sobrePrimaria = preferir(primaria, fundo, LEITURA);

  return {
    "--app-fundo": fundo,
    "--app-sobre-fundo": sobreFundo,
    /** Texto secundário (no fundo e nos cartões). */
    "--app-sobre-fundo-suave": suave(sobreFundo, fundo, 0.78, [fundo, superficie]),
    "--app-primaria": primaria,
    "--app-sobre-primaria": sobrePrimaria,
    /** Texto secundário sobre a primária (rótulos inativos da barra, subtítulo do menu). */
    "--app-sobre-primaria-suave": suave(sobrePrimaria, primaria, 0.72, [primaria]),
    /** O nome da empresa no menu (sobre a primária): no destaque, como na maquete, se for legível. */
    "--app-marca-sobre-primaria": contraste(destaque, primaria) >= LEITURA ? destaque : sobrePrimaria,
    "--app-destaque": destaque,
    "--app-sobre-destaque": preferir(destaque, primaria, LEITURA),
    "--app-claro": claro,
  };
}
