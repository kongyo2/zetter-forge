import type { AffinityConfig, PartnerSettings } from "@shared/cast";
import {
  type Recall,
  partnerSettingsLength,
  validateAffinityConfig,
  validateCast,
} from "@shared/validate";

import { perDocument } from "./memo";

const remembered = new WeakMap<object, WeakMap<object, unknown>>();

const recall: Recall = (key, compute) => {
  let results = remembered.get(compute);
  if (!results) {
    results = new WeakMap();
    remembered.set(compute, results);
  }
  if (results.has(key)) return results.get(key) as ReturnType<typeof compute>;
  const result = compute(key);
  results.set(key, result);
  return result;
};

export const issuesOf = perDocument((doc) => validateCast(doc, recall));

export function partnerLengthOf(settings: PartnerSettings): number {
  return recall(settings, partnerSettingsLength);
}

export function affinityErrorOf(config: AffinityConfig): string {
  return recall(config, validateAffinityConfig);
}
