package com.vendor.arconnector.domain;

import java.time.LocalDate;
import java.util.List;
import java.util.Optional;

/** Reglas de encadenamiento de los rangos de validez de las plantillas de una persona. */
public final class TemplatePeriods {

    private TemplatePeriods() {
    }

    /**
     * Al borrar una plantilla, la que terminaba justo el día antes (normalmente porque la nueva la cerró
     * al crearse) se alarga para cubrir el hueco: hasta el fin de la borrada o, si ninguna otra empieza
     * después, sin fin. Devuelve la plantilla modificada, si la hay.
     *
     * @param deleted la plantilla que se borra
     * @param others  el resto de plantillas de la persona (sin la borrada)
     */
    public static Optional<DefaultTemplate> reopenPrevious(DefaultTemplate deleted, List<DefaultTemplate> others) {
        LocalDate dayBefore = deleted.getValidFrom().minusDays(1);
        Optional<DefaultTemplate> previous = others.stream()
                .filter(t -> dayBefore.equals(t.getValidTo()))
                .findFirst();
        previous.ifPresent(p -> {
            boolean laterExists = others.stream().anyMatch(t -> t.getValidFrom().isAfter(deleted.getValidFrom()));
            p.setValidTo(laterExists ? deleted.getValidTo() : null);
        });
        return previous;
    }
}
