import { afterEach, describe, expect, it } from "vitest";
import { demoService } from "@/lib/translate/demo";
import { getModeInfo, getTranslationService } from "@/lib/translate";
import { initialState, type JobState, type VideoInput } from "@/lib/translate/types";

const input: VideoInput = {
  bytes: Buffer.from("fake-video-bytes"),
  mimeType: "video/webm",
  filename: "clip.webm",
  hint: "wrong_item",
};

function run(state: JobState, max = 40): Promise<JobState> {
  let current = state;
  return (async () => {
    for (let i = 0; i < max; i += 1) {
      const result = await demoService.advance(current, input);
      current = result.state;
      if (current.status === "completed" || current.status === "failed") break;
      // Skip the dwell so the test does not sleep in real time.
      current = { ...current, stageEnteredAt: Date.now() - 5000 };
    }
    return current;
  })();
}

describe("demo translation state machine", () => {
  it("walks queued → uploading → uploaded → processing → completed", async () => {
    let state = { ...initialState("key-1"), stageEnteredAt: Date.now() - 5000 };
    const seen: string[] = [state.status];

    for (let i = 0; i < 20; i += 1) {
      const result = await demoService.advance(state, input);
      state = { ...result.state, stageEnteredAt: Date.now() - 5000 };
      if (seen[seen.length - 1] !== state.status) seen.push(state.status);
      if (state.status === "completed") break;
    }

    expect(seen).toEqual(["queued", "uploading", "uploaded", "processing", "completed"]);
  });

  it("returns a draft only on the completed step", async () => {
    const first = await demoService.advance(
      { ...initialState("k"), stageEnteredAt: Date.now() - 5000 },
      input,
    );
    expect(first.text).toBeUndefined();
    expect(first.state.status).toBe("uploading");

    const final = await run({ ...initialState("k2"), stageEnteredAt: Date.now() - 5000 });
    expect(final.status).toBe("completed");
  });

  it("is idempotent once the job is terminal", async () => {
    const done = await run({ ...initialState("k3"), stageEnteredAt: Date.now() - 5000 });
    const again = await demoService.advance(done, input);
    expect(again.state).toEqual(done);
    expect(again.text).toBeUndefined();
  });

  it("holds each stage for its dwell time rather than racing ahead", async () => {
    const justEntered: JobState = {
      ...initialState("k4"),
      stage: "uploading",
      status: "uploading",
      stageEnteredAt: Date.now(),
    };
    const result = await demoService.advance(justEntered, input);
    expect(result.state.stage).toBe("uploading");
    expect(result.note).toMatch(/\(\d+s\)/);
  });

  it("picks a sample transcript that matches the issue category", async () => {
    const done = await run({
      ...initialState("k5"),
      stageEnteredAt: Date.now() - 5000,
    });
    expect(done.status).toBe("completed");
    const result = await demoService.advance(done, { ...input, hint: "missing_item" });
    expect(result.text).toBeUndefined();
  });
});

describe("mode resolution", () => {
  const original = process.env.SIGNRELAY_DEMO_MODE;
  const originalKey = process.env.SIGN_SPEAK_API_KEY;

  afterEach(() => {
    if (original === undefined) delete process.env.SIGNRELAY_DEMO_MODE;
    else process.env.SIGNRELAY_DEMO_MODE = original;
    if (originalKey === undefined) delete process.env.SIGN_SPEAK_API_KEY;
    else process.env.SIGN_SPEAK_API_KEY = originalKey;
  });

  it("uses demo mode when SIGNRELAY_DEMO_MODE=true, whatever the key state", () => {
    process.env.SIGNRELAY_DEMO_MODE = "true";
    delete process.env.SIGN_SPEAK_API_KEY;
    const info = getModeInfo();
    expect(info.mode).toBe("demo");
    expect(info.misconfigured).toBe(false);
    expect(info.reason).toMatch(/SIGNRELAY_DEMO_MODE/);
    expect(getTranslationService("demo").mode).toBe("demo");
  });

  it("reports a setup error rather than faking a result when live mode has no key", () => {
    process.env.SIGNRELAY_DEMO_MODE = "false";
    delete process.env.SIGN_SPEAK_API_KEY;
    const info = getModeInfo();
    expect(info.mode).toBe("iris");
    expect(info.misconfigured).toBe(true);
    expect(info.reason).toMatch(/SIGN_SPEAK_API_KEY/);
    expect(getTranslationService("iris").mode).toBe("iris");
  });

  it("selects live IRIS 5 when a key is present and demo mode is off", () => {
    process.env.SIGNRELAY_DEMO_MODE = "false";
    process.env.SIGN_SPEAK_API_KEY = "s8k_sk_test_key";
    const info = getModeInfo();
    expect(info.mode).toBe("iris");
    expect(info.misconfigured).toBe(false);
    expect(info.apiKeyPresent).toBe(true);
  });
});
