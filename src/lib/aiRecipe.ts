// Request limits and the fields allowed in the AI response. Library IDs,
// favourites and timestamps are always assigned on the device.
export const MAX_TEXT = 16000;
export const MAX_PHOTOS = 3;
export const MAX_BODY = 6 * 1024 * 1024;

export interface Extraction {
  title: string;
  servings: number;
  prepTime: number;
  cookTime: number;
  totalTime: number;
  groups: { name: string; ingredients: string[] }[];
  steps: string[];
  notes: string;
}

function lines(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 150) throw new Error('Invalid list');
  return value.map((line) => readString(line)).filter(Boolean);
}

function readString(value: unknown): string {
  if (typeof value !== 'string' || value.length > 4000) throw new Error('Invalid text');
  return value.trim();
}

function number(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > 100000) throw new Error('Invalid number');
  return value;
}

export function readExtraction(value: unknown): Extraction {
  if (!value || typeof value !== 'object') throw new Error('Invalid extraction');
  const data = value as Record<string, unknown>;
  if (!Array.isArray(data.groups) || data.groups.length > 30) throw new Error('Invalid groups');
  const groups = data.groups.map((group) => ({
    name: readString(group.name),
    ingredients: lines(group.ingredients),
  })).filter((g) => g.ingredients.length);
  const steps = lines(data.steps);
  if (!groups.length && !steps.length) throw new Error('No recipe');
  return {
    title: readString(data.title),
    servings: number(data.servings),
    prepTime: number(data.prepTime),
    cookTime: number(data.cookTime),
    totalTime: number(data.totalTime),
    groups, steps,
    notes: readString(data.notes),
  };
}
