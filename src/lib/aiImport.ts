import { MAX_BODY, MAX_PHOTOS, MAX_TEXT, readExtraction, type Extraction } from './aiRecipe';
import { UserFacingError } from './errors';
import { createId } from './ids';
import { recipePhoto } from './image';
import { parseIngredient } from './ingredientParser';
import { detectLanguage, emptyRecipe, type ParseResult } from './recipeParser';
import { convertTemperaturesInText } from './units';

export type AiSource = string | File[];

export function toDraft(data: Extraction): ParseResult {
  const recipe = emptyRecipe();
  recipe.title = data.title;
  recipe.servings = data.servings || null;
  recipe.prepTime = data.prepTime || null;
  recipe.cookTime = data.cookTime || null;
  recipe.totalTime = data.totalTime || null;
  recipe.notes = data.notes;
  recipe.language = detectLanguage([data.title, ...data.groups.flatMap((g) => g.ingredients), ...data.steps].join('\n'));
  if (data.groups.length) {
    recipe.ingredientGroups = data.groups.map((group) => ({
      id: createId(),
      name: group.name || null,
      ingredients: group.ingredients.map((line) => parseIngredient(line)),
    }));
  }
  recipe.steps = data.steps.map((line) => ({ id: createId(), text: convertTemperaturesInText(line).text }));
  const warnings = ['AI can misread recipes. Check the amounts, times and temperatures against the original.'];
  if (!recipe.title) warnings.push('Please enter a title.');
  if (!recipe.servings) warnings.push('Set the number of servings to enable scaling.');
  if (!data.groups.length) warnings.push('No ingredients were found.');
  if (!recipe.steps.length) warnings.push('No preparation steps were found.');
  return { recipe, warnings };
}

export function inputProblem(source: AiSource) {
  if (typeof source === 'string') {
    if (!source.trim()) return 'Paste the recipe first.';
    if (source.trim().length > MAX_TEXT) return 'Trim the recipe to 16,000 characters for AI import.';
  } else if (!source.length || source.length > MAX_PHOTOS) {
    return 'Choose up to three photos for one AI import.';
  }
  return null;
}

export async function recognizeRecipe(source: AiSource, key: string, signal: AbortSignal): Promise<ParseResult> {
  const problem = inputProblem(source);
  if (problem) throw new UserFacingError(problem);
  const photos: string[] = [];
  if (typeof source !== 'string') {
    for (const file of source) {
      signal.throwIfAborted();
      photos.push(await recipePhoto(file));
    }
  }
  const body = JSON.stringify(typeof source === 'string' ? { text: source.trim() } : { photos });
  if (new Blob([body]).size > MAX_BODY) throw new UserFacingError('These photos are too large. Try fewer photos or crop the pages.');
  signal.throwIfAborted();
  const response = await fetch('https://recipe-library-ai.koengiesbers.workers.dev/api/recognize', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
    credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', body, signal,
  });
  if (response.status === 401) throw new UserFacingError('Check your private import code and try again.');
  if (response.status === 413) throw new UserFacingError('Try fewer photos or crop the pages.');
  if (response.status === 429) throw new UserFacingError('Too many AI imports. Wait a minute or use offline import.');
  if (response.status === 422) throw new UserFacingError('No readable recipe found. Try a clearer photo of the written recipe or paste the text.');
  if (!response.ok) throw new UserFacingError('AI is unavailable or the daily allowance is exhausted. You can still import on this device.');
  return toDraft(readExtraction(await response.json()));
}
