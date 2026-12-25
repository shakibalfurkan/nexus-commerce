import jwt from "jsonwebtoken";
import config from "../../config/index.js";
import type { ITokenPayload } from "@nexus/service-kit";

export const generateToken = (
  jwtPayload: ITokenPayload,
  secret: string,
  expiresIn: string,
  audience?: string,
): string => {
  const effectiveAudience = audience ?? config.jwt.audience;
  const options = {
    expiresIn,
    ...(config.jwt.issuer ? { issuer: config.jwt.issuer } : {}),
    ...(effectiveAudience ? { audience: effectiveAudience } : {}),
  } as jwt.SignOptions;

  const token = jwt.sign(jwtPayload, secret, options);
  return token;
};
