import type { Response } from "express";

type TResponse<T, M = undefined> = {
  statusCode: number;
  success: boolean;
  message?: string;
  meta?: M;
  data: T;
};

const sendResponse = <T, M = undefined>(
  res: Response,
  data: TResponse<T, M>,
) => {
  res.status(data.statusCode).json({
    success: data.success,
    statusCode: data.statusCode,
    message: data.message,
    meta: data.meta,
    data: data.data,
  });
};

export default sendResponse;
