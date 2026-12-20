import jwt from "jsonwebtoken";
import config from "../../config/index.js";
import type { ITokenPayload } from "@nexus/service-kit";

export const generateToken = (
  jwtPayload: ITokenPayload,
  secret: string,
  expiresIn: string,
): string => {
  const options = {
    expiresIn,
    ...(config.jwt.issuer ? { issuer: config.jwt.issuer } : {}),
    ...(config.jwt.audience ? { audience: config.jwt.audience } : {}),
  } as jwt.SignOptions;

  const token = jwt.sign(jwtPayload, secret, options);
  return token;
};
