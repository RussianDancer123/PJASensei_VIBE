package pl.edu.pjasensei.course;

import java.util.Optional;
import java.util.regex.Pattern;

/**
 * The title and the Markdown of a Course, read from what the Instructor wrote. A Jekyll-style front
 * matter with a {@code title} wins and is stripped; otherwise the title is the first {@code # } heading
 * outside a code block, read as CommonMark reads it, so that the front end's renderer agrees.
 */
record CourseMarkdown(String title, String markdown) {

    private static final Pattern FRONT_MATTER = Pattern.compile("\\A---\\R(.*?)\\R---[ \\t]*(?:\\R|\\z)", Pattern.DOTALL);
    private static final Pattern FRONT_MATTER_TITLE = Pattern.compile("(?m)^title:[ \\t]*(.*?)[ \\t]*$");
    private static final Pattern FENCE = Pattern.compile("^ {0,3}(`{3,}|~{3,})(.*)$");
    // A closing run of "#" counts only after a space, so "# C#" keeps its "#".
    private static final Pattern HEADING = Pattern.compile("^ {0,3}#[ \\t]+(.*?)(?:[ \\t]+#+)?[ \\t]*$");

    static Optional<CourseMarkdown> of(String written) {
        var markdown = written.replace("\uFEFF", "");
        var frontMatter = FRONT_MATTER.matcher(markdown);
        if (frontMatter.find()) {
            var title = FRONT_MATTER_TITLE.matcher(frontMatter.group(1));
            if (title.find() && !unquoted(title.group(1)).isBlank()) {
                return Optional.of(new CourseMarkdown(unquoted(title.group(1)), markdown.substring(frontMatter.end())));
            }
            markdown = markdown.substring(frontMatter.end());
        }
        var body = markdown;
        return firstHeading(body).map(title -> new CourseMarkdown(title, body));
    }

    private static Optional<String> firstHeading(String markdown) {
        String fence = null;
        for (var line : markdown.split("\\R")) {
            var fenceLine = FENCE.matcher(line);
            if (fenceLine.matches()) {
                var run = fenceLine.group(1);
                if (fence == null) {
                    fence = run;
                    continue;
                }
                // Closed by a run of the same character, at least as long, with nothing after it.
                if (run.charAt(0) == fence.charAt(0) && run.length() >= fence.length() && fenceLine.group(2).isBlank()) {
                    fence = null;
                }
                continue;
            }
            if (fence != null) {
                continue;
            }
            var heading = HEADING.matcher(line);
            if (heading.matches() && !heading.group(1).isBlank()) {
                return Optional.of(heading.group(1));
            }
        }
        return Optional.empty();
    }

    private static String unquoted(String value) {
        if (value.length() >= 2 && (value.startsWith("\"") && value.endsWith("\"")
                || value.startsWith("'") && value.endsWith("'"))) {
            return value.substring(1, value.length() - 1).strip();
        }
        return value;
    }
}
