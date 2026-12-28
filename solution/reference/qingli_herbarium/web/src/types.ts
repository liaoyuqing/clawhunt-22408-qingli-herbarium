export type Role = "reviewer" | "assistant";
export type SpecimenStatus = "pending" | "draft" | "approved";

export interface Identity {
  role: Role;
  name: string;
  key: string;
  label: string;
}

export const IDENTITIES: Record<Role, Identity> = {
  reviewer: { role: "reviewer", name: "沈知遥", key: "ql-reviewer-demo", label: "馆员 沈知遥（可编辑）" },
  assistant: { role: "assistant", name: "陆青禾", key: "ql-assistant-demo", label: "助理 陆青禾（只读）" },
};

export const ROLE_STORAGE_KEY = "qingli.role.v1";

export const STATUS_LABELS: Record<SpecimenStatus, string> = {
  pending: "待审",
  draft: "暂存",
  approved: "已通过",
};

export const STATUS_ORDER: SpecimenStatus[] = ["pending", "draft", "approved"];

export const FAMILIES = ["壳斗科", "桦木科", "杨柳科", "蔷薇科", "杜鹃花科", "松科", "槭树科", "樟科"];

export type EditableField = "family" | "genus" | "species" | "collector" | "locality";
export const EDITABLE_FIELDS: EditableField[] = ["family", "genus", "species", "collector", "locality"];
export const FIELD_LABELS: Record<EditableField, string> = {
  family: "科属",
  genus: "属",
  species: "种加词",
  collector: "采集人",
  locality: "采集地",
};

export interface Specimen {
  id: number;
  accessionNo: string;
  family: string;
  genus: string;
  species: string;
  collector: string;
  locality: string;
  collectionDate: string;
  status: SpecimenStatus;
  version: number;
  updatedAt: string;
  updatedBy: string;
  approvedAt?: string | null;
  approvedBy?: string | null;
}

export type SpecimenFields = Pick<Specimen, EditableField>;

export interface Filters {
  status: string;
  family: string;
  collector: string;
}

export const EMPTY_FILTERS: Filters = { status: "", family: "", collector: "" };

export interface ListResponse {
  items: Specimen[];
  nextCursor: string | null;
}

export interface ApproveReceipt {
  specimenId: number;
  commandId: string;
  status: SpecimenStatus;
  version: number;
  approvedAt: string;
  approvedBy: string;
  auditId: number;
  note?: string | null;
}

export interface ServerContext {
  lastSpecimenId: number | null;
  filters: { status: string | null; family: string | null; collector: string | null };
  updatedAt?: string | null;
}

export interface DraftConflict {
  specimenId: number;
  local: SpecimenFields;
  latest: Specimen;
  conflictFields: EditableField[];
  etag: string;
  currentVersion: number;
}

export function fieldsOf(specimen: Specimen): SpecimenFields {
  return {
    family: specimen.family,
    genus: specimen.genus,
    species: specimen.species,
    collector: specimen.collector,
    locality: specimen.locality,
  };
}

export function sameFields(a: SpecimenFields, b: SpecimenFields): boolean {
  return EDITABLE_FIELDS.every((field) => a[field] === b[field]);
}
