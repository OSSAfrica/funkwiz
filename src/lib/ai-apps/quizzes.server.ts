import { and, count, desc, eq, inArray, isNull } from "drizzle-orm";
import {
  aiAppSpace,
  hostedTenant,
  member,
  organization,
  quiz as quizTable,
  user,
} from "@/db/schema";
import { hostedMode, workspaceMode, type AuthSettings } from "../auth-policy";
import { parseQuiz, type Cover, type Question } from "../quiz";
import { prepareQuizForStorage } from "../quiz-storage";
import { schoolEmailAllowed } from "../school-access.server";
import { isWorkspaceRole } from "../workspace-policy";
import type { Database } from "./connections.server";

/** Said to the app, which puts it right or tells the teacher. Nothing changed. */
export class Refusal extends Error {}

/** An app that runs away must not fill the site's storage. */
export const MOST_QUIZZES = 500;

export type Teacher = {
  id: string;
  /** Where new quizzes go. Null where there are no workspaces. */
  home: string | null;
  /** Every workspace the teacher still belongs to. */
  workspaces: string[];
};

/** Checked on every request, because access can end after an app was let in. */
export async function teacherNow(
  db: Database,
  settings: AuthSettings,
  userId: string,
  clientId?: string,
): Promise<Teacher | null> {
  const person = await db
    .select({ email: user.email, verified: user.emailVerified })
    .from(user)
    .where(eq(user.id, userId))
    .get();
  if (!person) return null;
  const hosted = hostedMode(settings);
  if (
    hosted
      ? !person.verified
      : !(await schoolEmailAllowed(person.email, settings))
  )
    return null;
  if (!workspaceMode(settings))
    return { id: userId, home: null, workspaces: [] };
  const memberships = await db
    .select({ id: member.organizationId, role: member.role })
    .from(member)
    .where(eq(member.userId, userId))
    .orderBy(member.createdAt, member.id);
  const workspaces = memberships
    .filter(({ role }) => isWorkspaceRole(role))
    .map(({ id }) => id);
  const own = hosted
    ? await db
        .select({ id: hostedTenant.organizationId })
        .from(hostedTenant)
        .where(eq(hostedTenant.userId, userId))
        .get()
    : undefined;
  const chosen = clientId ? await spaceOf(db, userId, clientId) : undefined;
  // A space the teacher has left no longer counts.
  const home =
    [chosen, own?.id].find((id) => id && workspaces.includes(id)) ??
    workspaces[0];
  return home ? { id: userId, home, workspaces } : null;
}

export async function spaceOf(db: Database, userId: string, clientId: string) {
  const row = await db
    .select({ id: aiAppSpace.organizationId })
    .from(aiAppSpace)
    .where(
      and(eq(aiAppSpace.userId, userId), eq(aiAppSpace.clientId, clientId)),
    )
    .get();
  return row?.id;
}
export async function chooseSpace(
  db: Database,
  userId: string,
  clientId: string,
  organizationId: string,
) {
  const belongs = await db
    .select({ role: member.role })
    .from(member)
    .where(
      and(eq(member.userId, userId), eq(member.organizationId, organizationId)),
    )
    .get();
  if (!isWorkspaceRole(belongs?.role))
    throw new Error("Choose a workspace you belong to.");
  await db
    .insert(aiAppSpace)
    .values({ userId, clientId, organizationId })
    .onConflictDoUpdate({
      target: [aiAppSpace.userId, aiAppSpace.clientId],
      set: { organizationId },
    });
}

/** Only quizzes this teacher wrote, in places they can still open. */
const ownedBy = ({ id, home, workspaces }: Teacher) =>
  and(
    eq(quizTable.ownerId, id),
    home === null
      ? isNull(quizTable.workspaceId)
      : inArray(quizTable.workspaceId, workspaces),
  );

const linkTo = (origin: string, id: string) =>
  new URL(`/?quiz=${id}`, origin).href;
const versionOf = (updatedAt: Date) => String(updatedAt.getTime());
const GONE =
  "This teacher has no quiz with that id. Use list_quizzes to see what there is.";

