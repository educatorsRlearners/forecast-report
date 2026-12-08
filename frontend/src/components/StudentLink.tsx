import { Link } from "../router";
import { supportPath } from "../routes";

/** A student's name as a link to that student's support report. Only instructor screens use it. */
export function StudentLink({ studentId, name, classId, week, back }: { studentId: string; name: string; classId: string; week?: number; back?: string }) {
  return <Link to={supportPath(studentId, { classId, week, back })}>{name}</Link>;
}
