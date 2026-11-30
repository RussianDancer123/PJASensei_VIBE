package pl.edu.pjasensei.assignment;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

/** Assignments, their recipients and their StudentRepositories. */
@Component
// NOWE: class + titleOf / recipientAddressesOf / RecipientAddress / AssignmentSummary są public —
// potrzebne dla Nowe/.../TutorProgressController (cohort).
public class AssignmentStore {

    private final JdbcClient jdbc;
    private final TransactionTemplate transaction;

    AssignmentStore(JdbcClient jdbc, TransactionTemplate transaction) {
        this.jdbc = jdbc;
        this.transaction = transaction;
    }

    boolean isInstructor(String sub) {
        return jdbc.sql("SELECT EXISTS (SELECT 1 FROM instructors WHERE sub = ?)")
                .param(sub)
                .query(Boolean.class)
                .single();
    }

    long save(String title, String sourceUrl, String snapshot, String instructorSub, Collection<String> recipients) {
        return transaction.execute(status -> {
            long id = jdbc.sql("""
                            INSERT INTO assignments (title, source_url, snapshot_repository, instructor_sub)
                            VALUES (?, ?, ?, ?)
                            RETURNING id
                            """)
                    .params(title, sourceUrl, snapshot, instructorSub)
                    .query(Long.class)
                    .single();
            for (String recipient : recipients) {
                jdbc.sql("INSERT INTO assignment_recipients (assignment_id, student_sub) VALUES (?, ?)")
                        .params(id, recipient)
                        .update();
            }
            return id;
        });
    }

    /** The snapshot of an Assignment, if this Instructor is the one who sent it. */
    Optional<String> snapshotOf(long assignment, String instructorSub) {
        return jdbc.sql("SELECT snapshot_repository FROM assignments WHERE id = ? AND instructor_sub = ?")
                .params(assignment, instructorSub)
                .query(String.class)
                .optional();
    }

    List<Recipient> recipientsWithoutRepository(long assignment) {
        return jdbc.sql("""
                        SELECT s.sub, s.student_number
                        FROM assignment_recipients r
                        JOIN students s ON s.sub = r.student_sub
                        LEFT JOIN student_repositories sr
                            ON sr.assignment_id = r.assignment_id AND sr.student_sub = r.student_sub
                        WHERE r.assignment_id = ? AND sr.student_sub IS NULL
                        ORDER BY s.student_number
                        """)
                .param(assignment)
                .query(Recipient.class)
                .list();
    }

    /** Another request for the same Assignment may have just saved this one, which is then done. */
    void saveRepository(long assignment, String studentSub, String repositoryName, String sshUrl) {
        jdbc.sql("""
                        INSERT INTO student_repositories (assignment_id, student_sub, repository_name, ssh_url)
                        VALUES (?, ?, ?, ?)
                        ON CONFLICT (assignment_id, student_sub) DO NOTHING
                        """)
                .params(assignment, studentSub, repositoryName, sshUrl)
                .update();
    }

    /** The newest first. A recipient whose StudentRepository was never made has nothing to start. */
    List<AssignmentSummary> assignmentsWithRepositoryOf(String studentSub) {
        return assignmentsWithRepositoryAddressesOf(studentSub).stream()
                .map(a -> new AssignmentSummary(a.id(), a.title(), a.finished()))
                .toList();
    }

    /** As {@link #assignmentsWithRepositoryOf}, with the SSH address of each StudentRepository. */
    List<AssignmentWithAddress> assignmentsWithRepositoryAddressesOf(String studentSub) {
        return jdbc.sql("""
                        SELECT a.id, a.title, sr.ssh_url, sr.finished
                        FROM student_repositories sr JOIN assignments a ON a.id = sr.assignment_id
                        WHERE sr.student_sub = ?
                        ORDER BY a.id DESC
                        """)
                .param(studentSub)
                .query(AssignmentWithAddress.class)
                .list();
    }

    Optional<StudentRepository> studentRepositoryOf(long assignment, String studentSub) {
        return jdbc.sql("""
                        SELECT a.title AS assignment_title, sr.repository_name, sr.ssh_url, sr.finished
                        FROM student_repositories sr JOIN assignments a ON a.id = sr.assignment_id
                        WHERE sr.assignment_id = ? AND sr.student_sub = ?
                        """)
                .params(assignment, studentSub)
                .query(StudentRepository.class)
                .optional();
    }

    /** Sets or clears the Finished mark. False when this Student has no StudentRepository for the Assignment. */
    boolean markFinished(long assignment, String studentSub, boolean finished) {
        return jdbc.sql("UPDATE student_repositories SET finished = ? WHERE assignment_id = ? AND student_sub = ?")
                .params(finished, assignment, studentSub)
                .update() == 1;
    }

    /** The newest first. Instructor lists have no Finished mark of their own. */
    List<AssignmentSummary> assignmentsSentBy(String instructorSub) {
        return jdbc.sql("SELECT id, title, CAST(NULL AS BOOLEAN) AS finished FROM assignments WHERE instructor_sub = ? ORDER BY id DESC")
                .param(instructorSub)
                .query(AssignmentSummary.class)
                .list();
    }

    /** The title of an Assignment, if this Instructor is the one who sent it. */
    public Optional<String> titleOf(long assignment, String instructorSub) {
        return jdbc.sql("SELECT title FROM assignments WHERE id = ? AND instructor_sub = ?")
                .params(assignment, instructorSub)
                .query(String.class)
                .optional();
    }

    /** Every recipient, with the SSH address and Finished mark of their StudentRepository, both null if they have none. */
    public List<RecipientAddress> recipientAddressesOf(long assignment) {
        return jdbc.sql("""
                        SELECT s.sub, s.student_number, sr.ssh_url, sr.finished
                        FROM assignment_recipients r
                        JOIN students s ON s.sub = r.student_sub
                        LEFT JOIN student_repositories sr
                            ON sr.assignment_id = r.assignment_id AND sr.student_sub = r.student_sub
                        WHERE r.assignment_id = ?
                        ORDER BY s.student_number
                        """)
                .param(assignment)
                .query(RecipientAddress.class)
                .list();
    }

    record Recipient(String sub, String studentNumber) {}

    public record RecipientAddress(String sub, String studentNumber, String sshUrl, Boolean finished) {}

    /** {@code finished} is set for a Student's own Assignments; null on an Instructor's sent list. */
    public record AssignmentSummary(long id, String title, Boolean finished) {}

    record AssignmentWithAddress(long id, String title, String sshUrl, boolean finished) {}

    record StudentRepository(String assignmentTitle, String repositoryName, String sshUrl, boolean finished) {}
}
