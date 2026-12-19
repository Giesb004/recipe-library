// The installed Android app handles this POST locally, including offline.
// Redirect with a fragment so the recipe is never sent as a query to Pages.
const recipeScope = self.registration.scope;
const shareAction = new URL('receive-recipe', recipeScope).href;
self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'POST' || request.url !== shareAction) return;
  event.respondWith(receiveRecipe(request));
});

async function receiveRecipe(request) {
  const redirect = (query) => Response.redirect(recipeScope + '#/import?' + new URLSearchParams(query), 303);
  if (Number(request.headers.get('Content-Length')) > 256000) return redirect({ share: 'long' });
  try {
    const form = await request.formData();
    const text = String(form.get('text') || form.get('url') || '').trim();
    if (!text) return redirect({ share: 'empty' });
    if (text.length > 24000) return redirect({ share: 'long' });
    return redirect({ text });
  } catch {
    return redirect({ share: 'empty' });
  }
}
