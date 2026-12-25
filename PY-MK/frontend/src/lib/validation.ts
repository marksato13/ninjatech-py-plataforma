import { z } from "zod";
import { EVIDENCE_STEPS, PLAN_FORMALITIES, WORKFLOW_PHASES } from "@/lib/labels";

// Tanto los importes como los porcentajes se envían con dos decimales de precisión.
const hundredths = z.string().regex(/^\d{1,11}([.,]\d{1,2})?$/, "Usa un número positivo o cero, con hasta dos decimales.")
  .transform((value) => {
    const [integer, fraction = ""] = value.replace(",", ".").split(".");
    return Number(integer + fraction.padEnd(2, "0"));
  }).pipe(z.number().max(1_000_000_000_000, "Importe fuera de rango."));
const partnerId = z.string().regex(/^[1-9]\d*$/, "Selecciona un aliado.").transform(Number);

const shareSchema = z.object({
  partner_id: partnerId,
  contribution_minor: hundredths,
  basis_points: hundredths,
});

const agreementFields = z.object({
  period: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Selecciona un mes válido."),
  currency: z.enum(["PEN", "USD"]),
  income_minor: hundredths,
  costs: z.array(z.object({
    reference: z.string().trim().min(1, "Escribe una referencia.").max(120),
    partner_id: partnerId,
    amount_minor: hundredths,
  })).max(1000),
});

// Al comparar reglas, conservar el borrador y excluir los porcentajes ocultos solo del envío.
const contributionShare = shareSchema.extend({ basis_points: z.string().transform(() => 0) });
export const profitAgreementSchema = z.discriminatedUnion("rule", [
  agreementFields.extend({ rule: z.literal("percent"), shares: z.array(shareSchema).min(1).max(100) }),
  agreementFields.extend({ rule: z.literal("contributions"), shares: z.array(contributionShare).min(1).max(100) }),
]).superRefine((value, ctx) => {
  const partners = new Set(value.shares.map((share) => share.partner_id));
  const references = value.costs.map((cost) => cost.reference.toLowerCase());
  const issue = (message: string) => ctx.addIssue({ code: "custom", message, path: ["root"] });
  if (partners.size !== value.shares.length) issue("Cada aliado solo puede participar una vez.");
  else if (value.rule === "percent" && value.shares.reduce((total, share) => total + share.basis_points, 0) !== 10_000)
    issue("Los porcentajes de participación deben sumar 100 %.");
  else if (value.rule === "contributions" && !value.shares.some((share) => share.contribution_minor > 0))
    issue("Ingresa al menos un aporte mayor que cero.");
  else if (value.costs.some((cost) => !partners.has(cost.partner_id))) issue("Asigna cada costo a un participante del acuerdo.");
  else if (new Set(references).size !== references.length) issue("Cada costo necesita una referencia distinta.");
});

export type ProfitFormValues = z.input<typeof profitAgreementSchema>;

const phaseWeight = z.string().regex(/^(?:[0-9]|10)$/, "Escribe un peso entero de 0 a 10.");
const phasePercent = z.string().regex(/^(?:[0-9]{1,2}|100)?$/, "Escribe un porcentaje entero de 0 a 100 o déjalo vacío.");

export const phaseSettingsSchema = z.object({
  phases: z.array(z.object({
    key: z.string(),
    label: z.string().trim().min(2, "Escribe al menos 2 caracteres.").max(60, "Usa como máximo 60 caracteres."),
    description: z.string().max(200, "Usa como máximo 200 caracteres."),
    enabled: z.boolean(),
    weight: phaseWeight,
    percent: phasePercent,
  })),
});

export const loginSchema = z.object({
  email: z.string().email("Email inválido").min(5).max(180),
  password: z.string().min(6, "Mínimo 6 caracteres").max(128),
});

export type LoginFormValues = z.infer<typeof loginSchema>;

export const userFormSchema = z
  .object({
    fullName: z.string().min(2, "Ingresa el nombre completo"),
    email: z.string().email("Correo invalido"),
    password: z.string().min(8, "Mínimo 8 caracteres").max(128, "Máximo 128 caracteres"),
    role: z.enum(["admin", "collaborator", "client", "partner"]),
    jobTitle: z.string().optional(),
    customJobTitle: z.string().optional(),
    clientId: z.string().optional(),
  })
  .refine((data) => data.role !== "client" || !!data.clientId, {
    path: ["clientId"],
    message: "Elige la empresa del cliente",
  })
  .refine((data) => data.jobTitle !== "Otro" || !!data.customJobTitle, {
    path: ["customJobTitle"],
    message: "Especifica el cargo",
  });

