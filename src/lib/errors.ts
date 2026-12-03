export class IntegrationError extends Error {
  readonly code: "not_connected" | "upstream" | "quota";

  constructor(
    message: string,
    code: "not_connected" | "upstream" | "quota",
  ) {
    super(message);
    this.name = "IntegrationError";
    this.code = code;
  }
}
