import { clerkClient, getAuth } from "@clerk/express";
import type { Request } from "express";

export interface UsuarioClerk {
  email: string;
  emailVerificado: boolean;
  nome: string | null;
}

export interface Dependencias {
  autenticar(req: Request): string | null;
  clerk: {
    buscarUsuario(clerkUserId: string): Promise<UsuarioClerk>;
    convidar(email: string, urlDeRetorno: string): Promise<{ url: string | null }>;
  };
}

export function dependenciasReais(): Dependencias {
  return {
    autenticar: (req) => getAuth(req).userId ?? null,
    clerk: {
      async buscarUsuario(clerkUserId) {
        const usuario = await clerkClient.users.getUser(clerkUserId);
        const email =
          usuario.emailAddresses.find((e) => e.id === usuario.primaryEmailAddressId) ??
          usuario.emailAddresses[0];
        const nome = [usuario.firstName, usuario.lastName].filter(Boolean).join(" ");
        return {
          email: email?.emailAddress ?? "",
          emailVerificado: email?.verification?.status === "verified",
          nome: nome || null,
        };
      },
      async convidar(email, urlDeRetorno) {
        const convite = await clerkClient.invitations.createInvitation({
          emailAddress: email,
          redirectUrl: urlDeRetorno,
        });
        return { url: convite.url ?? null };
      },
    },
  };
}
