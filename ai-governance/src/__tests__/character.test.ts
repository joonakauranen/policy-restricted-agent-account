import { describe, expect, it } from "bun:test";
import { character } from "../index";

describe("Character Configuration", () => {
  it("should override the message handler template for local models", () => {
    expect(character.templates?.messageHandlerTemplate).toBeTruthy();
    const template = String(character.templates?.messageHandlerTemplate);
    expect(template).toContain("TRANSFER_ETH");
    expect(template).toContain("PAY_USD");
    expect(template).not.toContain("REPLY,TRANSFER_ETH");
    expect(template).not.toContain('include "FACTS"');
  });

  it("should have a stable character id and not teach dummy hashes", () => {
    expect(character.id).toBe("8f3c1a2e-6b47-4d91-a5e8-0c9f2b7d4e11");
    expect(character.system).toContain("TRANSFER_ETH");
    expect(character.system).toContain("Never say MOCK_TRANSFER");
    const examples = JSON.stringify(character.messageExamples);
    expect(examples).toContain("0x280f674D6433083a967dfE9d45D53bA8Ca12e9e3");
    expect(examples).not.toContain("ababab");
    expect(examples).not.toContain("MOCK_TRANSFER");
  });
});
