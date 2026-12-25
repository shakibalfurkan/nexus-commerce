declare global {
  namespace Express {
    interface Request {
      requestId?: string;
      clientIp?: string;
    }
  }
}

export {};
