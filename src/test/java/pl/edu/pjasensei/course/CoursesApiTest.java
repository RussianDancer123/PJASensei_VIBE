package pl.edu.pjasensei.course;

import com.jayway.jsonpath.JsonPath;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.client.RestTestClient;
import pl.edu.pjasensei.support.Classroom;
import pl.edu.pjasensei.support.IntegrationTest;
import pl.edu.pjasensei.support.TestCognito;
import pl.edu.pjasensei.support.TestIdentityProvider;

@IntegrationTest
class CoursesApiTest {

    private static final String PYTHON = """
            # Podstawy Pythona

            ## Zmienne

            ```python
            x = 1
            ```
            """;

    @Autowired
    RestTestClient http;

    @Autowired
    TestIdentityProvider identityProvider;

    @Autowired
    TestCognito cognito;

    Classroom classroom;

    @BeforeEach
    void setUp() {
        classroom = new Classroom(http, identityProvider, cognito);
    }

    @Test
    void anInstructorAddsACourseTitledByItsFirstHeadingAndListsIt() {
        var taught = classroom.newTaughtClassGroup(1);

        int id = add(taught.instructor().token(), PYTHON, List.of(taught.classGroup()));

        get(taught.instructor().token(), "/api/courses")
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.courses.length()").isEqualTo(1)
                .jsonPath("$.courses[0].id").isEqualTo(id)
                .jsonPath("$.courses[0].title").isEqualTo("Podstawy Pythona")
                .jsonPath("$.courses[0].classGroups").isEqualTo(List.of(taught.classGroup()));
    }

    @Test
    void aFrontMatterTitleWinsAndItsBlockIsStripped() {
        var taught = classroom.newTaughtClassGroup(1);
        var student = taught.students().getFirst();

        int id = add(taught.instructor().token(), """
                ---
                title: "Pętle w Pythonie"
                layout: post
                ---
                # Nagłówek
                Treść.
                """, List.of(taught.classGroup()));

        get(student.token(), "/api/student/courses/" + id)
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.title").isEqualTo("Pętle w Pythonie")
                .jsonPath("$.markdown").isEqualTo("# Nagłówek\nTreść.\n");
    }

    @Test
    void aHashInsideTheTitleStaysButAClosingSequenceGoes() {
        var taught = classroom.newTaughtClassGroup(1);
        var token = taught.instructor().token();
        var groups = List.of(taught.classGroup());
        int sharp = add(token, "# Kurs C#\nTreść.", groups);
        int closed = add(token, "# Kurs Javy ##\nTreść.", groups);
        int longFence = add(token, "````\n```\n# not a title\n````\n# Real title", groups);

        get(token, "/api/courses")
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.courses[?(@.id == %d)].title".formatted(sharp)).isEqualTo("Kurs C#")
                .jsonPath("$.courses[?(@.id == %d)].title".formatted(closed)).isEqualTo("Kurs Javy")
                .jsonPath("$.courses[?(@.id == %d)].title".formatted(longFence)).isEqualTo("Real title");
    }

    @Test
    void aCommentInACodeBlockIsNoTitle() {
        var taught = classroom.newTaughtClassGroup(1);

        post(taught.instructor().token(), """
                ```python
                # not a title
                x = 1
                ```
                ## Only a section
                """, List.of(taught.classGroup()))
                .expectStatus().isBadRequest();
    }

    @Test
    void aCourseWithoutMarkdownTitleOrTaughtClassGroupIsRefused() {
        var taught = classroom.newTaughtClassGroup(1);
        var rival = classroom.newTaughtClassGroup(1);
        var token = taught.instructor().token();
        var mine = List.of(taught.classGroup());

        post(token, "", mine).expectStatus().isBadRequest();
        post(token, "   \n", mine).expectStatus().isBadRequest();
        post(token, "Just text, no heading.\n## Section", mine).expectStatus().isBadRequest();
        post(token, PYTHON, List.of()).expectStatus().isBadRequest();
        post(token, PYTHON, List.of(rival.classGroup())).expectStatus().isBadRequest();
        post(token, PYTHON, List.of(taught.classGroup(), rival.classGroup())).expectStatus().isBadRequest();

        get(token, "/api/courses").expectStatus().isOk().expectBody().jsonPath("$.courses").isEmpty();
    }

    @Test
    void anInstructorListsAndDeletesOnlyTheirOwnCourses() {
        var taught = classroom.newTaughtClassGroup(1);
        var rival = classroom.newTaughtClassGroup(1);
        int first = add(taught.instructor().token(), "# First", List.of(taught.classGroup()));
        int second = add(taught.instructor().token(), "# Second", List.of(taught.classGroup()));
        int theirs = add(rival.instructor().token(), "# Theirs", List.of(rival.classGroup()));

        get(taught.instructor().token(), "/api/courses")
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.courses.length()").isEqualTo(2)
                .jsonPath("$.courses[0].id").isEqualTo(second)
                .jsonPath("$.courses[1].id").isEqualTo(first);

        delete(taught.instructor().token(), theirs).expectStatus().isNotFound();
        delete(taught.instructor().token(), Integer.MAX_VALUE).expectStatus().isNotFound();
        delete(taught.instructor().token(), first).expectStatus().isNoContent();
        delete(taught.instructor().token(), first).expectStatus().isNotFound();

        get(taught.instructor().token(), "/api/courses")
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.courses.length()").isEqualTo(1)
                .jsonPath("$.courses[0].id").isEqualTo(second);
        get(rival.instructor().token(), "/api/courses")
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.courses.length()").isEqualTo(1)
                .jsonPath("$.courses[0].id").isEqualTo(theirs);
    }

