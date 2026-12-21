import type { ErrorRequestHandler } from "express";

export class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "HttpError";
    this.status = status;
  }
}

function isJsonSyntaxError(
  err: unknown,
): err is SyntaxError & { status: number } {
  return (
    err instanceof SyntaxError &&
    "status" in err &&
    (err as { status?: unknown }).status === 400
  );
}

// Express recognizes an error handler only when the function has four parameters.
export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof HttpError) {
    res.status(err.status).json({
      error: { message: err.message, status: err.status },
    });
    return;
  }

  if (isJsonSyntaxError(err)) {
    res.status(400).json({
      error: { message: "Invalid JSON body", status: 400 },
    });
    return;
  }

  console.error(err);
  res.status(500).json({
    error: { message: "Internal server error", status: 500 },
  });
};