const PAGE = 50;
export async function listOwnQuizzes(
  db: Database,
  teacher: Teacher,
  origin: string,
  page: number,
) {
  const rows = await db
    .select({
      id: quizTable.id,
      title: quizTable.title,
      description: quizTable.description,
      questions: quizTable.questions,
      updatedAt: quizTable.updatedAt,
      visibility: quizTable.visibility,
      workspace: organization.name,
    })
    .from(quizTable)
    .leftJoin(organization, eq(organization.id, quizTable.workspaceId))
    .where(ownedBy(teacher))
    .orderBy(desc(quizTable.updatedAt), quizTable.id)
    .limit(PAGE + 1)
    .offset((page - 1) * PAGE);
  return {
    quizzes: rows.slice(0, PAGE).map((row) => ({
      id: row.id,
      title: row.title,
      description: row.description,
      questionCount: row.questions.length,
      lastChanged: row.updatedAt.toISOString(),
      sharedWithWorkspace: row.visibility === "workspace",
      ...(row.workspace && { workspace: row.workspace }),
      link: linkTo(origin, row.id),
    })),
    ...(rows.length > PAGE && { nextPage: page + 1 }),
  };
}

async function findQuiz(db: Database, teacher: Teacher, id: string) {
  const row = await db
    .select()
    .from(quizTable)
    .where(and(eq(quizTable.id, id), ownedBy(teacher)))
    .get();
  if (!row) throw new Refusal(GONE);
  return row;
}

const describeQuestion = (question: Question, index: number) => ({
  number: index + 1,
  id: question.id,
  prompt: question.prompt,
  correctAnswer: question.answers[question.correctIndex],
  wrongAnswers: question.answers.filter(
    (_, answer) => answer !== question.correctIndex,
  ),
  seconds: question.duration,
});

const QUESTIONS_AT_ONCE = 40;
export async function readOwnQuiz(
  db: Database,
  teacher: Teacher,
  origin: string,
  id: string,
  from: number,
) {
  const row = await findQuiz(db, teacher, id);
  if (from > row.questions.length)
    throw new Refusal(`It has only ${row.questions.length} questions.`);
  const end = from - 1 + QUESTIONS_AT_ONCE;
  return {
    id: row.id,
    version: versionOf(row.updatedAt),
    title: row.title,
    description: row.description,
    cover: row.cover,
    questionCount: row.questions.length,
    link: linkTo(origin, row.id),
    questions: row.questions.map(describeQuestion).slice(from - 1, end),
    ...(row.questions.length > end && { continueFromQuestion: end + 1 }),
  };
}

export type NewQuestion = {
  prompt: string;
  correctAnswer: string;
  wrongAnswers: string[];
  seconds?: number;
};

/** Puts the correct answer somewhere at random: models favor the same place. */
function arrange(correct: string, wrong: string[]) {
  const answers = [correct, ...wrong].map((answer) => answer.trim());
  if (new Set(answers.map((answer) => answer.toLowerCase())).size !== 4)
    throw new Refusal(
      `Each answer must be different. Check the answers with “${answers[0]}”.`,
    );
  const [random] = crypto.getRandomValues(new Uint32Array(1));
  const correctIndex = random! % 4;
  const arranged = answers.slice(1);
  arranged.splice(correctIndex, 0, answers[0]!);
  return { answers: arranged, correctIndex };
}
const questionFrom = (question: NewQuestion): Question => ({
  id: crypto.randomUUID(),
  prompt: question.prompt,
  ...arrange(question.correctAnswer, question.wrongAnswers),
  duration: question.seconds ?? 20,
});

/** The same rules as the editor, whose messages already say what is wrong. */
function checked(value: Parameters<typeof parseQuiz>[0]) {
  try {
    return prepareQuizForStorage(value);
  } catch (error) {
    throw new Refusal(
      `${error instanceof Error ? error.message : "That quiz isn’t valid."} Nothing was saved.`,
    );
  }
}

