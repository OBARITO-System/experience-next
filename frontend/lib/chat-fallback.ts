export const shouldFallbackToNonStreaming = (status: number, code: string) =>
  code === "INFERENCE_FAILED" ||
  code === "INFERENCE_RECOVERY_FAILED" ||
  code === "INVALID_INFERENCE_REQUEST" ||
  status === 400 ||
  status === 500;
