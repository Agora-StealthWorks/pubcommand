import { describe, expect, it } from "vitest";
import { effectiveSmsTarget, isSmsApiUrl, listCodesOf, pageOverrides, publicationSmsProblems, publicationSmsReady, readSmsSignupAnswer, smsSignupPayload, publicationSmsStatus } from "./sms";

const API = "https://dnzkifeab6.execute-api.us-east-1.amazonaws.com/Prod/PostSMSSignup";
const pub = { smsEnabled: true, smsApiUrl: API, smsSystem: "iterablev2", smsListCodes: "FMSMS", smsSourceCode: "X3266B00", smsCampaignName: "SAT_LAUNCH" };
const noOverrides = { listCodes: "", sourceCode: "", campaignName: "" };

describe("publication SMS settings", () => {
  it("is ready only when switched on and complete", () => {
    expect(publicationSmsReady(pub)).toBe(true);
    expect(publicationSmsReady({ ...pub, smsEnabled: false })).toBe(false);
    expect(publicationSmsReady(null)).toBe(false);
    expect(publicationSmsProblems({ ...pub, smsListCodes: " , " })).toEqual(["Add at least one default list code."]);
    expect(publicationSmsProblems({ ...pub, smsSystem: "" })).toHaveLength(1);
  });

  it("accepts only public https API addresses", () => {
    expect(isSmsApiUrl(API)).toBe(true);
    for (const bad of ["http://example.com/x", "https://localhost/x", "https://127.0.0.1/x", "https://[::1]/x", "https://user:pw@example.com", "https://metadata.internal/", "not a url"]) {
      expect(isSmsApiUrl(bad)).toBe(false);
    }
  });
});

describe("what a form sends", () => {
  it("uses the publication's defaults unless the form overrides them", () => {
    expect(effectiveSmsTarget(pub, noOverrides)).toEqual({ apiUrl: API, system: "iterablev2", listCodes: ["FMSMS"], sourceCode: "X3266B00", campaignName: "SAT_LAUNCH" });
    const own = effectiveSmsTarget(pub, { listCodes: "A, B, A", sourceCode: "S1", campaignName: "C1" });
    expect(own.listCodes).toEqual(["A", "B"]);
    expect(own.sourceCode).toBe("S1");
    expect(own.campaignName).toBe("C1");
  });

  it("builds the plugin's payload: 1 + 10 digits, one listCode or several listCodes", () => {
    const visitor = { phone: "+15551234567", email: "a@b.co", consentText: "I agree", sourceUrl: "https://x.test/l/f", ip: "1.2.3.4", userAgent: "UA" };
    const one = smsSignupPayload(effectiveSmsTarget(pub, noOverrides), visitor);
    expect(one).toMatchObject({ system: "iterablev2", phoneNumber: "15551234567", emailAddress: "a@b.co", listCode: "FMSMS", sourceCode: "X3266B00", campaignName: "SAT_LAUNCH", ipAddress: "1.2.3.4", userAgent: "UA", consentText: "I agree" });
    expect(one).not.toHaveProperty("listCodes");
    const many = smsSignupPayload(effectiveSmsTarget(pub, { ...noOverrides, listCodes: "A,B" }), { ...visitor, email: null, sourceCode: "URL1" });
    expect(many).toMatchObject({ listCodes: ["A", "B"], emailAddress: "", sourceCode: "URL1" });
    expect(many).not.toHaveProperty("listCode");
  });

  it("lets ?sourcecode= and ?campaignname= on the page override", () => {
    expect(pageOverrides("https://x.test/l/f?sourcecode=ABC&campaignname=Z")).toEqual({ sourceCode: "ABC", campaignName: "Z" });
    expect(pageOverrides("https://x.test/l/f")).toEqual({});
    expect(pageOverrides(null)).toEqual({});
  });

  it("treats only status success as delivered", () => {
    expect(readSmsSignupAnswer(true, { status: "success" })).toEqual({ ok: true });
    expect(readSmsSignupAnswer(true, { status: "failed", message: "Invalid phone" })).toEqual({ ok: false, message: "Invalid phone" });
    expect(readSmsSignupAnswer(false, null).ok).toBe(false);
  });

  it("splits list codes", () => {
    expect(listCodesOf(" A ,B,,A ")).toEqual(["A", "B"]);
    expect(listCodesOf(null)).toEqual([]);
  });
});

describe("publication SMS status", () => {
  const blank = { smsEnabled: false, smsApiUrl: null, smsSystem: null, smsListCodes: null, smsSourceCode: null, smsCampaignName: null };
  it("is not set up when nothing is entered", () => expect(publicationSmsStatus(blank)).toBe("not_set_up"));
  it("is incomplete when the account is entered but there is no list code", () => expect(publicationSmsStatus({ ...blank, smsApiUrl: API, smsSystem: "iterablev2" })).toBe("incomplete"));
  it("is connected when on and complete", () => expect(publicationSmsStatus(pub)).toBe("connected"));
});
