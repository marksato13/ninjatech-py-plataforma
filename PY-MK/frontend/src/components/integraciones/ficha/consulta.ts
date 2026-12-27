/** Lo que cada bloque necesita de su consulta: datos, si carga, si cayó y cómo reintentar. */
export type Consulta<T> = {
  data?: T;
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  isFetching?: boolean;
  refetch: () => unknown;
};
