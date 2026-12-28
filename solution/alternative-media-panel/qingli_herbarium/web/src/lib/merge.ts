import type { EditableField, SpecimenFields } from "../types";

export type MergeChoice = "mine" | "latest";

/**
 * 逐字段合并：冲突字段按选择保留本地值或采用最新值；非冲突字段保留本地输入。
 */
export function mergeConflictFields(
  local: SpecimenFields,
  latest: SpecimenFields,
  conflictFields: EditableField[],
  choices: Partial<Record<EditableField, MergeChoice>>,
): SpecimenFields {
  const merged: SpecimenFields = { ...local };
  for (const field of conflictFields) {
    if ((choices[field] ?? "mine") === "latest") {
      merged[field] = latest[field];
    }
  }
  return merged;
}

export function defaultChoices(conflictFields: EditableField[]): Record<EditableField, MergeChoice> {
  const result = {} as Record<EditableField, MergeChoice>;
  for (const field of conflictFields) result[field] = "mine";
  return result;
}
