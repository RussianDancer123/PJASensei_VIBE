package pl.edu.pjasensei.tutor;

// NOWE: cały ten plik — API tests for Sensei progress / scoring passthrough / empty cohort (folder Nowe/test).

import java.util.List;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.client.RestTestClient;
import pl.edu.pjasensei.support.Classroom;
import pl.edu.pjasensei.support.Classroom.Person;
import pl.edu.pjasensei.support.IntegrationTest;
import pl.edu.pjasensei.support.TestAi;
import pl.edu.pjasensei.support.TestCognito;
import pl.edu.pjasensei.support.TestGitea;
import pl.edu.pjasensei.support.TestIdentityProvider;

@IntegrationTest
@TestPropertySource(properties = "pjasensei.assignments.allowed-source-hosts=source.test")
class TutorProgressApiTest {

    @Autowired
    RestTestClient http;

    @Autowired
    TestIdentityProvider identityProvider;

    @Autowired
    TestCognito cognito;

    @Autowired
    TestGitea gitea;

    @Autowired
    TestAi ai;

    Classroom classroom;

    @BeforeEach
    void setUp() {
        classroom = new Classroom(http, identityProvider, cognito);
    }

    @AfterEach
    void tearDown() {
        ai.behaveNormally();
    }

    @Test
    void studentProgressComesFromTheAiWithoutInventedScores() {
        var work = newWork();

        http.get()
                .uri("/api/student/assignments/{id}/tutor-session", work.assignment())
                .header("Authorization", "Bearer " + work.student().token())
                .exchange()
                .expectStatus()
                .isOk()
                .expectBody()
                .jsonPath("$.lab_score")
                .isEqualTo(0)
                .jsonPath("$.completed")
                .isEqualTo(false);
    }

    @Test
    void messageScoringFieldsPassThroughAsReplyExtras() {
        var work = newWork();
        ai.answerMessagesWith(
                """
                {"answer":"ok","prompt_score":8,"prompt_feedback":"solid","penalty_applied":false,\
                "lab_score":3,"goal_progress":[{"goal":"g1","status":"in_progress"}]}
                """);

        http.post()
                .uri("/api/student/assignments/{id}/tutor-session/messages", work.assignment())
                .header("Authorization", "Bearer " + work.student().token())
                .contentType(MediaType.APPLICATION_JSON)
                .body("{\"content\":\"hello\"}")
                .exchange()
                .expectStatus()
                .isOk()
                .expectBody()
                .jsonPath("$.reply")
                .isEqualTo("ok")
                .jsonPath("$.prompt_score")
                .isEqualTo(8)
                .jsonPath("$.lab_score")
                .isEqualTo(3)
                .jsonPath("$.goal_progress[0].goal")
                .isEqualTo("g1");
    }

    @Test
    void instructorSeesEmptySessionRowsUntilStudentsChat() {
        var work = newWork();

        http.get()
                .uri("/api/assignments/{id}/tutor-results", work.assignment())
                .header("Authorization", "Bearer " + work.instructor().token())
                .exchange()
                .expectStatus()
                .isOk()
                .expectBody()
                .jsonPath("$.avgLabScore")
                .isEmpty()
                .jsonPath("$.sessions[0].hasSession")
                .isEqualTo(false)
                .jsonPath("$.sessions[0].labScore")
                .isEmpty();
    }

    private Work newWork() {
        var taught = classroom.newTaughtClassGroup(1);
        var student = taught.students().getFirst();
        int assignment = classroom.send(
                taught.instructor(), "Sorting", gitea.newSourceRepository().url(), List.of(student));
        return new Work(taught.instructor(), student, assignment);
    }

    private record Work(Person instructor, Person student, int assignment) {}
}
