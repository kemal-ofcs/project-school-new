export class UjianError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status = 400) {
    super(message);
    this.name = "UjianError";
    this.code = code;
    this.status = status;
  }
}
