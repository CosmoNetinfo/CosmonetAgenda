package info.cosmonet.agenda

/**
 * Sceglie il giorno da mostrare nella vista agenda.
 *
 * [giorni] arriva da `groupBy { it.data }.toSortedMap()`, cioè una TreeMap:
 * `containsKey(null)` su una TreeMap lancia NullPointerException. Per questo
 * la selezione (null al primo avvio) va controllata con `?.takeIf` prima di
 * cercare nella mappa: era il crash all'apertura della versione 1.2.0.
 */
fun <T> scegliData(
    giorni: Map<String, List<T>>,
    selezionata: String?,
    oggi: String
): String? =
    selezionata?.takeIf { it in giorni }
        ?: if (oggi in giorni) oggi
        else giorni.keys.firstOrNull { it >= oggi } ?: giorni.keys.lastOrNull()
