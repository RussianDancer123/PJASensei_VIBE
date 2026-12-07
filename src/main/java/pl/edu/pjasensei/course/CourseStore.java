package pl.edu.pjasensei.course;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.Arrays;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

/** Courses and the ClassGroups they are given to. */
@Component
class CourseStore {

    private static final String SUMMARY = """
            SELECT c.id, c.title, array_agg(g.class_group ORDER BY g.class_group) AS class_groups
            FROM courses c JOIN course_class_groups g ON g.course_id = c.id
            """;

    private final JdbcClient jdbc;
    private final TransactionTemplate transaction;

    CourseStore(JdbcClient jdbc, TransactionTemplate transaction) {
        this.jdbc = jdbc;
        this.transaction = transaction;
    }

    long save(CourseMarkdown course, String instructorSub, Collection<String> classGroups) {
        return transaction.execute(status -> {
            long id = jdbc.sql("INSERT INTO courses (title, markdown, instructor_sub) VALUES (?, ?, ?) RETURNING id")
                    .params(course.title(), course.markdown(), instructorSub)
                    .query(Long.class)
                    .single();
            for (String classGroup : classGroups) {
                jdbc.sql("INSERT INTO course_class_groups (course_id, class_group) VALUES (?, ?)")
                        .params(id, classGroup)
                        .update();
            }
            return id;
        });
    }

    /** The newest first. */
    List<CourseSummary> coursesOf(String instructorSub) {
        return jdbc.sql(SUMMARY + "WHERE c.instructor_sub = ? GROUP BY c.id ORDER BY c.id DESC")
                .param(instructorSub)
                .query((row, n) -> summary(row))
                .list();
    }

    /** Empty when there is no such Course or someone else wrote it. */
    Optional<OwnCourse> courseOf(long course, String instructorSub) {
        return jdbc.sql("""
                        SELECT c.id, c.title, c.markdown, array_agg(g.class_group ORDER BY g.class_group) AS class_groups
                        FROM courses c JOIN course_class_groups g ON g.course_id = c.id
                        WHERE c.id = ? AND c.instructor_sub = ?
                        GROUP BY c.id
                        """)
                .params(course, instructorSub)
                .query((row, n) -> new OwnCourse(
                        row.getLong("id"),
                        row.getString("title"),
                        row.getString("markdown"),
                        Arrays.asList((String[]) row.getArray("class_groups").getArray())))
                .optional();
    }

    /** False when there is no such Course or someone else wrote it. */
    boolean delete(long course, String instructorSub) {
        return jdbc.sql("DELETE FROM courses WHERE id = ? AND instructor_sub = ?")
                .params(course, instructorSub)
                .update() == 1;
    }

    /** The newest first, with only the ClassGroups this Student is in now. */
    List<CourseSummary> coursesFor(String studentSub) {
        return jdbc.sql(SUMMARY + """
                        JOIN class_group_members m ON m.class_group = g.class_group AND m.student_sub = ?
                        GROUP BY c.id ORDER BY c.id DESC
                        """)
                .param(studentSub)
                .query((row, n) -> summary(row))
                .list();
    }

    Optional<Course> courseFor(long course, String studentSub) {
        return jdbc.sql("""
                        SELECT c.id, c.title, c.markdown
                        FROM courses c
                        WHERE c.id = ? AND EXISTS (
                            SELECT 1 FROM course_class_groups g
                            JOIN class_group_members m ON m.class_group = g.class_group
                            WHERE g.course_id = c.id AND m.student_sub = ?)
                        """)
                .params(course, studentSub)
                .query(Course.class)
                .optional();
    }

    private static CourseSummary summary(ResultSet row) throws SQLException {
        var classGroups = (String[]) row.getArray("class_groups").getArray();
        return new CourseSummary(row.getLong("id"), row.getString("title"), Arrays.asList(classGroups));
    }

    record CourseSummary(long id, String title, List<String> classGroups) {}

    record Course(long id, String title, String markdown) {}

    /** What its Instructor sees of a Course: also whom they gave it to. */
    record OwnCourse(long id, String title, String markdown, List<String> classGroups) {}
}