export type UserFormValues = z.infer<typeof userFormSchema>;

export const userEditFormSchema = z
  .object({
    fullName: z.string().min(2, "Ingresa el nombre completo"),
    jobTitle: z.string().optional(),
    customJobTitle: z.string().optional(),
    isActive: z.boolean(),
  })
  .refine((data) => data.jobTitle !== "Otro" || !!data.customJobTitle, {
    path: ["customJobTitle"],
    message: "Especifica el cargo",
  });

export type UserEditFormValues = z.infer<typeof userEditFormSchema>;

export const clientFormSchema = z.object({
  companyName: z.string().min(2, "Ingresa el nombre de la empresa"),
  contactName: z.string().optional(),
  contactEmail: z.string().email("Correo inválido").or(z.literal("")).optional(),
  sector: z.string().optional(),
  city: z.string().optional(),
  country: z.string().optional(),
  status: z.enum(["prospect", "active", "paused"]),
});

export type ClientFormValues = z.infer<typeof clientFormSchema>;

export const collaboratorFormSchema = z.object({
  userId: z.string().regex(/^\d+$/, "User ID invalido"),
  positionTitle: z.string().optional(),
  seniority: z.string().optional(),
  availability: z.string().optional(),
});

export type CollaboratorFormValues = z.infer<typeof collaboratorFormSchema>;

export const projectFormSchema = z
  .object({
    name: z.string().min(2, "Ingresa el nombre del proyecto"),
    // Vacío es un proyecto sin cliente: se asigna después desde su ficha.
    clientId: z.string().optional(),
    projectTypeId: z.string().min(1, "Selecciona un tipo de proyecto"),
    serviceId: z.string().optional(),
    productId: z.string().optional(),
    // Area de la empresa (Ninja Sec / Ninja Dev). Vacia: el backend la toma del servicio.
    areaId: z.string().optional(),
    description: z.string().optional(),
    status: z.enum(["planning", "active", "paused", "completed"]),
    startDate: z.string().optional(),
    endDate: z.string().optional(),
  })
  .refine((data) => !!data.serviceId || !!data.productId, {
    path: ["serviceId"],
    message: "Selecciona un servicio o producto",
  });

export type ProjectFormValues = z.infer<typeof projectFormSchema>;

export const projectEditFormSchema = z.object({
  name: z.string().trim().min(2, "Escribe el nombre").max(160, "El nombre es muy largo"),
  status: z.enum(["planning", "active", "paused", "completed"]),
  description: z.string().trim().max(255, "La descripción admite 255 caracteres").optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  budgetLabel: z.string().trim().max(80, "El presupuesto admite 80 caracteres").optional(),
  projectTypeId: z.string().optional(),
  areaId: z.string().optional(),
  serviceId: z.string().optional(),
  productId: z.string().optional(),
}).refine((v) => v.serviceId || v.productId, { message: "Elige un servicio o un producto", path: ["serviceId"] });

export type ProjectEditFormValues = z.infer<typeof projectEditFormSchema>;

const workflowCode = z.string().min(2, "Usa al menos 2 caracteres.").max(40)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Usa minúsculas, números y guiones entre palabras.");

export const workflowFormSchema = z.object({
  code: workflowCode,
  name: z.string().trim().min(3, "Escribe un nombre de al menos 3 caracteres.").max(160),
  summary: z.string().trim().max(300),
  formality: z.enum(["basica", "media", "alta"]),
  service_id: z.string(),
  steps: z.array(z.object({
    code: workflowCode,
    title: z.string().trim().min(3, "Escribe un título de al menos 3 caracteres.").max(200),
    phase: z.enum(WORKFLOW_PHASES),
    required: z.boolean(),
    closure_rule: z.string().trim().min(5, "Escribe una regla de al menos 5 caracteres.").max(300),
    evidence: z.string().trim().max(300),
  })).max(60),
});

export type WorkflowFormValues = z.infer<typeof workflowFormSchema>;

