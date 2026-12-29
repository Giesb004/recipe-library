import { UserFacingError } from './errors';
import { parseRecipeText } from './recipeParser';

export const linkHint = 'Dit is een link naar een gesprek. Selecteer en deel in ChatGPT de recepttekst, of kopieer het antwoord en tik op Plakken uit ChatGPT.';

export function isSharedLink(text: string): boolean {
  return /^https?:\/\/\S+$/i.test(text.trim()) ||
    (/https?:\/\/(?:chatgpt\.com|chat\.openai\.com)\/(?:share|c)\//i.test(text) && text.trim().split('\n').length <= 3);
}

/** Clean common ChatGPT Markdown while keeping the unedited source for review. */
export function cleanChatText(text: string): string {
  const lines = text.replace(/\r/g, '').split('\n').map((raw) => raw.trim()
    .replace(/^`{3}.*$/, '')
    .replace(/^>\s*/, '')
    .replace(/^#{1,6}\s+/, '')
    .replace(/\*\*|__|`/g, '')
    .replace(/^(?:\p{Extended_Pictographic}|\uFE0F|\u200D|\s)+/u, '')
    .replace(/^[-=*_]{3,}$/, '')
    .trim());
  const title = lines.findIndex((line) => line && !/^(?:(?:zeker|natuurlijk|sure|of course)(?:[!.,:—]|$)|(?:hier (?:is|heb je)|here[’']s)\b)/i.test(line));
  if (title >= 0) {
    lines.splice(0, title);
    // Keep a title with a serving count from being swallowed as metadata.
    lines[0] = lines[0].replace(/^(.+?)\s+\((?:voor |for )?(\d+\s+(?:personen|porties|servings|people))\)$/i, '$1\n$2');
  }
  const followup = lines.findIndex((line) => /^(?:wil je dat ik|zal ik|would you like me to)\b/i.test(line));
  return (followup < 0 ? lines : lines.slice(0, followup)).join('\n').trim();
}

export function parseSharedRecipe(text: string) {
  if (text.length > 24000) throw new UserFacingError('Kies één recept van maximaal 24.000 tekens.');
  if (isSharedLink(text)) throw new UserFacingError(linkHint);
  const result = parseRecipeText(cleanChatText(text));
  if (!result.recipe.steps.length && !result.recipe.ingredientGroups.some((group) => group.ingredients.length)) {
    throw new UserFacingError('Geen ingrediënten of stappen gevonden. Kopieer het hele recept en probeer het opnieuw.');
  }
  return result;
}