export async function createOwnQuiz(
  db: Database,
  teacher: Teacher,
  origin: string,
  input: {
    title: string;
    description?: string;
    cover?: Cover;
    questions: NewQuestion[];
  },
) {
  const quiz = checked({
    id: crypto.randomUUID(),
    title: input.title,
    description: input.description ?? "",
    cover: input.cover,
    questions: input.questions.map(questionFrom),
  });
  const held = await db
    .select({ quizzes: count() })
    .from(quizTable)
    .where(eq(quizTable.ownerId, teacher.id))
    .get();
  if ((held?.quizzes ?? 0) >= MOST_QUIZZES)
    throw new Refusal(
      `This teacher has ${MOST_QUIZZES} quizzes, the most an app can fill. They can delete some in Funkwiz.`,
    );
  const now = new Date();
  await db.insert(quizTable).values({
    id: quiz.id,
    ownerId: teacher.id,
    workspaceId: teacher.home,
    title: quiz.title,
    description: quiz.description,
    cover: quiz.cover,
    questions: quiz.questions,
    createdAt: now,
    updatedAt: now,
  });
  const space = teacher.home
    ? await db
        .select({ name: organization.name })
        .from(organization)
        .where(eq(organization.id, teacher.home))
        .get()
    : undefined;
  return {
    id: quiz.id,
    version: versionOf(now),
    title: quiz.title,
    questionCount: quiz.questions.length,
    ...(space && { workspace: space.name }),
    link: linkTo(origin, quiz.id),
  };
}

type Contents = {
  title: string;
  description: string;
  cover: Cover;
  questions: Question[];
};
export type QuestionChange = { id: string } & Partial<NewQuestion>;

/** Saves only when nobody, the teacher included, saved in between. */
async function change(
  db: Database,
  teacher: Teacher,
  origin: string,
  id: string,
  version: string,
  edit: (quiz: Contents) => Contents,
) {
  const row = await findQuiz(db, teacher, id);
  const changed = () =>
    new Refusal(
      "This quiz changed since you read it, so nothing was saved. Read it again first.",
    );
  if (versionOf(row.updatedAt) !== version) throw changed();
  const quiz = checked({ ...edit(row), id });
  const now = new Date(Math.max(Date.now(), row.updatedAt.getTime() + 1));
  const saved = await db
    .update(quizTable)
    .set({
      title: quiz.title,
      description: quiz.description,
      cover: quiz.cover,
      questions: quiz.questions,
      updatedAt: now,
    })
    .where(
      and(
        eq(quizTable.id, id),
        ownedBy(teacher),
        eq(quizTable.updatedAt, row.updatedAt),
      ),
    )
    .returning({ id: quizTable.id });
  if (!saved.length) throw changed();
  return {
    id,
    version: versionOf(now),
    title: quiz.title,
    questionCount: quiz.questions.length,
    link: linkTo(origin, id),
  };
}

export const addQuestions = (
  db: Database,
  teacher: Teacher,
  origin: string,
  input: { id: string; version: string; questions: NewQuestion[] },
) =>
  change(db, teacher, origin, input.id, input.version, (quiz) => ({
    ...quiz,
    questions: [...quiz.questions, ...input.questions.map(questionFrom)],
  }));

function changeQuestion(question: Question, asked: QuestionChange): Question {
  const answersChange =
    asked.correctAnswer !== undefined || asked.wrongAnswers !== undefined;
  if (answersChange && !(asked.correctAnswer && asked.wrongAnswers))
    throw new Refusal(
      "To change the answers, give correctAnswer and all three wrongAnswers.",
    );
  return {
    ...question,
    prompt: asked.prompt ?? question.prompt,
    duration: asked.seconds ?? question.duration,
    ...(answersChange && arrange(asked.correctAnswer!, asked.wrongAnswers!)),
  };
}

export const changeOwnQuiz = (
  db: Database,
  teacher: Teacher,
  origin: string,
  input: {
    id: string;
    version: string;
    title?: string;
    description?: string;
    cover?: Cover;
    questions?: QuestionChange[];
  },
) =>
  change(db, teacher, origin, input.id, input.version, (quiz) => {
    const asked = new Map(input.questions?.map((one) => [one.id, one]));
    for (const id of asked.keys())
      if (!quiz.questions.some((question) => question.id === id))
        throw new Refusal(`There is no question with the id ${id}.`);
    return {
      title: input.title ?? quiz.title,
      description: input.description ?? quiz.description,
      cover: input.cover ?? quiz.cover,
      questions: quiz.questions.map((question) => {
        const one = asked.get(question.id);
        return one ? changeQuestion(question, one) : question;
      }),
    };
  });
