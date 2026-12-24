import { describe, expect, it } from "vitest";

import { studentEmailSchema } from "./student-email";

describe("studentEmailSchema", () => {
  it.each([
    ["ana@inlumine.ual.es", "ana@inlumine.ual.es"],
    ["ana@ual.es", "ana@ual.es"],
    ["  Ana@INLUMINE.ual.es ", "ana@inlumine.ual.es"],
  ])("accepts %j as %s", (input, email) => {
    expect(studentEmailSchema().parse(input)).toBe(email);
  });

  it.each([
    "",
    "not an email",
    "ana@gmail.com",
    "ana@evil.ual.es",
    "ana@ual.es.evil.com",
    "ana@inlumine.ual.es@gmail.com",
  ])("rejects %j", (input) => {
    expect(studentEmailSchema().safeParse(input).success).toBe(false);
  });

  it.each([
    ["  ", "empty"],
    ["not an email", "invalid"],
    ["ana@gmail.com", "not a student"],
  ])("explains %j with only the text for it: %s", (input, text) => {
    const schema = studentEmailSchema({
      invalid: (issue) => (issue.input === "" ? "empty" : "invalid"),
      notStudent: () => "not a student",
    });

    const messages = schema
      .safeParse(input)
      .error?.issues.map((issue) => issue.message);

    expect(messages).toEqual([text]);
  });

  it("asks for the text on every parse, so it follows the language", () => {
    let language = "en";
    const schema = studentEmailSchema({ notStudent: () => language });
    const message = () =>
      schema.safeParse("ana@gmail.com").error?.issues[0]?.message;

    expect(message()).toBe("en");
    language = "es";
    expect(message()).toBe("es");
  });
});
