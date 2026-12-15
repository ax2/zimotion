export class AuthoringError extends Error {
  constructor(
    readonly code: string,
    readonly location: string,
    message: string,
    readonly hint: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}

export function diagnostic(
  operation: string,
  error: unknown,
  location: string,
) {
  let cause = error;
  while (cause instanceof Error) {
    if (cause instanceof AuthoringError)
      return {
        schemaVersion: 1 as const,
        operation,
        code: cause.code,
        location: cause.location,
        message: error instanceof Error ? error.message : String(error),
        hint: cause.hint,
      };
    cause = cause.cause;
  }
  return {
    schemaVersion: 1 as const,
    operation,
    code: "OPERATION_FAILED",
    location,
    message: error instanceof Error ? error.message : String(error),
    hint: "Check the reported path, inputs and permissions. Use help for command syntax.",
  };
}

export function assertAuthoringActive(signal?: AbortSignal) {
  if (signal?.aborted)
    throw new AuthoringError(
      "CREATIVE_CANCELLED",
      "authoring",
      "The authoring request was cancelled",
      "Start a new request when ready.",
    );
}
