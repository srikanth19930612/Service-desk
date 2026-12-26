import { describe, expect, it } from "vitest";
import { bounceKind, readBounce, sendRefusals } from "./bounce";
import { bareSubject, realMessageId, threadHeaders } from "./thread";

const TYPE = 'multipart/report; report-type=delivery-status; boundary="b"';

describe("why a mail came back", () => {
  it("tells a wrong address from a refusal, a full mailbox and a large mail", () => {
    for (const code of ["5.1.1", "5.1.10", "5.1.2", "5.4.1", "5.2.1"]) expect(bounceKind(code)).toBe("ADDRESS");
    for (const code of ["5.7.1", "5.7.193", "5.7.26"]) expect(bounceKind(code, "User unknown")).toBe("REFUSED");
    expect(bounceKind("5.2.2")).toBe("FULL");
    expect(bounceKind("5.3.4")).toBe("SIZE");
    expect(bounceKind(null, "550 no such user here")).toBe("ADDRESS");
    expect(bounceKind("5.0.0", "something odd")).toBe("OTHER");
  });

  it("reads each person of a report, with the address we wrote to", () => {
    const text = "Reporting-MTA: dns; x\r\n\r\nOriginal-Recipient: rfc822;Priya@a.example\r\nFinal-Recipient: rfc822;priya.nair@b.example\r\nAction: failed\r\nStatus: 5.1.1\r\nDiagnostic-Code: smtp;550 5.1.1\r\n User unknown\r\n\r\nFinal-Recipient: rfc822;meera@a.example\r\nAction: delivered\r\nStatus: 2.0.0\r\n";
    const r = readBounce(TYPE, text, "Message-ID: <ours@desk.example>\r\n", "<thread@desk.example>");
    expect(r?.failures.map((f) => [f.address, f.kind])).toEqual([["priya@a.example", "ADDRESS"], ["priya.nair@b.example", "ADDRESS"]]);
    expect(r?.failures[0].detail).toContain("User unknown");
    expect(r?.ids).toEqual(["<thread@desk.example>", "<ours@desk.example>"]);
  });

  it("is not one: another kind of mail, a delay, a read receipt", () => {
    const failed = "Final-Recipient: rfc822;a@b.example\nAction: failed\nStatus: 5.1.1\n";
    expect(readBounce("text/plain", failed, "", "")).toBeNull();
    expect(readBounce('multipart/report; report-type=disposition-notification; boundary="b"', failed, "", "")).toBeNull();
    expect(readBounce(TYPE, failed.replace("failed", "delayed").replace("5.1.1", "4.4.7"), "", "")).toBeNull();
  });

  it("reads what our own mail server refused while sending, not what it asks to try again", () => {
    expect(sendRefusals({ rejectedErrors: [{ recipient: "A@B.example", response: "550 5.1.1 User unknown", responseCode: 550 }, { recipient: "c@b.example", response: "451 later", responseCode: 451 }] })).toEqual([{ address: "a@b.example", kind: "ADDRESS", code: "5.1.1", detail: "550 5.1.1 User unknown" }]);
    expect(sendRefusals(null)).toEqual([]);
  });
});

describe("the headers of a thread", () => {
  it("takes Re and Fwd off, and knows our own stand-in ids", () => {
    expect(bareSubject("RE: Fwd: re:  Printer   down")).toBe("Printer down");
    expect(realMessageId("<a@b>")).toBe("<a@b>");
    expect(realMessageId("<key@inbound>")).toBeNull();
    expect(realMessageId(null)).toBeNull();
  });

  it("names the first mail always, the newest ones, and answers the last", () => {
    const had = Array.from({ length: 20 }, (_, i) => `<${i}@d>`);
    const h = threadHeaders("<mail@c>", "<root@d>", had);
    expect(h.inReplyTo).toBe("<19@d>");
    const refs = h.references.split(" ");
    expect(refs.slice(0, 3)).toEqual(["<mail@c>", "<root@d>", "<0@d>"]);
    expect(refs.at(-1)).toBe("<19@d>");
    expect(refs.length).toBe(11);
    expect(threadHeaders("<mail@c>", "<root@d>", []).inReplyTo).toBe("<mail@c>");
  });
});
