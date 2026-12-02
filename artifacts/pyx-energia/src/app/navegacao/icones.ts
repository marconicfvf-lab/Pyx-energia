import {
  Bell,
  Building2,
  Handshake,
  Inbox,
  Megaphone,
  MessageCircle,
  ScrollText,
  ShieldCheck,
  Sun,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { IdDoItem } from "./itens";

export const ICONES: Record<IdDoItem, LucideIcon> = {
  leads: Inbox,
  clientes: Handshake,
  conversas: MessageCircle,
  campanhas: Megaphone,
  geradores: Sun,
  equipe: Users,
  empresa: Building2,
  avisos: Bell,
  auditoria: ScrollText,
  plataforma: ShieldCheck,
};
