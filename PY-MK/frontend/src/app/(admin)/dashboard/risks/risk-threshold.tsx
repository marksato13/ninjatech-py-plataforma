import { zodResolver } from "@hookform/resolvers/zod";
import { useIsFetching, useIsMutating, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";

import { Button } from "@/components/ui/button";
import { notifyError, notifySuccess } from "@/lib/alerts";
import { getMe, type DashboardClient, type RiskItem } from "@/lib/api";
import {
  getRiskThreshold, riskThresholdSchema, updateRiskThreshold, type RiskThresholdInput,
} from "@/lib/api/risks";
import { useMiAcceso } from "@/lib/hooks/use-mi-acceso";
import { QK } from "@/lib/query-keys";
import { ApiError } from "@/lib/session-expired";

type ThresholdProps = {
  client: Pick<DashboardClient, "id" | "company_name">;
  risks?: RiskItem[];
};

export function RiskThreshold({ client, risks }: ThresholdProps) {
  const profile = useQuery({ queryKey: QK.me(), queryFn: getMe, staleTime: 60_000, retry: false });
  const { nivelDeRuta, cargado } = useMiAcceso();
  const loading = useIsFetching({ queryKey: QK.myAccess() });
  const cache = useQueryClient();
  if (profile.isPending || (!cargado && loading)) return <p role="status">Comprobando acceso al umbral…</p>;
  if (profile.isError || !cargado) return (
    <div className="state-panel stack-row" role="alert">
      No se pudo comprobar el acceso al umbral.
      <Button variant="secondary" onClick={() => {
        if (profile.isError) void profile.refetch();
        if (!cargado) void cache.invalidateQueries({ queryKey: QK.myAccess() });
      }}>Reintentar</Button>
    </div>
  );

  const { id, role } = profile.data;
  const level = nivelDeRuta("/dashboard/risks");
  const admin = role === "admin" || role === "super_admin";
  if (!id || (!admin && role !== "collaborator") || (level !== "read" && level !== "write")) {
    return <p role="alert">No tienes acceso al umbral de este cliente.</p>;
  }
  return <ClientThreshold key={`${id}-${client.id}`} client={client} risks={risks}
    userId={id} canEdit={admin && level === "write"} />;
}

function ClientThreshold({ client, risks: all, userId, canEdit }: ThresholdProps & { userId: number; canEdit: boolean }) {
  const queryKey = QK.riskThreshold(client.id, userId);
  const query = useQuery({
    queryKey, queryFn: () => getRiskThreshold(client.id), retry: false, refetchOnMount: "always",
  });

  if (query.isPending || query.isFetching) return <p role="status">Consultando el umbral de {client.company_name}…</p>;
  if (query.isError) return (
    <div className="state-panel stack-row" role="alert">
      No se pudo cargar el umbral de {client.company_name}.
      <Button variant="secondary" onClick={() => void query.refetch()}>Reintentar</Button>
    </div>
  );

  const { threshold } = query.data;
  const risks = all?.filter(risk => risk.client_id === client.id);
  return (
    <section className="panel form-card" aria-labelledby="risk-threshold-title">
      <div className="stack-row">
        <header className="form-card__head min-w-0 flex-[1_1_20rem] [overflow-wrap:anywhere]">
          <h3 id="risk-threshold-title">Umbral de aceptación de {client.company_name}</h3>
          <p>{threshold === null
            ? "Sin definir. Falta fijar el máximo para comparar los puntajes residuales."
            : <>Los riesgos con puntaje residual superior a <strong>{threshold}</strong> requieren tratamiento.</>}</p>
        </header>
        {canEdit && <ThresholdForm key={threshold} clientId={client.id} userId={userId} threshold={threshold} />}
      </div>

      {risks && risks.length > 0 && (
        <ul className="catalog-list" aria-label="Comparación de riesgos residuales">
          {risks.map(risk => {
            const score = risk.residual_score;
            const exceeds = threshold !== null && score != null && score > threshold;
            return (
              <li key={risk.id} className="flex-wrap">
                <span className="min-w-0 flex-[1_1_14rem] [overflow-wrap:anywhere]">{risk.title}</span>
                <span className="tabular-nums">{score == null ? "Sin puntaje residual" : `Residual ${score}`}</span>
                {score != null && (
                  <span className={`badge ${threshold === null ? "" : exceeds ? "badge-pending" : "badge-approved"}`}>
                    {threshold === null ? "Sin umbral" : exceeds ? "Requiere tratamiento" : "Dentro del límite"}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

type FormProps = { clientId: number; userId: number; threshold: number | null };

function ThresholdForm({ clientId, userId, threshold }: FormProps) {
  const cache = useQueryClient();
  const queryKey = QK.riskThreshold(clientId, userId);
  const saving = useIsMutating({ mutationKey: queryKey }) > 0;
  const { register, handleSubmit, formState: { errors, isDirty } } = useForm<RiskThresholdInput>({
    resolver: zodResolver(riskThresholdSchema),
    defaultValues: threshold === null ? {} : { threshold },
  });
  const save = useMutation({
    mutationKey: queryKey,
    mutationFn: (input: RiskThresholdInput) => updateRiskThreshold(clientId, input),
    onSuccess: async (saved) => {
      await cache.cancelQueries({ queryKey });
      cache.setQueryData(queryKey, saved);
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 403) {
        void cache.invalidateQueries({ queryKey: QK.myAccess() });
      }
    },
  });

  return (
    <form noValidate onSubmit={handleSubmit(input => {
      if (!isDirty || cache.isMutating({ mutationKey: queryKey })) return;
      save.mutate(input, {
        onSuccess: () => void notifySuccess("Umbral de aceptación guardado"),
        onError: () => void notifyError("No se pudo guardar el umbral", "Comprueba tu acceso y vuelve a intentarlo."),
      });
    })}>
      <div className="flex flex-wrap items-end gap-3">
        <label className="form-field">
          <span className="form-label">Máximo residual (1 a 25)</span>
          <input className="input tabular-nums" type="number" min={1} max={25} step={1} inputMode="numeric"
            required readOnly={saving} aria-invalid={!!errors.threshold}
            aria-describedby={errors.threshold ? "threshold-error" : undefined}
            {...register("threshold", { setValueAs: value => /^\d+$/.test(value) ? Number(value) : NaN })} />
        </label>
        <Button type="submit" disabled={!isDirty} loading={saving}>
          {saving ? "Guardando…" : "Guardar umbral"}
        </Button>
      </div>
      {errors.threshold && <span className="form-error" id="threshold-error" role="alert">{errors.threshold.message}</span>}
    </form>
  );
}
