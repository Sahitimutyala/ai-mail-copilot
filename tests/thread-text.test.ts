import { describe, expect, it } from "vitest";
import { htmlToText, limitThread, shortenLinks, stripQuoted } from "@/lib/gmail/thread-text";
import type { ThreadMessage } from "@/lib/types";

const msg = (id: string, text: string): ThreadMessage => ({
  id,
  from: { name: "Sam", email: "sam@example.com" },
  date: "2026-12-15T10:00:00.000Z",
  text,
});

describe("stripQuoted", () => {
  it("drops Gmail quoted history", () => {
    const text =
      "Thursday works.\n\nOn Mon, 14 Dec 2026 at 10:00, Sarah <s@x.com> wrote:\n> Can we move the meeting?\n> Thanks";
    expect(stripQuoted(text)).toBe("Thursday works.");
  });

  it("handles the 'wrote:' line wrapped onto two lines", () => {
    const text =
      "Sounds good.\n\nOn Mon, 14 Dec 2026 at 10:00, Sarah Connor <sarah@example.com>\nwrote:\n> old text";
    expect(stripQuoted(text)).toBe("Sounds good.");
  });

  it("drops Outlook original-message blocks", () => {
    const text =
      "See attached.\r\n\r\n-----Original Message-----\r\nFrom: A\r\nSent: today\r\nold";
    expect(stripQuoted(text)).toBe("See attached.");
  });

  it("drops signatures and mobile footers", () => {
    expect(stripQuoted("Done.\n\nSent from my iPhone")).toBe("Done.");
    expect(stripQuoted("Done.\n-- \nSam Lee\nCEO")).toBe("Done.");
  });

  it("keeps an all-quote message rather than returning nothing", () => {
    expect(stripQuoted("> only quoted")).toBe("> only quoted");
  });

  it("leaves a normal message untouched", () => {
    expect(stripQuoted("Hi,\n\nThe report is ready.\n\nSam")).toBe(
      "Hi,\n\nThe report is ready.\n\nSam"
    );
  });
});

describe("shortenLinks", () => {
  it("replaces long tracking links with the domain, keeps short ones", () => {
    const long = `https://c.gle/${"A".repeat(200)}?sAs=1`;
    expect(shortenLinks(`Finish setup\n<${long}>\n`)).toBe(
      "Finish setup\n[link: c.gle]\n"
    );
    expect(shortenLinks("See https://example.com/docs")).toBe(
      "See https://example.com/docs"
    );
  });
});

describe("htmlToText", () => {
  it("converts paragraphs and line breaks, drops styles and quotes", () => {
    const html =
      "<style>p{color:red}</style><p>Hello&nbsp;there</p><div>Line 2<br>Line 3</div><blockquote>old</blockquote>";
    expect(htmlToText(html)).toBe("Hello there\nLine 2\nLine 3");
  });
});

describe("limitThread", () => {
  it("keeps everything when under budget", () => {
    const out = limitThread([msg("1", "a"), msg("2", "b")]);
    expect(out.omitted).toBe(0);
    expect(out.messages.map((m) => m.id)).toEqual(["1", "2"]);
  });

  it("keeps the newest messages, oldest-first, and counts the rest", () => {
    const messages = ["1", "2", "3", "4"].map((id) => msg(id, "x".repeat(40)));
    const out = limitThread(messages, 100, 1000);
    expect(out.messages.map((m) => m.id)).toEqual(["3", "4"]);
    expect(out.omitted).toBe(2);
  });

  it("always keeps the newest message, truncated", () => {
    const out = limitThread([msg("1", "y".repeat(50))], 10, 20);
    expect(out.messages).toHaveLength(1);
    expect(out.messages[0].text).toBe(`${"y".repeat(20)}…`);
  });
});
