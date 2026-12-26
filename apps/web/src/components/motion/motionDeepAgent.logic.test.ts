import { expect, it } from "vite-plus/test";

import { deepAgentInstructions } from "./motionDeepAgent";

it("keeps the authorized project path in a single JSON record outside executable commands", () => {
  const path = "D:\\工作台\\$project & 10% (final)'s";
  const lines = deepAgentInstructions(path).split("\n");
  const records = lines.filter((line) => line.includes("$project"));
  expect(records).toHaveLength(1);
  expect(JSON.parse(records[0]!)).toBe(path);
});

it("omits project instructions when a path would introduce extra prompt lines", () => {
  for (const path of ["", "  ", "C:\\a\nnext", "a\rb", "a\u2028b", "a\u2029b"]) {
    expect(deepAgentInstructions(path)).toBe("");
  }
});
