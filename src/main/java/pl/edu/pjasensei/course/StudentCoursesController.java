package pl.edu.pjasensei.course;

import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

/** The Courses of the ClassGroups a Student is in right now. */
@RestController
class StudentCoursesController {

    private final CourseStore store;

    StudentCoursesController(CourseStore store) {
        this.store = store;
    }

    @GetMapping("/api/student/courses")
    Courses list(JwtAuthenticationToken authentication) {
        return new Courses(store.coursesFor(authentication.getName()));
    }

    @GetMapping("/api/student/courses/{id}")
    CourseStore.Course read(@PathVariable long id, JwtAuthenticationToken authentication) {
        return store.courseFor(id, authentication.getName())
                .orElseThrow(() -> new CourseRefused(HttpStatus.NOT_FOUND, "You have no such Course."));
    }

    @ExceptionHandler
    ProblemDetail refused(CourseRefused refused) {
        return ProblemDetail.forStatusAndDetail(refused.status(), refused.getMessage());
    }

    record Courses(List<CourseStore.CourseSummary> courses) {}
}
