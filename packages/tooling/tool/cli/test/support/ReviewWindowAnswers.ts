/**
 * The GitHub reads behind one review window, scripted as the lines the read printed.
 *
 * @packageDocumentation
 */
import * as A from "effect/Array";
import * as Str from "effect/String";
import { recordedGithub, restPullRequest } from "./YeetGithub.ts";
import type { GithubAnswer } from "./YeetGithub.ts";

type Answer = string | "fail" | "clipped";
export interface Answers {
  readonly pull?: Answer;
  readonly suites?: Answer;
  readonly timeline?: Answer;
}

type Endpoint = "pull" | "suites" | "timeline";

const endpointOf = (path: string): Endpoint =>
  Str.includes("/timeline")(path) ? "timeline" : Str.includes("/check-suites")(path) ? "suites" : "pull";

const linesOf = (text: string): ReadonlyArray<string> =>
  A.filter(A.map(Str.split(text, "\n"), Str.trim), Str.isNonEmpty);

const restBody = (endpoint: Endpoint, text: string): unknown => {
  if (endpoint === "timeline") {
    return A.map(linesOf(text), (line) => {
      const [event, createdAt] = Str.split(line, "\t");
      return { event, created_at: createdAt };
    });
  }
  if (endpoint === "suites") {
    const instants = linesOf(text);
    return { total_count: A.length(instants), check_suites: A.map(instants, (created_at) => ({ created_at })) };
  }
  return restPullRequest({ number: 42, created_at: Str.trim(text) });
};

export const reviewAnswer =
  (answers: Answers) =>
  (path: string): GithubAnswer => {
    const endpoint = endpointOf(path);
    const answer = answers[endpoint] ?? "fail";
    if (answer === "fail") return { status: 403, body: { message: "API rate limit exceeded" } };
    if (answer === "clipped") return { body: endpoint === "timeline" ? [{ event: 42 }] : { clipped: true } };
    return { body: restBody(endpoint, answer) };
  };

export const reviewGithub = (answers: Answers) => recordedGithub(({ path }) => reviewAnswer(answers)(path));
