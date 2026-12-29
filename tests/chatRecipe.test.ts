import { describe, expect, it } from 'vitest';
import { isSharedLink, parseSharedRecipe } from '../src/lib/chatRecipe';
import { recipeSizeEstimate } from '../src/lib/storage';

describe('recipes from chat', () => {
  it('reads a formatted answer without including the conversation', () => {
    const source = `Natuurlijk! Dit is een makkelijk recept.

## 🥞 **Bananenpannenkoeken (voor 2 personen)**
**Bereidingstijd:** 15 minuten

### 🛒 Ingrediënten
- **1** banaan
- 2 eieren
- ½ tl kaneel

### 👩‍🍳 Bereiding
1. **Prak** de banaan en roer de eieren en kaneel erdoor.
2. Bak de pannenkoekjes aan beide kanten.

---
Wil je dat ik het recept aanpas?`;
    const { recipe } = parseSharedRecipe(source);
    expect(recipe.title).toBe('Bananenpannenkoeken');
    expect(recipe.servings).toBe(2);
    expect(recipe.ingredientGroups[0].ingredients.map((i) => i.quantity)).toEqual([1, 2, 0.5]);
    expect(recipe.steps).toHaveLength(2);
    expect(recipe.steps[0].text).toMatch(/^Prak de/);
    expect(recipe.steps[1].text).toBe('Bak de pannenkoekjes aan beide kanten.');
  });

  it('keeps accents, fractions, and punctuation intact in an encoded link', () => {
    const source = 'Crème & fruit\n2 servings\nIngredients\n1/2 cup cream\nInstructions\n1. Mix + chill.';
    const { recipe } = parseSharedRecipe(new URLSearchParams('text=' + encodeURIComponent(source)).get('text')!);
    expect(recipe.title).toBe('Crème & fruit');
    expect(recipe.steps[0].text).toBe('Mix + chill.');
  });

  it('rejects link-only shares, empty answers and oversized links', () => {
    expect(isSharedLink('My chat\nhttps://chatgpt.com/share/example')).toBe(true);
    expect(() => parseSharedRecipe('https://chatgpt.com/share/example')).toThrow(/link naar een gesprek/);
    expect(() => parseSharedRecipe('Just a title')).toThrow(/ingrediënten of stappen/);
    expect(() => parseSharedRecipe('a'.repeat(24001))).toThrow(/24\.000/);
  });
});

it('estimates text and cover data independently and skips an empty library', () => {
  expect(recipeSizeEstimate([], [])).toBeNull();
  const result = recipeSizeEstimate([{ title: 'é' }, { title: 'a' }], [5000]);
  expect(result?.textPerThousand).toBe(13500);
  expect(result?.perThousand).toBe(2513500);
});
