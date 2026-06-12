// Central Express error middleware — routes throw/next() HttpError instead of
// shaping responses themselves.

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// eslint-disable-next-line no-unused-vars
export function errorMiddleware(err, req, res, next) {
  const status = err.status ?? 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: err.status ? err.message : 'Internal server error' });
}
