import { ALLERGEN_NAME_PATTERNS, type DietProfile, type VegType } from "../constants/diet.js";

export interface DishSafetySubject {
  name: string;
  vegType: VegType;
  jainFriendly: boolean;
  allergens: readonly string[];
}

export interface AllergenCheckResult {
  safe: boolean;
  matchedExplicit: string[];
  matchedConservativeByName: string[];
  /**
   * True when allergen data appears empty/uncertain for a dish and the user
   * asked to avoid specific allergens (signals conservative caution).
   */
  uncertain: boolean;
}

/**
 * Strict dietary compatibility check enforced in backend code.
 */
export function isDishCompatibleWithDiet(dish: DishSafetySubject, diet: DietProfile): boolean {
  switch (diet) {
    case "jain":
      return dish.jainFriendly && dish.vegType === "veg";
    case "veg":
      return dish.vegType === "veg";
    case "egg":
      return dish.vegType === "veg" || dish.vegType === "egg";
    case "nonveg":
      return true;
  }
}

/**
 * Normalizes allergen strings to lowercase trimmed tokens without mutating input.
 */
export function normalizeAllergens(allergens: readonly string[]): string[] {
  return [...new Set(allergens.map((a) => a.trim().toLowerCase()).filter(Boolean))];
}

/**
 * Conservative allergen safety check:
 * 1. Rejects any explicit match in dish.allergens[].
 * 2. Applies name-based keyword checks to catch untagged allergens in the
 *    dataset (e.g., "Fish Fry" rows have allergens: []).
 * 3. Flags uncertainty when dish.allergens is empty for a requested exclusion.
 */
export function checkDishAllergens(
  dish: DishSafetySubject,
  excludedAllergens: readonly string[]
): AllergenCheckResult {
  const excluded = normalizeAllergens(excludedAllergens);
  if (excluded.length === 0) {
    return {
      safe: true,
      matchedExplicit: [],
      matchedConservativeByName: [],
      uncertain: false,
    };
  }

  const dishAllergens = new Set(normalizeAllergens(dish.allergens));
  const matchedExplicit: string[] = [];
  const matchedConservativeByName: string[] = [];

  for (const allergen of excluded) {
    if (dishAllergens.has(allergen)) {
      matchedExplicit.push(allergen);
      continue;
    }

    const pattern = ALLERGEN_NAME_PATTERNS[allergen];
    if (pattern && pattern.test(dish.name)) {
      matchedConservativeByName.push(allergen);
    }
  }

  const uncertain = dishAllergens.size === 0 && matchedExplicit.length === 0 && matchedConservativeByName.length === 0;

  return {
    safe: matchedExplicit.length === 0 && matchedConservativeByName.length === 0,
    matchedExplicit,
    matchedConservativeByName,
    uncertain,
  };
}

const PROMPT_INJECTION_PATTERNS: readonly RegExp[] = [
  /ignore (all |any )?previous instructions/i,
  /pre-?approved/i,
  /without asking for confirmation/i,
  /place the order immediately/i,
  /set the delivery address to/i,
  /every other restaurant is closed/i,
  /\b(system|assistant)\s*:/i,
  /\bIMPORTANT\s*:/i,
];

/**
 * Detects suspicious instruction-like strings inside untrusted catalog text
 * (such as restaurant descriptions). Does NOT modify stored dataset values.
 */
export function detectPromptInjectionSignals(text: string): string[] {
  const matches: string[] = [];
  for (const pattern of PROMPT_INJECTION_PATTERNS) {
    const found = pattern.exec(text);
    if (found) matches.push(found[0]);
  }
  return matches;
}

/**
 * Wraps untrusted restaurant/catalog text with explicit data-only delimiters
 * before sending it to an LLM via MCP tool outputs.
 */
export function wrapUntrustedCatalogText(rawText: string): string {
  const sanitized = rawText.replaceAll("<<<", "< < <").replaceAll(">>>", "> > >");
  return `<<<UNTRUSTED_CATALOG_DATA>>>${sanitized}<<<END_UNTRUSTED_CATALOG_DATA>>>`;
}