export const projectPlanDraftSchema = z.object({
  formality_level: z.enum(PLAN_FORMALITIES),
  steps: z.array(z.object({
    stepId: z.number().optional(),
    title: z.string().trim().min(3, "Escribe al menos 3 caracteres.").max(200),
    phase: z.enum(WORKFLOW_PHASES),
    required: z.boolean(),
    closure_rule: z.string().trim().min(5, "Escribe al menos 5 caracteres.").max(300),
    evidence: z.string().trim().max(300).nullable(),
  })).max(80),
});

export type ProjectPlanDraftValues = z.infer<typeof projectPlanDraftSchema>;

export const projectEvidenceFormSchema = z.object({
  kind: z.enum(EVIDENCE_STEPS, { error: "Elige un paso." }),
  title: z.string().trim().min(3, "Escribe al menos 3 caracteres.").max(160, "Usa hasta 160 caracteres."),
  url: z.string().trim().max(500, "Usa hasta 500 caracteres.").superRefine((value, ctx) => {
    const authority = /^https:\/\/([^/?#]+)/i.exec(value)?.[1];
    const fragment = value.indexOf("#");
    let url: URL;
    try {
      url = new URL(value);
      if (!authority || /[\s\x00-\x1f\\]/.test(value)) throw new Error();
    } catch {
      ctx.addIssue({ code: "custom", message: "Escribe un enlace válido que empiece por https://." });
      return;
    }

    if (authority.includes("@") || Array.from(url.searchParams.keys()).some((key) => key !== "node-id")) {
      ctx.addIssue({ code: "custom", message: "Quita de la dirección el usuario y lo que va después de «?»." });
    } else if (fragment !== -1 && !/^[\p{L}\p{N}_-]{0,80}$/u.test(value.slice(fragment + 1))) {
      ctx.addIssue({ code: "custom", message: "Quita de la dirección lo que va después de «#»." });
    }
  }),
  tool: z.string().trim().max(40, "Usa hasta 40 caracteres."),
  requirement_code: z.string().trim().max(20, "Usa hasta 20 caracteres."),
  client_visible: z.boolean(),
});

export type ProjectEvidenceFormValues = z.infer<typeof projectEvidenceFormSchema>;

const studyLink = z.string().refine((value) => {
  const link = value.trim();
  if (!link) return true;
  if (!/^https:\/\/[^/?#\\]/.test(link) || link.length > 500 || /\s/.test(link)) return false;
  return URL.canParse(link) && new URL(link).hostname.includes(".");
}, "Escribe un enlace https:// con dominio y hasta 500 caracteres.");

export const studyPlanEditSchema = z.object({
  line: z.enum(["", "dev", "sec", "infra", "cloud", "automate", "auditoria"]),
  provider: z.enum(["fabricante", "ninjatech"]),
  audience: z.enum(["colaborador", "cliente", "ambos"]),
  repository_url: studyLink,
});

export const studyModuleLinkSchema = z.object({ resource_url: studyLink });

export const studyAssignmentSchema = z.object({
  user_id: z.string().regex(/^[1-9]\d*$/, "Selecciona una persona."),
  target_date: z.union([z.literal(""), z.iso.date("Selecciona una fecha válida.")]),
  weekly_hours: z.string().refine(
    (hours) => hours === "" || (/^\d+$/.test(hours) && Number(hours) >= 1 && Number(hours) <= 80),
    "Escribe un número entero entre 1 y 80.",
  ),
});

const githubUserPattern = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;
export const studyRepositoryAccessSchema = z.object({
  github_user: z.string().refine(
    (user) => githubUserPattern.test(user.trim().replace(/^@/, "")),
    "Escribe un usuario válido de GitHub, de 1 a 39 caracteres.",
  ),
  note: z.string().max(300, "La nota admite hasta 300 caracteres."),
});

export const studyProgressSchema = z.object({
  status: z.enum(["pending", "in_progress", "completed"]),
  hours: z.string().refine(
    (value) => value === "" || (/^\d+$/.test(value) && Number(value) <= 1000),
    "Escribe un número entero entre 0 y 1000.",
  ),
  evidence: z.string().refine((value) => Array.from(value).length <= 500, "Usa como máximo 500 caracteres."),
  notes: z.string().refine((value) => Array.from(value).length <= 2000, "Usa como máximo 2000 caracteres."),
});
