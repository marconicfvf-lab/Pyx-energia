import { describe, expect, it } from "vitest";

describe("ambiente dos testes", () => {
  it("roda no fuso de America/Recife", () => {
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe("America/Recife");
    expect(new Date("2031-06-10T15:00:00.000Z").getHours()).toBe(12);
  });
});