    @Test
    void anInstructorReadsOnlyTheirOwnCourse() {
        var taught = classroom.newTaughtClassGroup(1);
        var rival = classroom.newTaughtClassGroup(1);
        int id = add(taught.instructor().token(), PYTHON, List.of(taught.classGroup()));

        get(taught.instructor().token(), "/api/courses/" + id)
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.id").isEqualTo(id)
                .jsonPath("$.title").isEqualTo("Podstawy Pythona")
                .jsonPath("$.markdown").isEqualTo(PYTHON)
                .jsonPath("$.classGroups").isEqualTo(List.of(taught.classGroup()));

        get(rival.instructor().token(), "/api/courses/" + id).expectStatus().isNotFound();
        get(taught.instructor().token(), "/api/courses/" + Integer.MAX_VALUE).expectStatus().isNotFound();
        get(taught.students().getFirst().token(), "/api/courses/" + id).expectStatus().isForbidden();
    }

    @Test
    void aStudentReadsOnlyTheCoursesOfTheirClassGroups() {
        var taught = classroom.newTaughtClassGroup(1);
        var other = classroom.newTaughtClassGroup(1);
        var student = taught.students().getFirst();
        var outsider = other.students().getFirst();
        int id = add(taught.instructor().token(), PYTHON, List.of(taught.classGroup()));

        get(student.token(), "/api/student/courses")
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.courses.length()").isEqualTo(1)
                .jsonPath("$.courses[0].id").isEqualTo(id)
                .jsonPath("$.courses[0].title").isEqualTo("Podstawy Pythona")
                .jsonPath("$.courses[0].classGroups").isEqualTo(List.of(taught.classGroup()));
        get(student.token(), "/api/student/courses/" + id)
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.id").isEqualTo(id)
                .jsonPath("$.title").isEqualTo("Podstawy Pythona")
                .jsonPath("$.markdown").isEqualTo(PYTHON);

        get(outsider.token(), "/api/student/courses").expectStatus().isOk()
                .expectBody().jsonPath("$.courses").isEmpty();
        get(outsider.token(), "/api/student/courses/" + id).expectStatus().isNotFound();
        get(student.token(), "/api/student/courses/" + Integer.MAX_VALUE).expectStatus().isNotFound();
    }

    @Test
    void aStudentDoesNotSeeADeletedCourse() {
        var taught = classroom.newTaughtClassGroup(1);
        var student = taught.students().getFirst();
        int id = add(taught.instructor().token(), PYTHON, List.of(taught.classGroup()));

        delete(taught.instructor().token(), id).expectStatus().isNoContent();

        get(student.token(), "/api/student/courses/" + id).expectStatus().isNotFound();
        get(student.token(), "/api/student/courses").expectStatus().isOk()
                .expectBody().jsonPath("$.courses").isEmpty();
    }

    @Test
    void eachSideIsClosedToTheOtherRole() {
        var taught = classroom.newTaughtClassGroup(1);
        var student = taught.students().getFirst();
        int id = add(taught.instructor().token(), PYTHON, List.of(taught.classGroup()));

        get(student.token(), "/api/courses").expectStatus().isForbidden();
        post(student.token(), PYTHON, List.of(taught.classGroup())).expectStatus().isForbidden();
        delete(student.token(), id).expectStatus().isForbidden();
        get(taught.instructor().token(), "/api/student/courses").expectStatus().isForbidden();
        get(taught.instructor().token(), "/api/student/courses/" + id).expectStatus().isForbidden();
        http.get().uri("/api/courses").exchange().expectStatus().isUnauthorized();
    }

    private RestTestClient.ResponseSpec delete(String token, int id) {
        return http.delete().uri("/api/courses/" + id).header("Authorization", "Bearer " + token).exchange();
    }

    private int add(String token, String markdown, List<String> classGroups) {
        return JsonPath.read(
                post(token, markdown, classGroups)
                        .expectStatus().isCreated()
                        .expectBody(String.class).returnResult().getResponseBody(),
                "$.id");
    }

    private RestTestClient.ResponseSpec post(String token, String markdown, List<String> classGroups) {
        return http.post().uri("/api/courses")
                .header("Authorization", "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("markdown", markdown, "classGroups", classGroups))
                .exchange();
    }

    private RestTestClient.ResponseSpec get(String token, String path) {
        return http.get().uri(path).header("Authorization", "Bearer " + token).exchange();
    }
}
