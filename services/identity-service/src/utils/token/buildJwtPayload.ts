import type { UserRoles } from "../../generated/prisma/enums.js";
import type { TClientSurface } from "../../config/clientSurfaces.js";

export function buildJwtPayload(payload: {
  id: string;
  email: string;
  role: UserRoles[];
  activeRole: UserRoles;
  surface: TClientSurface;
}) {
  return {
    id: payload.id,
    email: payload.email,
    role: payload.role,
    activeRole: payload.activeRole,
    surface: payload.surface,
  };
}
