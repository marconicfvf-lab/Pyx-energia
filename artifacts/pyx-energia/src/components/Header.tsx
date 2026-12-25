import { useState, useEffect } from "react";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { BrandLogo } from "@/components/BrandLogo";
import { Facebook, Instagram, Menu, X, Zap } from "lucide-react";

const navLinks = [
  { label: "Como Funciona", href: "#como-funciona" },
  { label: "Descontos", href: "#descontos" },
  { label: "Para Quem", href: "#para-quem" },
  { label: "Cobertura", href: "#cobertura" },
  { label: "Indique e Ganhe", href: "#indique" },
  { label: "Grupo", href: "#grupo" },
  { label: "FAQ", href: "#faq" },
];

function scrollToSimulator() {
  const target = document.getElementById("simulador");
  if (target) {
    target.scrollIntoView({ behavior: "smooth" });
    return;
  }
  window.location.assign("/#simulador");
}

export function Header() {
  const [location] = useLocation();
  const onHome = location === "/";
  const [isScrolled, setIsScrolled] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [activeHref, setActiveHref] = useState("");
  const sectionHref = (hash: string) => (onHome ? hash : `/${hash}`);

  useEffect(() => {
    const handleScroll = () => {
      setIsScrolled(window.scrollY > 10);
    };
    handleScroll();
    window.addEventListener("scroll", handleScroll);
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  useEffect(() => {
    const sections = navLinks
      .map((link) => document.querySelector<HTMLElement>(link.href))
      .filter((section): section is HTMLElement => section !== null);
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) setActiveHref(`#${entry.target.id}`);
        });
      },
      { rootMargin: "-45% 0px -50% 0px" },
    );
    sections.forEach((section) => observer.observe(section));
    return () => observer.disconnect();
  }, []);

  return (
    <>
      <header
        className={`fixed top-0 left-0 right-0 z-50 transition-all duration-300 ${
          isScrolled ? "pt-3" : "pt-5"
        }`}
      >
        <div className="container mx-auto px-4 md:px-6">
          <div
            className={`flex items-center justify-between rounded-full border px-3 py-2 pl-5 transition-all duration-300 ${
              isScrolled
                ? "border-white/10 bg-black/85 shadow-[0_10px_40px_-10px_rgba(0,0,0,0.8)]"
                : "border-transparent bg-transparent"
            }`}
          >
            <a href="/" className="relative flex items-center z-50" aria-label="PYX Energia — página inicial">
              <span aria-hidden className="absolute left-6 top-[34%] h-10 w-10 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(circle,hsl(var(--primary)/0.6),transparent_70%)] blur-[2px]" />
              <BrandLogo height={64} priority className="relative h-16 w-auto drop-shadow-[0_0_14px_hsl(var(--primary)/0.35)]" />
              <span className="ml-3 flex flex-col leading-none">
                <span className="font-display text-2xl font-bold tracking-[0.18em] text-foreground">PYX</span>
                <span className="mt-1 text-[11px] font-semibold uppercase tracking-[0.34em] text-primary">Energia</span>
              </span>
            </a>

            {/* Desktop Nav */}
            <nav className="hidden xl:flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.03] p-1">
              {navLinks.map((link) => {
                const isActive = activeHref === link.href;
                return (
                  <a
                    key={link.label}
                    href={sectionHref(link.href)}
                    className={`relative whitespace-nowrap rounded-full px-4 py-2 text-sm font-medium transition-colors ${
                      isActive
                        ? "bg-white/[0.07] text-foreground"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {isActive && (
                      <span className="absolute -top-1 left-1/2 h-[2px] w-8 -translate-x-1/2 rounded-full bg-primary shadow-[0_0_12px_2px_hsl(var(--primary)/0.8)]" />
                    )}
                    {link.label}
                  </a>
                );
              })}
            </nav>

            <div className="flex items-center gap-2">
              <a href="https://instagram.com/pyxenergia" target="_blank" rel="noreferrer" aria-label="PYX Energia no Instagram" className="flex h-10 w-10 items-center justify-center rounded-full border border-white/15 bg-white/[0.04] text-foreground transition hover:border-primary hover:text-primary">
                <Instagram className="h-5 w-5" />
              </a>
              <a href="https://www.facebook.com/1543273058863268" target="_blank" rel="noreferrer" aria-label="PYX Energia no Facebook" className="flex h-10 w-10 items-center justify-center rounded-full border border-white/15 bg-white/[0.04] text-foreground transition hover:border-primary hover:text-primary">
                <Facebook className="h-5 w-5" />
              </a>
            </div>

            <Button
              onClick={scrollToSimulator}
              className="hidden xl:inline-flex h-11 gap-2 rounded-full px-5 glow-button"
            >
              <Zap className="h-4 w-4" />
              Simular Economia
            </Button>

            {/* Mobile Menu Toggle */}
            <button
              className="xl:hidden z-50 p-2 text-foreground"
              aria-label={isMobileMenuOpen ? "Fechar menu" : "Abrir menu"}
              onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
            >
              {isMobileMenuOpen ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Nav */}
      <div
        className={`fixed inset-0 bg-background z-40 transition-transform duration-300 ease-in-out ${
          isMobileMenuOpen ? "visible translate-x-0 pointer-events-auto" : "invisible translate-x-full pointer-events-none"
        } xl:hidden flex flex-col overflow-y-auto`}
      >
        <div className="pointer-events-none fixed inset-0 pyx-grid opacity-60" />
        <div className="m-auto flex flex-col items-center gap-8 px-6 py-24">
          {navLinks.map((link) => (
            <a
              key={link.label}
              href={sectionHref(link.href)}
              onClick={() => setIsMobileMenuOpen(false)}
              className="relative text-3xl font-display font-light text-foreground hover:text-primary"
            >
              {link.label}
            </a>
          ))}
          <Button
            size="lg"
            className="relative mt-4 gap-2 rounded-full glow-button"
            onClick={() => {
              setIsMobileMenuOpen(false);
              scrollToSimulator();
            }}
          >
            <Zap className="h-5 w-5" />
            Simular Economia Agora
          </Button>
        </div>
      </div>
    </>
  );
}
