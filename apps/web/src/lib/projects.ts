import type { Project as ProjectRow } from "../../../server/src/database/schema";
export type Project = ProjectRow & { imageCount: number };
export async function request<T>(name?: string): Promise<T> {
  const response = await fetch(
    "/api/projects",
    name === undefined
      ? {}
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name }),
        },
  );
  if (!response.ok)
    throw Error(
      response.status === 400
        ? "Check the project name."
        : "Local server unavailable.",
    );
  return response.json();
}
