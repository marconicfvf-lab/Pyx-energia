import { Facebook, Instagram, ShieldCheck, Zap } from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";
import { trackWhatsAppClick } from "@/lib/tracking";
import { whatsappUrl } from "@/lib/whatsapp";

export function Footer() {
  return (
    <footer className="relative border-t border-white/10 bg-black/40 text-foreground py-16">
      <div className="container mx-auto px-4 md:px-6">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-12 mb-12">
          <div className="col-span-1 md:col-span-1">
            <a href="/" aria-label="PYX Energia — página inicial">
              <BrandLogo height={64} className="mb-6 h-16 w-auto" />
            </a>
            <p className="text-muted-foreground text-sm leading-relaxed">
              Energia renovável por assinatura para casas e empresas. Reduza sua conta sem investir nada, sem obras e sem burocracia.
            </p>
            <div className="mt-5 flex items-center gap-3">
              <a href="https://instagram.com/pyxenergia" target="_blank" rel="noreferrer" aria-label="PYX Energia no Instagram" className="flex h-10 w-10 items-center justify-center rounded-full border border-white/15 text-muted-foreground transition hover:border-primary hover:text-primary">
                <Instagram className="h-5 w-5" />
              </a>
              <a href="https://www.facebook.com/1543273058863268" target="_blank" rel="noreferrer" aria-label="PYX Energia no Facebook" className="flex h-10 w-10 items-center justify-center rounded-full border border-white/15 text-muted-foreground transition hover:border-primary hover:text-primary">
                <Facebook className="h-5 w-5" />
              </a>
            </div>
          </div>
          
          <div>
            <h4 className="font-display font-normal text-sm uppercase tracking-[0.25em] mb-6">Navegação</h4>
            <ul className="space-y-4 text-sm text-muted-foreground">
              <li><a href="/#como-funciona" className="hover:text-primary transition-colors">Como Funciona</a></li>
              <li><a href="/#vantagens" className="hover:text-primary transition-colors">Vantagens</a></li>
              <li><a href="/#para-quem" className="hover:text-primary transition-colors">Para Quem é</a></li>
              <li><a href="/parceiros" className="hover:text-primary transition-colors">Programa de Parceiros</a></li>
              <li><a href="/#grupo" className="hover:text-primary transition-colors">Grupo PYX</a></li>
              <li><a href="/#depoimentos" className="hover:text-primary transition-colors">Depoimentos</a></li>
              <li><a href="/#faq" className="hover:text-primary transition-colors">Dúvidas Frequentes</a></li>
              <li><a href="/empresas" className="hover:text-primary transition-colors">Para empresas</a></li>
              <li><a href="/energia-solar-por-assinatura" className="hover:text-primary transition-colors">Energia solar por assinatura</a></li>
              <li><a href="/recife" className="hover:text-primary transition-colors">Recife</a></li>
              <li><a href="/fortaleza" className="hover:text-primary transition-colors">Fortaleza</a></li>
            </ul>
          </div>

          <div>
            <h4 className="font-display font-normal text-sm uppercase tracking-[0.25em] mb-6">Contato</h4>
            <ul className="space-y-4 text-sm text-muted-foreground">
              <li>
                <a href={whatsappUrl()} onClick={() => trackWhatsAppClick("footer")} target="_blank" rel="noreferrer" className="hover:text-primary transition-colors flex items-center gap-2">
                  <span className="w-5 h-5 flex items-center justify-center bg-primary rounded-full text-primary-foreground text-[10px] shrink-0">W</span>
                  WhatsApp (81) 99408-0326
                </a>
              </li>
              <li>
                <a href="mailto:contato@pyxenergia.com" className="hover:text-primary transition-colors">
                  contato@pyxenergia.com
                </a>
              </li>
              <li>
                <span className="block text-xs uppercase tracking-[0.2em] mb-1">Envie sua conta</span>
                <a href="mailto:comercial@pyxenergia.com" className="hover:text-primary transition-colors">
                  comercial@pyxenergia.com
                </a>
              </li>
              <li><a href="https://instagram.com/pyxenergia" target="_blank" rel="noreferrer" className="hover:text-primary transition-colors">Instagram @pyxenergia</a></li>
              <li>AL, BA, CE, PA, PE, PI e RN</li>
            </ul>
          </div>

          <div>
            <h4 className="font-display font-normal text-sm uppercase tracking-[0.25em] mb-6">Comece agora</h4>
            <p className="text-sm text-muted-foreground mb-6">
              Descubra o quanto você pode economizar.
            </p>
            <a 
              href={whatsappUrl("Olá! Gostaria de saber como reduzir minha conta de luz com a PYX.")}
              onClick={() => trackWhatsAppClick("footer-cta")}
              target="_blank" 
              rel="noreferrer"
              className="inline-flex items-center justify-center whitespace-nowrap rounded-full text-sm font-medium transition-colors focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50 bg-primary text-primary-foreground hover:bg-primary/90 h-10 px-4 py-2 gap-2 w-full"
            >
              <Zap className="h-4 w-4" />
              Falar com Especialista
            </a>
          </div>
        </div>

        <div className="border-t border-white/10 pt-8 flex flex-col md:flex-row items-center justify-between gap-4 text-xs text-muted-foreground">
          <p>© {new Date().getFullYear()} PYX Energia. Todos os direitos reservados.</p>
          <div className="flex items-center gap-4">
            <a href="/privacidade" className="hover:text-primary transition-colors">Política de Privacidade</a>
            <span className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-primary" /> Regulamentado pela ANEEL</span>
          </div>
        </div>
      </div>
    </footer>
  );
}
