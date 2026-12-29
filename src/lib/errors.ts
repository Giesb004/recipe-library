/** Maps technical errors to clear, actionable messages for users. */
export class UserFacingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UserFacingError';
  }
}

function errorName(err: unknown): string {
  if (err && typeof err === 'object') {
    const e = err as { name?: unknown; inner?: unknown };
    if (e.name === 'QuotaExceededError') return 'QuotaExceededError';
    if (e.inner && typeof e.inner === 'object' && (e.inner as { name?: unknown }).name === 'QuotaExceededError') {
      return 'QuotaExceededError';
    }
    if (typeof e.name === 'string') return e.name;
  }
  return '';
}

export function isQuotaError(err: unknown): boolean {
  return errorName(err) === 'QuotaExceededError';
}

export function toUserMessage(err: unknown, fallback = 'Er ging iets mis. Wat je hebt ingevuld is bewaard. Probeer het opnieuw.'): string {
  if (err instanceof UserFacingError) return err.message;
  const name = errorName(err);
  if (name === 'QuotaExceededError') {
    return 'Er is geen opslagruimte meer voor deze app. Maak een back-up, maak ruimte vrij (bijvoorbeeld door grote foto’s of oude recepten te verwijderen) en probeer het opnieuw. Er is niets verwijderd.';
  }
  if (name === 'DatabaseClosedError' || name === 'OpenFailedError' || name === 'InvalidStateError') {
    return 'Je recepten konden niet worden geopend. Sluit andere tabbladen met deze app en laad de pagina opnieuw. In een privévenster werkt de opslag soms niet.';
  }
  if (name === 'VersionError') {
    return 'Deze pagina is ouder dan de gegevens op dit apparaat. Laad de pagina opnieuw om de app bij te werken.';
  }
  if (name === 'AbortError') return 'De actie is geannuleerd.';
  if (name === 'NotAllowedError') return 'De browser gaf geen toestemming.';
  return fallback;
}
