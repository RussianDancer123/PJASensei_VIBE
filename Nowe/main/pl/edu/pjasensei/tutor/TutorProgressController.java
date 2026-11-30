package pl.edu.pjasensei.tutor;

// NOWE: cały ten plik — Sensei progress / summary / cohort / observe (folder Nowe/main).

import java.util.ArrayList;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.client.RestClientException;
import pl.edu.pjasensei.assignment.AssignmentStore;
import tools.jackson.databind.JsonNode;

/**
 * Lab progress and grade snapshots for the results UI. Spring only proxies the AI; it does not score.
 * Fizycznie: {@code Nowe/main/...} (pakiet nadal {@code pl.edu.pjasensei.tutor}).
 */
@RestController
class TutorProgressController {

    private static final Logger log = LoggerFactory.getLogger(TutorProgressController.class);

    private final TutorSessions sessions;
    private final AiClient ai;
    private final AssignmentStore store;

    TutorProgressController(TutorSessions sessions, AiClient ai, AssignmentStore store) {
        this.sessions = sessions;
        this.ai = ai;
        this.store = store;
    }

    @GetMapping("/api/student/assignments/{id}/tutor-session")
    JsonNode studentProgress(@PathVariable long id, JwtAuthenticationToken authentication) {
        return sessions.withSession(linkOf(id, authentication.getName()), ai::progress);
    }

    @PostMapping("/api/student/assignments/{id}/tutor-session/summary")
    JsonNode studentSummary(@PathVariable long id, JwtAuthenticationToken authentication) {
        return sessions.withSession(linkOf(id, authentication.getName()), ai::summarize);
    }

    /**
     * Cohort results for one Assignment the Instructor sent. Missing AI sessions stay empty — UI must
     * not invent scores.
     */
    @GetMapping("/api/assignments/{id}/tutor-results")
    CohortResults instructorResults(@PathVariable long id, JwtAuthenticationToken authentication) {
        store.titleOf(id, authentication.getName())
                .orElseThrow(() -> new TutorRefused(HttpStatus.NOT_FOUND, "You sent no such Assignment."));
        var sessionsOut = new ArrayList<StudentResult>();
        Integer sum = 0;
        int scored = 0;
        for (var recipient : store.recipientAddressesOf(id)) {
            var link = sessions.linkOf(id, recipient.sub());
            if (link.isEmpty() || link.get().sessionId() == null) {
                sessionsOut.add(StudentResult.empty(recipient));
                continue;
            }
            try {
                var progress = ai.progress(link.get().sessionId());
                sessionsOut.add(StudentResult.from(recipient, progress));
                if (progress.path("lab_score").isNumber()) {
                    sum += progress.path("lab_score").asInt();
                    scored++;
                }
            } catch (RestClientException e) {
                log.warn("Could not read tutor progress for {}", recipient.sub(), e);
                sessionsOut.add(StudentResult.empty(recipient));
            }
        }
        Double avg = scored == 0 ? null : Math.round((sum * 10.0) / scored) / 10.0;
        return new CohortResults(id, avg, sessionsOut);
    }

    @GetMapping("/api/assignments/{id}/tutor-results/{studentSub}")
    JsonNode instructorObserve(
            @PathVariable long id, @PathVariable String studentSub, JwtAuthenticationToken authentication) {
        store.titleOf(id, authentication.getName())
                .orElseThrow(() -> new TutorRefused(HttpStatus.NOT_FOUND, "You sent no such Assignment."));
        var link = sessions.linkOf(id, studentSub)
                .filter(l -> l.sessionId() != null)
                .orElseThrow(() -> new TutorRefused(HttpStatus.NOT_FOUND, "No tutor session for this Student."));
        return ai.observe(link.sessionId());
    }

    private TutorSessions.SessionLink linkOf(long assignment, String studentSub) {
        return sessions.linkOf(assignment, studentSub)
                .orElseThrow(() -> new TutorRefused(HttpStatus.NOT_FOUND, "You have no such Assignment."));
    }

    @ExceptionHandler
    ProblemDetail refused(TutorRefused refused) {
        return ProblemDetail.forStatusAndDetail(refused.status(), refused.getMessage());
    }

    @ExceptionHandler
    ProblemDetail aiFailed(RestClientException e) {
        log.warn("The AI did not answer progress properly", e);
        return ProblemDetail.forStatusAndDetail(
                HttpStatus.BAD_GATEWAY, "The tutor progress is unavailable right now.");
    }

    record CohortResults(long assignmentId, Double avgLabScore, List<StudentResult> sessions) {}

    record StudentResult(
            String sub,
            String studentNumber,
            Integer labScore,
            Integer goalsDone,
            Integer goalsTotal,
            Boolean completed,
            Integer hintsUsed,
            Integer penalties,
            Integer frustrationStreak,
            Boolean stuck,
            Boolean finished,
            boolean hasSession) {

        static StudentResult empty(AssignmentStore.RecipientAddress recipient) {
            return new StudentResult(
                    recipient.sub(),
                    recipient.studentNumber(),
                    null,
                    null,
                    null,
                    null,
                    null,
                    null,
                    null,
                    null,
                    recipient.finished(),
                    false);
        }

        static StudentResult from(AssignmentStore.RecipientAddress recipient, JsonNode progress) {
            return new StudentResult(
                    recipient.sub(),
                    recipient.studentNumber(),
                    numberOrNull(progress, "lab_score"),
                    numberOrNull(progress, "goals_done"),
                    numberOrNull(progress, "goals_total"),
                    boolOrNull(progress, "completed"),
                    numberOrNull(progress, "hints_used"),
                    numberOrNull(progress, "penalties_count"),
                    numberOrNull(progress, "frustration_streak"),
                    boolOrNull(progress, "stuck"),
                    recipient.finished(),
                    true);
        }

        private static Integer numberOrNull(JsonNode node, String field) {
            return node.path(field).isNumber() ? node.path(field).asInt() : null;
        }

        private static Boolean boolOrNull(JsonNode node, String field) {
            return node.path(field).isBoolean() ? node.path(field).asBoolean() : null;
        }
    }
}
