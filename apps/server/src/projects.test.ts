import { it, expect } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildApp } from "./app.js";

it("validates projects and persists independent IDs across migrations and restarts", async () => {
  const dir = mkdtempSync(join(tmpdir(), "annota-"));
  let app = buildApp(dir);
  try {
    const url = "/api/projects";
    expect((await app.inject(url)).json()).toEqual([]);
    const post = (name: string) =>
      app.inject({ method: "POST", url, payload: { name } });
    for (const name of [" ", "a".repeat(81), "a\0b"])
      expect((await post(name)).statusCode).toBe(400);
    const first = await post("  Roads  ");
    expect(first.statusCode).toBe(201);
    expect(first.json().name).toBe("Roads");
    const second = await post("Birds");
    expect(first.json().id).not.toEqual(second.json().id);
    await app.close();
    app = buildApp(dir);
    const list = (await app.inject(url)).json();
    expect(list).toHaveLength(2);
    expect(list).toEqual(expect.arrayContaining([first.json(), second.json()]));
  } finally {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
it("rejects foreign hosts and cross-origin writes", async () => {
  const dir = mkdtempSync(join(tmpdir(), "annota-"));
  const app = buildApp(dir);
  try {
    expect(
      (
        await app.inject({
          url: "/api/projects",
          headers: { host: "foreign.example" },
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          url: "/api/projects",
          method: "POST",
          headers: { origin: "https://foreign.example" },
          payload: { name: "x" },
        })
      ).statusCode,
    ).toBe(403);
  } finally {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
