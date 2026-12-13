import type { GarageRole } from "@prisma/client";
import type { Request } from "express";
import { AppError } from "../../shared/errors/app-error.js";

const garageClients = { OWNER: "garage-owner", MECHANIC: "garage-mechanic" } as const;
const authClients = ["customer", "supplier", "admin", "garage", ...Object.values(garageClients)] as const;

export const garageAuthClient = (role: GarageRole) => garageClients[role];

export function garageAuthRole(client?: AuthClient): GarageRole | undefined {
  if (client === garageClients.OWNER) return "OWNER";
  if (client === garageClients.MECHANIC) return "MECHANIC";
}
export type AuthClient = (typeof authClients)[number];

export function resolveAuthClient(req: Request): AuthClient | undefined {
  const value = req.header("x-auth-client");
  if (!value) return undefined;
  if ((authClients as readonly string[]).includes(value)) return value as AuthClient;
  throw new AppError("Authentication client is invalid", {
    code: "INVALID_AUTH_CLIENT",
    statusCode: 400,
  });
}

export function authCookieName(baseName: string, client?: AuthClient): string {
  return client ? `${baseName}_${client}` : baseName;
}
