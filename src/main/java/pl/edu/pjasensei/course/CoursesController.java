package pl.edu.pjasensei.course;

import java.util.HashSet;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import pl.edu.pjasensei.identity.TaughtClassGroups;

/**
 * Courses as their Instructor sees them: only the ones they wrote. A saved Course is never edited;
 * the Instructor deletes it and adds it again.
 */
@RestController
class CoursesController {

    private final CourseStore store;
    private final TaughtClassGroups taughtClassGroups;

    CoursesController(CourseStore store, TaughtClassGroups taughtClassGroups) {
        this.store = store;
        this.taughtClassGroups = taughtClassGroups;
    }

    @PostMapping("/api/courses")
    @ResponseStatus(HttpStatus.CREATED)
    Created add(@RequestBody NewCourse course, JwtAuthenticationToken authentication) {
        if (course.markdown() == null || course.markdown().isBlank()) {
            throw new CourseRefused(HttpStatus.BAD_REQUEST, "The Course has no Markdown.");
        }
        var written = CourseMarkdown.of(course.markdown()).orElseThrow(() -> new CourseRefused(
                HttpStatus.BAD_REQUEST,
                "Give the Course a title: a heading like \"# Title\", or \"title:\" in a front matter."));
        if (course.classGroups() == null || course.classGroups().isEmpty()) {
            throw new CourseRefused(HttpStatus.BAD_REQUEST, "Choose at least one ClassGroup.");
        }
        var classGroups = new HashSet<>(course.classGroups());
        if (!taughtClassGroups.of(authentication.getToken()).containsAll(classGroups)) {
            throw new CourseRefused(HttpStatus.BAD_REQUEST, "You can give a Course only to ClassGroups you teach.");
        }
        return new Created(store.save(written, authentication.getName(), classGroups));
    }

    @GetMapping("/api/courses")
    Courses list(JwtAuthenticationToken authentication) {
        return new Courses(store.coursesOf(authentication.getName()));
    }

    /** Shown to its Instructor as the Students of its ClassGroups see it. */
    @GetMapping("/api/courses/{id}")
    CourseStore.OwnCourse read(@PathVariable long id, JwtAuthenticationToken authentication) {
        return store.courseOf(id, authentication.getName())
                .orElseThrow(() -> new CourseRefused(HttpStatus.NOT_FOUND, "You have no such Course."));
    }

    @DeleteMapping("/api/courses/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void delete(@PathVariable long id, JwtAuthenticationToken authentication) {
        if (!store.delete(id, authentication.getName())) {
            throw new CourseRefused(HttpStatus.NOT_FOUND, "You have no such Course.");
        }
    }

    @ExceptionHandler
    ProblemDetail refused(CourseRefused refused) {
        return ProblemDetail.forStatusAndDetail(refused.status(), refused.getMessage());
    }

    record NewCourse(String markdown, List<String> classGroups) {}

    record Created(long id) {}

    record Courses(List<CourseStore.CourseSummary> courses) {}
}
