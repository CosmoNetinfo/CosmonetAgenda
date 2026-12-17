package info.cosmonet.agenda

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class AgendaLogicTest {

    // Regressione crash 1.2.0: al primo avvio la selezione è null e la mappa
    // dei giorni è una TreeMap (toSortedMap), dove containsKey(null) lancia
    // NullPointerException e l'app si chiudeva subito all'apertura.
    @Test
    fun selezioneNullaAlPrimoAvvioNonCrash() {
        val giorni = mapOf(
            "2026-12-17" to listOf("a"),
            "2026-12-18" to listOf("b")
        ).toSortedMap()
        assertEquals("2026-12-17", scegliData(giorni, null, "2026-12-17"))
    }

    @Test
    fun selezioneValidaVieneRispettata() {
        val giorni = mapOf(
            "2026-12-17" to listOf("a"),
            "2026-12-18" to listOf("b")
        ).toSortedMap()
        assertEquals("2026-12-18", scegliData(giorni, "2026-12-18", "2026-12-17"))
    }

    @Test
    fun selezioneSparitaRicadeSulProssimoGiorno() {
        val giorni = mapOf(
            "2026-12-20" to listOf("a"),
            "2026-12-21" to listOf("b")
        ).toSortedMap()
        assertEquals("2026-12-20", scegliData(giorni, "2026-12-19", "2026-12-19"))
    }

    @Test
    fun nessunGiornoNessunaScelta() {
        assertNull(scegliData(emptyMap<String, List<String>>().toSortedMap(), null, "2026-12-17"))
    }
}
