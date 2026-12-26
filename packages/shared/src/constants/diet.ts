export const VEG_TYPES = ["veg", "egg", "nonveg"] as const;
export type VegType = (typeof VEG_TYPES)[number];

export const DIET_PROFILES = ["veg", "egg", "nonveg", "jain"] as const;
export type DietProfile = (typeof DIET_PROFILES)[number];

/**
 * Exact allergen tags present in the Twiggy Genie v1 dataset.
 * Note: "fish" is not tagged in the dataset (see Fish Fry rows), so
 * conservative name-based detection is applied in utils/safety.ts.
 */
export const KNOWN_DATASET_ALLERGENS = [
  "dairy",
  "egg",
  "gluten",
  "peanut",
  "shellfish",
  "soy",
  "tree_nut",
] as const;

export type KnownDatasetAllergen = (typeof KNOWN_DATASET_ALLERGENS)[number];

/**
 * Conservative keyword patterns used to catch dishes whose allergen tag may
 * be missing from the catalog (e.g., "Fish Fry" with allergens: []).
 */
export const ALLERGEN_NAME_PATTERNS: Record<string, RegExp> = {
  fish: /\b(fish|salmon|tuna|mackerel|sardine|pomfret|surmai|rohu|katla|basa)\b/i,
  shellfish: /\b(prawn|prawns|shrimp|crab|lobster|clam|mussel|squid|calamari|shellfish)\b/i,
  peanut: /\b(peanut|peanuts|groundnut|chikki)\b/i,
  tree_nut: /\b(almond|cashew|kaju|pistachio|pista|walnut|badam|hazelnut|pecan|nut)\b/i,
  dairy: /\b(paneer|cheese|butter|ghee|cream|malai|milk|curd|yogurt|lassi|kulfi|kheer|rasmalai|gulab jamun|ice cream|milkshake)\b/i,
  egg: /\b(egg|eggs|omelette|anda|bhurji)\b/i,
  gluten: /\b(wheat|roti|naan|paratha|kulcha|puri|bhatura|noodle|noodles|pasta|bread|bun|brownie|cake|rava|sooji|maida)\b/i,
  soy: /\b(soy|soya|tofu|soy sauce|manchurian|hakka)\b/i,
};
