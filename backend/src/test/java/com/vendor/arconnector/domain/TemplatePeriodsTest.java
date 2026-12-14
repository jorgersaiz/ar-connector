package com.vendor.arconnector.domain;

import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

class TemplatePeriodsTest {

    private static final LocalDate D1 = LocalDate.of(2026, 12, 1);
    private static final LocalDate D21 = LocalDate.of(2026, 12, 21);

    private static DefaultTemplate t(LocalDate from, LocalDate to) {
        return new DefaultTemplate(null, from, to);
    }

    @Test
    void deletingTheLatestOpenTemplateReopensThePreviousOne() {
        DefaultTemplate previous = t(D1, D21.minusDays(1));
        DefaultTemplate deleted = t(D21, null);

        assertThat(TemplatePeriods.reopenPrevious(deleted, List.of(previous))).contains(previous);
        assertThat(previous.getValidTo()).isNull();
    }

    @Test
    void deletingABoundedTemplateWithNothingAfterLeavesThePreviousOpen() {
        DefaultTemplate previous = t(D1, D21.minusDays(1));
        DefaultTemplate deleted = t(D21, LocalDate.of(2026, 12, 31));

        TemplatePeriods.reopenPrevious(deleted, List.of(previous));
        assertThat(previous.getValidTo()).isNull();
    }

    @Test
    void deletingATemplateInTheMiddleExtendsThePreviousUpToTheNextOne() {
        DefaultTemplate previous = t(D1, D21.minusDays(1));
        DefaultTemplate deleted = t(D21, LocalDate.of(2027, 1, 10));
        DefaultTemplate next = t(LocalDate.of(2027, 1, 11), null);

        TemplatePeriods.reopenPrevious(deleted, List.of(previous, next));
        assertThat(previous.getValidTo()).isEqualTo(LocalDate.of(2027, 1, 10));
        assertThat(next.getValidTo()).isNull();
    }

    @Test
    void aPreviousTemplateThatDoesNotEndTheDayBeforeIsLeftAlone() {
        DefaultTemplate previous = t(D1, LocalDate.of(2026, 12, 10));
        DefaultTemplate deleted = t(D21, null);

        assertThat(TemplatePeriods.reopenPrevious(deleted, List.of(previous))).isEmpty();
        assertThat(previous.getValidTo()).isEqualTo(LocalDate.of(2026, 12, 10));
    }
}
