/**
 * Selects an available locale for a requested language without crossing writing scripts.
 * @param {string} language Requested BCP 47 language tag
 * @param {string[]} availableLocales Actual catalogue IDs owned by the caller
 * @returns {string | undefined} Matching catalogue ID, preserving its original spelling
 */
export function matchLocale(language, availableLocales) {
    const normalized = language.toLowerCase();
    const exact = availableLocales.find(locale => locale.toLowerCase() === normalized);
    if (exact !== undefined) {
        return exact;
    }

    const requested = parseLocale(normalized);
    if (!requested || !requested.language || requested.language === 'und') {
        return undefined;
    }
    const expanded = requested.maximize();
    let compatible;
    for (const id of availableLocales) {
        const candidate = parseLocale(id);
        if (!candidate || candidate.language !== requested.language) {
            continue;
        }
        const candidateExpanded = candidate.maximize();
        if (candidateExpanded.script !== expanded.script) {
            continue;
        }
        if (candidateExpanded.region === expanded.region) {
            return id;
        }
        compatible ??= id;
    }
    return compatible;
}

function parseLocale(language) {
    try {
        return new Intl.Locale(language);
    } catch (error) {
        if (error instanceof RangeError) {
            return undefined;
        }
        throw error;
    }
}
