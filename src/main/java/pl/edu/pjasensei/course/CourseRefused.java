package pl.edu.pjasensei.course;

import org.springframework.http.HttpStatus;

/** A request that cannot go ahead, with a reason the person asking can read. */
class CourseRefused extends RuntimeException {

    private final HttpStatus status;

    CourseRefused(HttpStatus status, String reason) {
        super(reason);
        this.status = status;
    }

    HttpStatus status() {
        return status;
    }
}
