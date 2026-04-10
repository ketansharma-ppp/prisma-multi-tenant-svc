export interface IResponseSchema {
  status: boolean;
  message: string;
  data: Record<string, unknown> | Record<string, unknown>[] | null;
  metadata?: Record<string, unknown>;
}
