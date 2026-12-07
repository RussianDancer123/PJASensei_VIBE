-- Lectures an Instructor writes in Markdown. A Course is not Work: nothing else refers to it.
CREATE TABLE courses (
    id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    title          text NOT NULL,
    markdown       text NOT NULL,
    instructor_sub text NOT NULL REFERENCES instructors (sub)
);

-- Who sees a Course follows current membership of these ClassGroups. No foreign key: ClassGroups
-- exist only as names in class_group_members.
CREATE TABLE course_class_groups (
    course_id   bigint NOT NULL REFERENCES courses (id) ON DELETE CASCADE,
    class_group text NOT NULL,
    PRIMARY KEY (course_id, class_group)
);
